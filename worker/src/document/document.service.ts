import { chunkText } from "./chunking.util.js";
import { EmbeddingService } from "../embedding/embedding.service.js";
import { index } from "../pinecone/pinecone.config.js";
import { PrismaClient } from "@prisma/client/default.js";
import { extractTextFromFile } from "./document.utils.js";
import { PineconeRecord } from "@pinecone-database/pinecone";
import { MinioService } from "../minio/minio.service.js";

export class DocumentService {
    
    constructor(
        private readonly embedding: EmbeddingService,
        private readonly prisma: PrismaClient
    ) {}

    async deleteDocumentChunks(documentId: string) {
        await index.deleteMany({
            filter: {
                documentId: { $eq: documentId }
            }
        });
    }

    private async indexDocumentFromText(params: {
        title: string;
        text: string;
        fileName?: string;
        documentVersionId: string;
        departmentIds?: number[];
        systemIds?: number[];
    }) {

        const pinecone = index

        // Without Prisma, we generate a new document id and persist metadata inside Pinecone.
        const doc = {
            id: params.documentVersionId,
            title: params.title,
            fileName: params.fileName ?? null,
            status: 'active',
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        const chunks = chunkText(params.text);
        
        if (chunks.length === 0) {
            return doc;
        }

        const embeddings = await this.embedding.embedMany(chunks);
        // Adicionar departmentIds e systemIds ao metadata
        const records:PineconeRecord[] = embeddings.map((values, i) => ({
        id: `${doc.id}-${i}`,
        values,
        metadata: {
            documentVersionId: doc.id,
            chunkIndex: i,
            text: chunks[i]!,
            title: params.title,
            departmentIds: (params.departmentIds || []).map(String),
            systemIds: (params.systemIds || []).map(String),
            active: true
        }
        }));

        await pinecone.upsert({ records });

        return doc;
    }

    async createDocument(documentVersionId: string) {
        let documentVersion

        try {
            documentVersion = await this.prisma.documentVersion.findUniqueOrThrow({
                where: { documentVersionId },
                include: {
                    document: {
                        include: {
                            documentSystems: {
                                include: {
                                    system: {
                                        select: {
                                            systemId: true
                                        }
                                    }
                                }
                            },
                            documentDepartments: {
                                include: {
                                    department: {
                                        select: {
                                            departmentId: true
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            });
        } catch (error) {
            throw new Error('Versão do documento não encontrada');
        }

        try {
            const minioService = MinioService.getInstance();
            const objectName = documentVersion.documentPath;

            // Verificar se o arquivo existe no MinIO
            const exists = await minioService.fileExists(objectName);
            if (!exists) {
                throw new Error(`Arquivo não encontrado no MinIO: ${objectName}`);
            }

            // Buscar o arquivo do MinIO
            const fileBuffer = await minioService.getFile(objectName);

            // Extrair o MIME type do nome do arquivo
            const mimeType = this.getMimeTypeFromPath(objectName);
            
            const text = await extractTextFromFile(fileBuffer, mimeType);
            
            if (!text) {
                throw new Error('Não foi possível extrair texto do arquivo. Verifique se o PDF contém texto selecionável ou envie um arquivo .txt não vazio.');
            }

            // Extrair departmentIds e systemIds
            const departmentIds = documentVersion.document.documentDepartments.map(
                docDept => docDept.departmentId
            );
            const systemIds = documentVersion.document.documentSystems.map(
                docSys => docSys.systemId
            );
            
            return this.indexDocumentFromText({
                title: documentVersion.documentId, // Usar documentId como título ou buscar de outro campo
                text,
                fileName: objectName.split('/').pop() || objectName,
                documentVersionId: documentVersionId,
                departmentIds,
                systemIds
            });
            
        } catch (error) {
            if (error instanceof Error) {
                throw new Error(`Erro ao processar documento do MinIO: ${error.message}`);
            }
            throw error;
        }
    }

    private getMimeTypeFromPath(filePath: string): string {
        const ext = filePath.toLowerCase().split('.').pop();
        if (!ext) return 'application/octet-stream';
        
        const mimeTypes: { [key: string]: string } = {
            'txt': 'text/plain',
            'pdf': 'application/pdf',
            'doc': 'application/msword',
            'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        };
        
        return mimeTypes[ext] || 'application/octet-stream';
    }

}