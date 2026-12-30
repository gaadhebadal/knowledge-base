import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { registerRoutes } from './routes';
import { createStore, StoreError, type Store } from './store';
import type { Ai, ChatMessage, Db } from './types';

const ID = '11111111-1111-4111-8111-111111111111';
const NOTE = { title: 'T', content: '', priority: 2, tagIds: [] };

const db: Db = {
  query: () => Promise.reject(new Error('no database in this test')),
  transaction: () => Promise.reject(new Error('no database in this test')),
};

let http: Server;
let base: string;
let store: Store;
let asked: ChatMessage[];
let ai: Ai;
let ready: () => Promise<void>;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  asked = [];
  ready = () => Promise.resolve();
  ai = {
    embed: () => Promise.resolve([[1]]),
    async *chat(messages) {
      asked = messages;
      yield await Promise.resolve('Friday');
      yield ' [1]';
    },
  };
  store = createStore(db, ai);
  store.indexPending = () => Promise.resolve(0);
  store.overview = () => Promise.resolve({ total: 1, notes: [{ title: 'Launch', priority: 2, tags: [] }] });
  store.findPassages = () =>
    Promise.resolve([{ noteId: ID, title: 'Launch', content: 'The launch is on Friday', similarity: 1 }]);
  const app = express();
  app.use(express.json());
  registerRoutes(
    { extend: (fn) => fn(app) },
    { store, ai: { embed: (t) => ai.embed(t), chat: (m, s) => ai.chat(m, s) }, ready: () => ready() }
  );
  await new Promise<void>((done) => {
    http = app.listen(0, '127.0.0.1', () => done());
  });
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

afterEach(() => {
  http.close();
  vi.restoreAllMocks();
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, text: await res.text() };
}

describe('notes and tags', () => {
  test.each([
    ['empty title', { ...NOTE, title: '   ' }, 'Give the note a title.'],
    ['long title', { ...NOTE, title: 'x'.repeat(201) }, 'too long'],
    ['long text', { ...NOTE, content: 'x'.repeat(50_001) }, 'too long'],
    ['wrong priority', { ...NOTE, priority: 9 }, 'error'],
    ['wrong tag id', { ...NOTE, tagIds: ['x'] }, 'error'],
    ['no body', undefined, 'error'],
  ])('refuses a note with %s', async (_name, body, message) => {
    const res = await call('POST', '/api/notes', body);
    expect(res.status).toBe(400);
    expect(res.text).toContain(message);
  });

  test('an id that is not valid gives "not found", not a server error', async () => {
    expect((await call('GET', '/api/notes/abc')).status).toBe(404);
    expect((await call('DELETE', '/api/notes/abc')).status).toBe(404);
    expect((await call('DELETE', '/api/tags/abc')).status).toBe(404);
  });

  test('explains problems that the user can fix', async () => {
    store.updateNote = () => Promise.reject(new StoreError('changed_elsewhere'));
    const res = await call('PUT', `/api/notes/${ID}`, { ...NOTE, version: 1 });
    expect(res.status).toBe(409);
    expect(JSON.parse(res.text)).toEqual({
      error: 'This note was changed in another window.',
      problem: 'changed_elsewhere',
    });
  });

  test('a database error gives a clear message and no internal details', async () => {
    const res = await call('GET', '/api/tags');
    expect(res.status).toBe(500);
    expect(res.text).not.toContain('no database');
  });

  test('a database that is not ready gives an error, and works later', async () => {
    store.listTags = () => Promise.resolve([]);
    ready = () => Promise.reject(new Error('asleep'));
    expect((await call('GET', '/api/tags')).status).toBe(500);
    ready = () => Promise.resolve();
    expect((await call('GET', '/api/tags')).status).toBe(200);
  });

  test('passes the filters on', async () => {
    const list = vi.fn(() => Promise.resolve({ total: 0, notes: [] }));
    store.listNotes = list;
    await call('GET', `/api/notes?search=%20a%20&tag=${ID}&priority=3`);
    expect(list).toHaveBeenCalledWith({ search: 'a', tagId: ID, priority: 3 });
    expect((await call('GET', '/api/notes?priority=7')).status).toBe(400);
  });
});

describe('assistant', () => {
  const ask = (question = 'When?') => call('POST', '/api/assistant/chat', { question, history: [] });

  test('sends sources first, then the text, then done', async () => {
    const { status, text } = await ask();
    expect(status).toBe(200);
    expect([...text.matchAll(/^event: (\w+)/gm)].map((m) => m[1])).toEqual(['sources', 'delta', 'delta', 'done']);
    expect(text).toContain(`{"number":1,"noteId":"${ID}","title":"Launch"}`);
    expect(asked[asked.length - 1].content).toContain('The launch is on Friday');
  });

  test('refuses an empty or too long question', async () => {
    expect((await ask('  ')).status).toBe(400);
    expect((await ask('x'.repeat(2001))).status).toBe(400);
  });

  test('a model that is down gives a clear error event', async () => {
    store.findPassages = () => Promise.reject(new Error('secret detail'));
    const { text } = await ask();
    expect(text).toContain('event: error');
    expect(text).toContain('could not answer right now');
    expect(text).not.toContain('secret detail');
  });

  test('a model that stops in the middle gives an error, not a "done"', async () => {
    ai.chat = async function* () {
      yield await Promise.resolve('Fri');
      throw new Error('cut');
    };
    const { text } = await ask();
    expect(text).toContain('event: error');
    expect(text).not.toContain('event: done');
  });
});
