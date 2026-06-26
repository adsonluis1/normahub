import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { PrismaClient } from "@prisma/client/default.js";
import { createDocument, updateDocument } from "../controller/document.js";

// adicionar worker para alterar o arquivo

export function documentWorker (connection:Redis,prisma:PrismaClient) {
    const worker = new Worker(
      'document',
      async (job) => {
        switch (job.name) {
          case 'process-document':
            await createDocument(job.data.documentVersionId,prisma);
            break;
          case 'process-update-document':
            await updateDocument(job.data.documentVersionId,prisma);
            break;
          default:
            throw new Error('Invalid job name');
        }
    
        
      },
      { 
        connection,
        concurrency: 3
      }
    );
    
    worker.on('completed', (job) => {
      console.log(`Job ${job.id} concluído`);
    });
    
    worker.on('failed', (job, err) => {
      console.error(`Job ${job?.id} falhou:`, err);
    });
    
    process.on('SIGINT', async () => {
      await worker.close();
      await prisma.$disconnect();
      process.exit(0);
    });
}