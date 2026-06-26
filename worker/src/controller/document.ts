import { PrismaClient } from "@prisma/client/default.js";
import OpenAI from "openai";
import { DocumentService } from "../document/document.service.js";
import { EmbeddingService } from "../embedding/embedding.service.js";

async function createOpenAiFromDb(prisma: PrismaClient): Promise<OpenAI> {
    const key = await prisma.modelIaKey.findFirst({
        where: { active: true },
        orderBy: { qtnToken: "desc" },
        select: { modelKey: true },
    });
    if (!key) {
        throw new Error("Nenhuma API key ativa encontrada em tb_model_ia_key");
    }
    return new OpenAI({ apiKey: key.modelKey });
}

export async function createDocument (documentVersionId:string,prisma:PrismaClient) {
    try {
        const openai = await createOpenAiFromDb(prisma);
        const embedding = new EmbeddingService(openai)

        const documentService = new DocumentService(embedding, prisma);

        await documentService.createDocument(documentVersionId);

        await prisma.documentVersion.update({
            where: { documentVersionId },
            data: { status: 'DONE' }
        });

    } catch (err) {
        console.log("error:" + err)
      await prisma.documentVersion.update({
        where: { documentVersionId },
        data: { status: 'ERROR' }
      });

      throw err;
    }
}

export async function updateDocument (documentVersionId:string,prisma:PrismaClient) {
    try {
        const documentVersion = await prisma.documentVersion.findUniqueOrThrow({
            where: { documentVersionId },
            select: { documentId: true }
        });

        const openai = await createOpenAiFromDb(prisma);
        const embedding = new EmbeddingService(openai)
        const documentService = new DocumentService(embedding, prisma);

        await documentService.deleteDocumentChunks(documentVersion.documentId);

        await createDocument(documentVersionId,prisma);

    } catch (err) {
        console.log("error:" + err)
      await prisma.documentVersion.update({
        where: { documentVersionId },
        data: { status: 'ERROR' }
      });

      throw err;
    }
}