import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { ask } from "../ask/ask.js";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client/default.js";

export function messageWorker(connection: Redis, prisma: PrismaClient) {
  const worker = new Worker(
    'message',
    async (job) => {
      const { messageId, systemsIds, departmentsIds, chatModel, apiKey } = job.data;

      if (!messageId) {
        throw new Error('Missing required fields');
      }

      try {

        const message = await prisma.message.findUnique({
          where: { messageId },
          include: {
            chat: true
          }
        })

        if (!message) {
          throw new Error('Message not found');
        }

        // pegar os departamentos e sistemas que o usuario tem acesso

        const answer = await ask(message.messageText, systemsIds, departmentsIds, chatModel, apiKey);

        console.log(systemsIds)
        console.log(departmentsIds)

        const messageResponseId = randomUUID();
        await prisma.$transaction(async (tx) => {
          await tx.message.create({
            data: {
              messageId: messageResponseId,
              messageText: answer.answer,
              chatId: message.chatId,
              userId: null,
              modelIaId: message.modelIaId,
              sendAt: new Date(),
              status: 'DONE'
            }
          });

          await tx.tokenHistory.create({
            data: {
              messageId: messageResponseId,
              amountTokenSpent: answer.usage.totalTokens,
              registerDt: new Date()
            }
          });

          await tx.message.update({
            where: { messageId },
            data: { status: 'DONE' }
          });
        })

        await connection.publish("chat_response", JSON.stringify({
          chatId: message.chat.chatId,
          messageId: messageResponseId,
          messageText: answer.answer,
          originalMessageId: messageId,
          status: 'DONE'
        }));

      } catch (err) {
        await prisma.message.update({
          where: { messageId },
          data: { status: 'ERROR' }
        });

        throw err;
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