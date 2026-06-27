# RAG Policy — Chat de Políticas (Residência III)

Aplicação de chat com RAG (Retrieval-Augmented Generation) sobre documentos de políticas. O projeto é composto por um backend (NestJS), um frontend (React + Vite), um worker de processamento assíncrono (BullMQ) e a infraestrutura de apoio (PostgreSQL, Redis, MinIO), tudo orquestrado por um Nginx como proxy reverso.

## Arquitetura

```mermaid
flowchart TD
  browser["Navegador (usuario)"] -->|"http://localhost:8080"| nginx["Nginx (proxy reverso)"]
  nginx -->|"/"| frontend["Frontend (React/Vite)"]
  nginx -->|"/api e WebSocket"| backend["Backend (NestJS)"]
  backend --> postgres[("PostgreSQL")]
  backend --> redis[("Redis (filas)")]
  backend --> minio[("MinIO (arquivos)")]
  redis --> worker["Worker (BullMQ)"]
  worker --> postgres
  worker --> minio
  worker --> pinecone["Pinecone (vetores)"]
  worker --> openai["OpenAI (embeddings/chat)"]
```

### Serviços e portas

| Serviço   | Container        | Porta (host) | Descrição                                   |
|-----------|------------------|--------------|---------------------------------------------|
| nginx     | `nginx_proxy`    | `8080`       | Ponto de entrada da aplicação               |
| backend   | `nest_backend`   | `3000`       | API NestJS + WebSocket (Socket.IO)          |
| frontend  | `vite_frontend`  | (via nginx)  | SPA React (servido pelo nginx)              |
| worker    | `rag_worker`     | -            | Processa documentos/mensagens das filas     |
| postgres  | `postgres_db`    | `5432`       | Banco de dados                              |
| redis     | `redis_cache`    | `6379`       | Filas (BullMQ) e cache                       |
| minio     | `minio_storage`  | `9000`/`9001`| Armazenamento de arquivos / console web     |

## Pré-requisitos

- [Docker](https://docs.docker.com/get-docker/) e [Docker Compose](https://docs.docker.com/compose/) (forma recomendada).
- Contas/chaves externas:
  - **OpenAI** (`OPENAI_API_KEY`)
  - **Pinecone** (`PINECONE_API_KEY`, `PINECONE_INDEX_NAME`)
- (Opcional, para rodar sem Docker) Node.js 20+.

## Estrutura do projeto

```
residenciaIII/
├── chat-policy-backend/   # API NestJS (.env)
├── worker/                # Worker BullMQ (.env)
├── frontend-politica-chat/main/  # SPA React/Vite (.env)
├── nginx/                 # Configuração do proxy reverso
└── docker-compose.yml     # Orquestração de todos os serviços
```

## 1. Configuração das variáveis de ambiente

Cada serviço tem um arquivo `.env.example`. Copie-o para `.env` e preencha os valores.

```bash
cp chat-policy-backend/.env.example chat-policy-backend/.env
cp worker/.env.example worker/.env
```

> Observação: ao rodar via Docker Compose, as variáveis `DATABASE_URL`, `REDIS_HOST` e `MINIO_ENDPOINT` do backend e do worker são **sobrescritas automaticamente** pelo `docker-compose.yml` (apontando para os nomes dos serviços `postgres`, `redis` e `minio`). Você não precisa ajustá-las para o Docker — mas ainda precisa preencher os segredos (JWT, OpenAI, Pinecone, MinIO).

### Backend — `chat-policy-backend/.env`

| Variável | Obrigatória | Descrição |
|----------|:-----------:|-----------|
| `DATABASE_URL` | sim | String de conexão do Postgres. No Docker é sobrescrita pelo compose. |
| `PORT` | sim (Docker) | Porta em que o Nest escuta. **Defina `3000`** — o nginx e o compose esperam o backend na `3000`. |
| `JWT_SECRET` | sim | Segredo usado para assinar os tokens JWT. |
| `OPENAI_API_KEY` | recomendado | Chave da OpenAI (fallback; a chave usada no processamento também pode vir do banco). |
| `PINECONE_API_KEY` | sim | Chave da API do Pinecone. |
| `PINECONE_ENVIRONMENT` | sim | Environment do Pinecone. |
| `PINECONE_INDEX_NAME` | sim | Nome do índice no Pinecone. |
| `REDIS_HOST` | sim | Host do Redis. No Docker é sobrescrita (`redis`). |
| `REDIS_PORT` | sim | Porta do Redis (padrão `6379`). |
| `MINIO_ENDPOINT` | sim | Host do MinIO. No Docker é sobrescrita (`minio`). |
| `MINIO_PORT` | sim | Porta do MinIO (padrão `9000`). |
| `MINIO_USE_SSL` | sim | `true`/`false`. |
| `MINIO_ACCESS_KEY` | sim | Usuário do MinIO. Deve bater com o root do MinIO (ver abaixo). |
| `MINIO_SECRET_KEY` | sim | Senha do MinIO. Deve bater com o root do MinIO (ver abaixo). |
| `MINIO_BUCKET_NAME` | sim | Nome do bucket (padrão `chat-policy`). |
| `MICROSOFT_APP_ID` | opcional | Integração com bot do Microsoft Teams. |
| `MICROSOFT_APP_PASSWORD` | opcional | Integração com bot do Microsoft Teams. |
| `MICROSOFT_APP_TENANT_ID` | opcional | Integração com bot do Microsoft Teams. |
| `TEAMS_BOT_DEFAULT_MODEL_IA_ID` | opcional | ID do modelo de IA padrão para o bot (ex.: `1`). |
| `TEAMS_BOT_CONVERSATION_TTL_SECONDS` | opcional | TTL das conversas do bot (ex.: `86400`). |

### Worker — `worker/.env`

| Variável | Obrigatória | Descrição |
|----------|:-----------:|-----------|
| `DATABASE_URL` | sim | String de conexão do Postgres. No Docker é sobrescrita pelo compose. |
| `PINECONE_API_KEY` | sim | Chave da API do Pinecone. |
| `PINECONE_INDEX_NAME` | sim | Nome do índice no Pinecone. |
| `REDIS_HOST` | sim | Host do Redis. No Docker é sobrescrita (`redis`). |
| `REDIS_PORT` | sim | Porta do Redis (padrão `6379`). |
| `MINIO_ENDPOINT` | sim | Host do MinIO. No Docker é sobrescrita (`minio`). |
| `MINIO_PORT` | sim | Porta do MinIO (padrão `9000`). |
| `MINIO_USE_SSL` | sim | `true`/`false`. |
| `MINIO_ACCESS_KEY` | sim | Usuário do MinIO (igual ao do backend/root do MinIO). |
| `MINIO_SECRET_KEY` | sim | Senha do MinIO (igual à do backend/root do MinIO). |
| `MINIO_BUCKET_NAME` | sim | Nome do bucket (padrão `chat-policy`). |

> O worker **não** usa mais `OPENAI_API_KEY` do `.env`: ele busca no banco a API key ativa (`tb_model_ia_key`) com mais tokens. Veja "Cadastrar uma API key de IA" abaixo.

### Frontend — `frontend-politica-chat/main/.env`

| Variável | Obrigatória | Descrição |
|----------|:-----------:|-----------|
| `VITE_URL_API` | sim | Base da API usada pelo frontend. Use `/api` para passar pelo nginx. |

```bash
echo 'VITE_URL_API=/api' > frontend-politica-chat/main/.env
```

> O Vite "assa" essa variável em build time. Se mudar, é preciso reconstruir a imagem do frontend.

### Consistência importante (MinIO e Postgres no Docker)

O `docker-compose.yml` já define os valores da infraestrutura. Para o backend/worker conseguirem autenticar, os `.env` precisam ser coerentes:

- **MinIO** (definido no compose): usuário `user`, senha `SUPER_SECRET_KEY_NOSDA2904`. Portanto, nos `.env`:
  - `MINIO_ACCESS_KEY=user`
  - `MINIO_SECRET_KEY=SUPER_SECRET_KEY_NOSDA2904`
- **Postgres** (definido no compose): usuário `user`, senha `s3cr3tp@ss`, banco `residencia`. A `DATABASE_URL` já é injetada pelo compose como:
  - `postgresql://user:s3cr3tp%40ss@postgres:5432/residencia` (o `@` da senha vira `%40` na URL).

## 2. Subir a aplicação com Docker (recomendado)

A partir da raiz do projeto:

```bash
docker compose up --build
```

- As **migrations do Prisma rodam automaticamente** quando o container do backend inicia (`prisma migrate deploy`).
- Para rodar em segundo plano: `docker compose up --build -d`.
- Para acompanhar logs: `docker compose logs -f backend worker`.
- Para parar: `docker compose down` (use `docker compose down -v` para também apagar os volumes/dados).

## 3. Popular o banco (seed) e cadastrar a API key de IA

### Seed inicial

Depois que os containers subirem (e as migrations rodarem), execute o seed:

```bash
docker compose exec backend npm run prisma:seed
```

Isso cria dados iniciais (tipos de usuário, usuário admin, papéis de chat e o modelo de IA padrão).

O usuário inicial criado pelo seed é:

- **Email:** `admin@empresa.com`
- **Senha:** `123456@Adson`

### Cadastrar uma API key de IA (necessário para upload de documentos)

O upload de documentos exige que exista **pelo menos uma API key ativa** em `tb_model_ia_key`. Caso contrário, o backend retorna um erro `400` ("nenhuma API key ativa cadastrada"). Cadastre uma key (ex.: via endpoint `POST /api/model-ia-key` ou diretamente no banco), associando-a ao modelo de IA criado no seed.

## 4. Acessar a aplicação

- Aplicação (frontend + API): http://localhost:8080
- API direta (sem nginx): http://localhost:3000
- Swagger (documentação da API): http://localhost:3000/api
- Console do MinIO: http://localhost:9001 (login `user` / `SUPER_SECRET_KEY_NOSDA2904`)

## Rodar localmente sem Docker (opcional)

Você precisará de PostgreSQL, Redis e MinIO disponíveis (pode subir só a infra via Docker: `docker compose up -d postgres redis minio`). Ajuste os `.env` apontando para `localhost` e rode cada serviço:

```bash
# Backend
cd chat-policy-backend
npm install
npx prisma generate
npx prisma migrate deploy
npm run prisma:seed
npm run start:dev

# Worker (em outro terminal)
cd worker
npm install
npx prisma generate
npm run dev

# Frontend (em outro terminal)
cd frontend-politica-chat/main
npm install
npm run dev
```

## Solução de problemas

- **Backend retorna 502 pelo nginx**: confirme que `PORT=3000` está no `chat-policy-backend/.env`. O `main.ts` usa `process.env.PORT ?? 30`, então sem `PORT=3000` o app sobe na porta errada.
- **Erro de conexão com o banco**: verifique a `DATABASE_URL` (caracteres especiais na senha precisam ser URL-encoded, ex.: `@` vira `%40`).
- **Falha ao autenticar no MinIO**: `MINIO_ACCESS_KEY`/`MINIO_SECRET_KEY` dos `.env` devem ser iguais ao `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` do `docker-compose.yml`.
- **Upload de documento retorna 400**: cadastre uma API key ativa em `tb_model_ia_key` (ver seção 3).
- **WebSocket não conecta**: o chat usa Socket.IO em `/api/socket.io` via nginx; certifique-se de acessar a app pela porta `8080` (o `vite dev` puro na `5173` não tem proxy configurado).
