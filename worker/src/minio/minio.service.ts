import * as Minio from 'minio';
import { minioConfig } from './minio.config.js';

export class MinioService {
    private static instance: MinioService;
    private readonly minioClient: Minio.Client;
    private readonly bucketName: string;

    private constructor() {
        this.minioClient = new Minio.Client({
            endPoint: minioConfig.endPoint,
            port: minioConfig.port,
            useSSL: minioConfig.useSSL,
            accessKey: minioConfig.accessKey,
            secretKey: minioConfig.secretKey,
        });
        this.bucketName = minioConfig.bucketName;
    }

    static getInstance(): MinioService {
        if (!MinioService.instance) {
            MinioService.instance = new MinioService();
        }
        return MinioService.instance;
    }

    async ensureBucketExists(): Promise<void> {
        try {
            const bucketExists = await this.minioClient.bucketExists(this.bucketName);
            if (!bucketExists) {
                await this.minioClient.makeBucket(this.bucketName);
                console.log(`Bucket '${this.bucketName}' created`);
            } else {
                console.log(`Bucket '${this.bucketName}' already exists`);
            }
        } catch (error) {
            console.error('Error checking/creating bucket:', error);
            throw error;
        }
    }

    async uploadFile(
        objectName: string,
        fileBuffer: Buffer,
        mimeType: string,
        metadata?: Record<string, string>,
    ): Promise<string> {
        try {
            await this.minioClient.putObject(
                this.bucketName,
                objectName,
                fileBuffer,
                fileBuffer.length,
                {
                    'Content-Type': mimeType,
                    ...metadata,
                },
            );
            console.log(`File '${objectName}' uploaded successfully`);
            return objectName;
        } catch (error) {
            console.error(`Error uploading file '${objectName}':`, error);
            throw error;
        }
    }

    async getFile(objectName: string): Promise<Buffer> {
        try {
            const stream = await this.minioClient.getObject(this.bucketName, objectName);
            const chunks: Buffer[] = [];

            return new Promise((resolve, reject) => {
                stream.on('data', (chunk: Buffer) => chunks.push(chunk));
                stream.on('end', () => resolve(Buffer.concat(chunks)));
                stream.on('error', reject);
            });
        } catch (error) {
            console.error(`Error getting file '${objectName}':`, error);
            throw error;
        }
    }

    async getPresignedUrl(objectName: string, expirySeconds: number = 3600): Promise<string> {
        try {
            return await this.minioClient.presignedGetObject(
                this.bucketName,
                objectName,
                expirySeconds,
            );
        } catch (error) {
            console.error(`Error generating presigned URL for '${objectName}':`, error);
            throw error;
        }
    }

    async deleteFile(objectName: string): Promise<void> {
        try {
            await this.minioClient.removeObject(this.bucketName, objectName);
            console.log(`File '${objectName}' deleted successfully`);
        } catch (error) {
            console.error(`Error deleting file '${objectName}':`, error);
            throw error;
        }
    }

    async fileExists(objectName: string): Promise<boolean> {
        try {
            await this.minioClient.statObject(this.bucketName, objectName);
            return true;
        } catch {
            return false;
        }
    }

    async listFiles(prefix?: string): Promise<string[]> {
        try {
            const objects: string[] = [];
            const stream = this.minioClient.listObjects(this.bucketName, prefix || '', true);

            return new Promise((resolve, reject) => {
                stream.on('data', (obj: any) => {
                    if (obj.name) objects.push(obj.name);
                });
                stream.on('end', () => resolve(objects));
                stream.on('error', reject);
            });
        } catch (error) {
            console.error('Error listing files:', error);
            throw error;
        }
    }

    getBucketName(): string {
        return this.bucketName;
    }
}
