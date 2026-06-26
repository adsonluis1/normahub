import { messageWorker } from "./workers/message.js";
import { Redis } from "ioredis";
import { PrismaClient } from "@prisma/client/default.js";
import { documentWorker } from "./workers/documents.js";
import { MinioService } from "./minio/minio.service.js";
import { PrismaPg } from '@prisma/adapter-pg';
import dotenv from 'dotenv';
dotenv.config();

const connection = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: Number(process.env.REDIS_PORT) || 6379,
  maxRetriesPerRequest: null,
});

const adapter = new PrismaPg({ 
  connectionString: process.env.DATABASE_URL 
});

const prisma = new PrismaClient({ 
  adapter 
});

prisma.$connect()
  .then(() => {
    console.log('Conectado ao banco de dados PostgreSQL');
  })
  .catch((error) => {
    console.error('Erro ao conectar ao banco de dados:', error);
    process.exit(1);
  });

// Inicializar MinIO e garantir que o bucket existe
const minioService = MinioService.getInstance();
minioService.ensureBucketExists()
  .then(() => {
    console.log('MinIO inicializado com sucesso');
  })
  .catch((error) => {
    console.error('Erro ao inicializar MinIO:', error);
    process.exit(1);
  });

messageWorker(connection, prisma);
documentWorker(connection, prisma);

process.on('SIGINT', async () => {
  console.log('\nEncerrando aplicação...');
  
  await prisma.$disconnect();
  console.log('Desconectado do banco de dados');
  
  await connection.quit();
  console.log('Desconectado do Redis');
  
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\nEncerrando aplicação...');
  
  await prisma.$disconnect();
  await connection.quit();
  
  process.exit(0);
});
