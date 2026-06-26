import { EmbeddingService } from "../embedding/embedding.service.js";
import OpenAI from 'openai';
import { index } from "../pinecone/pinecone.config.js";
import 'dotenv/config';

// const CHAT_MODEL = 'gpt-4o-mini' as const;
const TOP_K = 5;
const MIN_SCORE = 0.5;

interface ChunkMetadata {
  documentId?: string;
  chunkIndex?: number;
  text?: string;
  title?: string;
  sourceLink?: string;
}

interface MessageSourceDto {
  documentTitle: string;
  sourceLink: string;
}

interface TokenUsageDto {
  totalTokens: number
  promptTokens: number
  completionTokens: number
}

interface CreateMessageResponseDto {
  answer: string
  sources: MessageSourceDto[]
  usage: TokenUsageDto
}

const EMPTY_TOKEN_USAGE: TokenUsageDto = {
  totalTokens: 0,
  promptTokens: 0,
  completionTokens: 0,
};

const SYSTEM_PROMPT = `Responda apenas com base nas políticas fornecidas, em inglês ou em português com base na lingua da pergunta. Se a pergunta não for sobre políticas, recuse educadamente.`;

export async function ask(
  question: string,
  systemsIds: number[] = [],
  departmentsIds: number[] = [],
  chatModel:string,
  apiKey:string
): Promise<CreateMessageResponseDto> {
  const openai = new OpenAI({ apiKey });

  const embedding = new EmbeddingService(openai)

  const vector = await embedding.embed(question);

  const pinecone = index

  const filter: Record<string, any> = {
    active: true,
  };

  if (systemsIds && systemsIds.length > 0) {
    filter.systemIds = { $in: systemsIds.map(String) };
  }

  if (departmentsIds && departmentsIds.length > 0) {
    filter.departmentIds = { $in: departmentsIds.map(String) };
  }

  console.log(filter)

  const response = await pinecone.query({
    vector,
    topK: TOP_K,
    includeMetadata: true,
    ...(Object.keys(filter).length > 0 ? { filter } : {}),
  });

  const matches = response.matches ?? [];
  const withScore = matches.filter(
    (m): m is typeof m & { score: number } =>
      m.score != null && m.score >= MIN_SCORE,
  );

  console.log(matches[0]?.metadata)

  if (withScore.length === 0) {
    return {
      answer:
        'Não encontrei trechos relevantes nas políticas indexadas para essa pergunta. Por favor, reformule ou pergunte sobre o conteúdo das políticas disponíveis.',
      sources: [],
      usage: EMPTY_TOKEN_USAGE,
    };
  }

  const metadataList = withScore.map(
    (m) => m.metadata as ChunkMetadata | undefined,
  );
  const contextParts = metadataList
    .filter((m) => m?.text)
    .map((m) => m!.text as string);

  if (contextParts.length === 0) {
    return {
      answer:
        'Não encontrei trechos relevantes nas políticas indexadas para essa pergunta. Por favor, reformule ou pergunte sobre o conteúdo das políticas disponíveis.',
      sources: [],
      usage: EMPTY_TOKEN_USAGE,
    };
  }

  const context = contextParts.join('\n\n---\n\n');

  const uniqueDocumentIds = [
    ...new Set(
      metadataList
        .map((m) => m?.documentId)
        .filter((id): id is string => typeof id === 'string'),
    ),
  ];

  const sourcesByDocumentId = new Map<string, MessageSourceDto>();
  for (const m of metadataList) {
    const docId = m?.documentId;
    const title = m?.title;
    const sourceLink = m?.sourceLink;
    if (!docId || !title || !sourceLink) continue;
    if (sourcesByDocumentId.has(docId)) continue;
    sourcesByDocumentId.set(docId, {
      documentTitle: title,
      sourceLink,
    });
  }

  const sources: MessageSourceDto[] = uniqueDocumentIds
    .map((id) => sourcesByDocumentId.get(id))
    .filter((s): s is MessageSourceDto => Boolean(s));

  const userMessage = `Contexto (trechos das políticas):\n\n${context}\n\n---\n\nPergunta: ${question}`;

  const completion = await openai.chat.completions.create({
    model: chatModel,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userMessage },
    ],
    stream: false,
  });

  const answer =
    completion.choices[0]?.message?.content?.trim() ??
    'Não foi possível gerar uma resposta.';

  return {
    answer,
    sources,
    usage: {
      totalTokens: completion.usage?.total_tokens ?? 0,
      promptTokens: completion.usage?.prompt_tokens ?? 0,
      completionTokens: completion.usage?.completion_tokens ?? 0,
    },
  };
}