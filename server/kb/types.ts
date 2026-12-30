import type { Application } from 'express';

export type Row = Record<string, unknown>;
export type Query = (text: string, params?: unknown[]) => Promise<{ rows: Row[] }>;

/** The small part of the database that the app uses. Tests replace it with a fake. */
export interface Db {
  query: Query;
  /** Runs `work` in one transaction: all of it is saved, or none of it. */
  transaction<T>(work: (query: Query) => Promise<T>): Promise<T>;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** The two model calls that the app uses. Tests replace them with fakes. */
export interface Ai {
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>;
  chat(messages: ChatMessage[], signal: AbortSignal): AsyncIterable<string>;
}

export interface HttpServer {
  extend(fn: (app: Application) => void): void;
}
