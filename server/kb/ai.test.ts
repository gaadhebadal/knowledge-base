import { expect, test } from 'vitest';
import { readChatStream } from './ai';

async function read(...parts: string[]) {
  async function* body() {
    for (const p of parts) yield await Promise.resolve(new TextEncoder().encode(p));
  }
  const out: string[] = [];
  for await (const text of readChatStream(body())) out.push(text);
  return out;
}

test('readChatStream joins lines that arrive in parts and stops at the end mark', async () => {
  const line = (content: string | null) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
  const hello = line('Hello');
  expect(
    await read(
      hello.slice(0, 20),
      hello.slice(20),
      line(null),
      line(' you'),
      'data: {"choices":[]}\n\n',
      'data: [DONE]\n\n',
      line('no')
    )
  ).toEqual(['Hello', ' you']);
});
