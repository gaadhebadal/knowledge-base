import { setTimeout as sleep } from 'node:timers/promises';
import { getExecutionContext } from '@databricks/appkit';
import { z } from 'zod';
import { EMBEDDING_SIZE } from './schema';
import type { Ai, ChatMessage } from './types';

// Free Edition refuses a call with 16 pieces of a note (429), and accepts 8.
const EMBED_BATCH = 8;
const RETRY_WAITS_MS = [1000, 3000];
const EMBED_TIMEOUT_MS = 30_000;
const MAX_ANSWER_TOKENS = 1000;

const EmbeddingReply = z.object({
  data: z.array(z.object({ index: z.number(), embedding: z.array(z.number()).length(EMBEDDING_SIZE) })),
});

const ChatChunk = z.object({
  choices: z.array(z.object({ delta: z.object({ content: z.string().nullish() }).optional() })).default([]),
});

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing setting ${name}`);
  return value;
}

/** Calls a Databricks model as the app itself (or as you, in a local run). */
async function callModel(path: string, body: unknown, signal: AbortSignal): Promise<Response> {
  const { config } = getExecutionContext().client;
  const headers = new Headers({ 'Content-Type': 'application/json' });
  await config.authenticate(headers);
  const host = requireHost(config.host);
  const send = () =>
    fetch(`${host}/ai-gateway/mlflow/v1/${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal });
  let res = await send();
  for (const wait of RETRY_WAITS_MS) {
    if (res.status !== 429) break;
    await sleep(wait, undefined, { signal });
    res = await send();
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`Model call ${path} failed with ${res.status}: ${detail}`);
  }
  return res;
}

function requireHost(host: string | undefined): string {
  if (!host) throw new Error('The Databricks workspace address is not set');
  return `https://${host.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
}

/** Reads the text pieces out of a chat stream (server-sent events). */
export async function* readChatStream(body: AsyncIterable<Uint8Array>): AsyncIterable<string> {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const bytes of body) {
    buffer += decoder.decode(bytes, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      const chunk = ChatChunk.safeParse(JSON.parse(data));
      const text = chunk.success ? chunk.data.choices[0]?.delta?.content : undefined;
      if (text) yield text;
    }
  }
}

export const databricksAi: Ai = {
  async embed(texts, signal) {
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBED_BATCH) {
      const input = texts.slice(i, i + EMBED_BATCH);
      const timeout = AbortSignal.timeout(EMBED_TIMEOUT_MS);
      const res = await callModel(
        'embeddings',
        { model: requireEnv('EMBEDDING_MODEL'), input },
        signal ? AbortSignal.any([signal, timeout]) : timeout
      );
      const { data } = EmbeddingReply.parse(await res.json());
      if (data.length !== input.length) throw new Error('The embedding model returned the wrong number of results');
      vectors.push(...data.sort((a, b) => a.index - b.index).map((d) => d.embedding));
    }
    return vectors;
  },

  async *chat(messages: ChatMessage[], signal: AbortSignal) {
    const res = await callModel(
      'chat/completions',
      { model: requireEnv('CHAT_MODEL'), messages, max_tokens: MAX_ANSWER_TOKENS, temperature: 0.1, stream: true },
      signal
    );
    if (!res.body) throw new Error('The chat model returned no answer');
    yield* readChatStream(res.body);
  },
};
