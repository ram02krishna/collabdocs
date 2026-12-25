import { z } from 'zod';
import { AppError } from '@collabdocs/shared';

const summarySchema = z.object({ summary: z.string(), key_points: z.array(z.string()) });

export interface DocSummary {
  summary: string;
  keyPoints: string[];
}

/** Longest text sent to the model; matches the limit in apps/ai. */
export const MAX_SUMMARY_CHARS = 50_000;

export interface AiService {
  url: string;
  secret: string;
}

/** POSTs to the Python service and checks the reply against `schema`. */
async function callAi<T>(
  service: AiService,
  path: string,
  input: unknown,
  schema: z.ZodType<T>,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${service.url.replace(/\/+$/, '')}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-secret': service.secret },
      body: JSON.stringify(input),
      // Long enough for the Python service to retry and fall back.
      signal: AbortSignal.timeout(90_000),
    });
  } catch (cause) {
    const slow = cause instanceof Error && cause.name === 'TimeoutError';
    throw new AppError(slow ? 'The AI took too long. Try again.' : 'The AI service is unreachable', {
      statusCode: 502,
      code: 'AI_UNAVAILABLE',
      cause,
    });
  }

  if (res.status === 429) {
    throw AppError.tooManyRequests('The AI model is busy. Try again in a minute.');
  }
  const parsed = res.ok ? schema.safeParse(await res.json().catch(() => null)) : null;
  if (!parsed?.success) {
    throw new AppError('The AI request failed', { statusCode: 502, code: 'AI_FAILED' });
  }
  return parsed.data;
}

export async function requestSummary(
  service: AiService,
  input: { title: string; text: string },
): Promise<DocSummary> {
  const data = await callAi(service, '/summarize', input, summarySchema);
  return { summary: data.summary, keyPoints: data.key_points };
}

export async function requestQueryEmbedding(service: AiService, text: string): Promise<number[]> {
  const schema = z.object({ embedding: z.array(z.number()).length(768) });
  return (await callAi(service, '/embed-query', { text }, schema)).embedding;
}

export async function requestAnswer(
  service: AiService,
  input: { question: string; sources: Array<{ title: string; content: string }> },
): Promise<{ answer: string; usedSources: number[] }> {
  const schema = z.object({ answer: z.string(), used_sources: z.array(z.number().int()) });
  const data = await callAi(service, '/answer', input, schema);
  return { answer: data.answer, usedSources: data.used_sources };
}

export async function requestDocumentChunks(
  service: AiService,
  input: { title: string; text: string },
): Promise<Array<{ content: string; embedding: number[] }>> {
  const schema = z.object({
    chunks: z.array(z.object({ content: z.string(), embedding: z.array(z.number()).length(768) })),
  });
  return (await callAi(service, '/embed-document', input, schema)).chunks;
}

const diagramSchema = z.object({
  nodes: z
    .array(
      z.object({
        id: z.string(),
        label: z.string().max(200),
        kind: z.enum(['rect', 'diamond', 'ellipse']),
      }),
    )
    .min(1)
    .max(20),
  edges: z
    .array(z.object({ source: z.string(), target: z.string(), label: z.string().max(100) }))
    .max(40),
});

export function requestDiagram(service: AiService, prompt: string) {
  return callAi(service, '/diagram', { prompt }, diagramSchema);
}

/** Returns the raw streaming response, for the route to pipe to the browser. */
export async function requestRewrite(
  service: AiService,
  input: { text: string; action: string; language?: string },
  signal: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  const res = await fetch(`${service.url.replace(/\/+$/, '')}/rewrite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-secret': service.secret },
    body: JSON.stringify(input),
    signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
  }).catch((cause: unknown) => {
    throw new AppError('The AI service is unreachable', {
      statusCode: 502,
      code: 'AI_UNAVAILABLE',
      cause,
    });
  });
  if (res.status === 429) {
    throw AppError.tooManyRequests('The AI model is busy. Try again in a minute.');
  }
  if (!res.ok || !res.body) {
    throw new AppError('The AI request failed', { statusCode: 502, code: 'AI_FAILED' });
  }
  return res.body;
}

const documentationSchema = z.object({
  title: z.string(),
  blocks: z
    .array(
      z.object({
        type: z.enum(['heading', 'subheading', 'paragraph', 'bullets', 'code']),
        text: z.string(),
        items: z.array(z.string()),
      }),
    )
    .min(1)
    .max(1000),
});

export async function requestPdfDocumentation(service: AiService, pdf: Buffer) {
  const res = await fetch(`${service.url.replace(/\/+$/, '')}/document-pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf', 'x-internal-secret': service.secret },
    body: new Uint8Array(pdf),
    // Reading a long PDF takes much longer than the other requests.
    signal: AbortSignal.timeout(150_000),
  }).catch((cause: unknown) => {
    throw new AppError('The AI service did not respond', {
      statusCode: 502,
      code: 'AI_UNAVAILABLE',
      cause,
    });
  });
  if (res.status === 429) {
    throw AppError.tooManyRequests('The AI model is busy. Try again in a minute.');
  }
  const parsed = res.ok ? documentationSchema.safeParse(await res.json().catch(() => null)) : null;
  if (!parsed?.success) {
    throw new AppError('Could not document this PDF. Try a shorter one.', {
      statusCode: 502,
      code: 'AI_FAILED',
    });
  }
  return parsed.data;
}
