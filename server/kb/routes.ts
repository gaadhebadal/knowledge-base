import type { Request, Response } from 'express';
import { z } from 'zod';
import { buildMessages, numberSources } from './assistant';
import { StoreError, type Problem, type Store } from './store';
import type { Ai, HttpServer } from './types';

const ANSWER_TIMEOUT_MS = 90_000;
const HEARTBEAT_MS = 10_000;

const Id = z.uuid();
const NoteBody = z.object({
  title: z.string().trim().min(1, 'Give the note a title.').max(200, 'The title is too long (200 characters at most).'),
  content: z.string().max(50_000, 'The note is too long (50,000 characters at most).'),
  priority: z.number().int().min(1).max(3),
  tagIds: z.array(Id).max(20, 'A note can have 20 tags at most.'),
});
const TagBody = z.object({
  name: z.string().trim().min(1, 'Give the tag a name.').max(40, 'The tag name is too long (40 characters at most).'),
});
const ListQuery = z.object({
  search: z.string().trim().max(200).optional(),
  tag: Id.optional(),
  priority: z.coerce.number().int().min(1).max(3).optional(),
});
const ChatBody = z.object({
  question: z
    .string()
    .trim()
    .min(1, 'Type a question first.')
    .max(2000, 'The question is too long (2,000 characters at most).'),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(20_000) })).max(10),
});

const PROBLEMS: Record<Problem, { status: number; message: string }> = {
  not_found: { status: 404, message: 'Not found. It may have been deleted.' },
  title_taken: { status: 409, message: 'Another note already has this title. Please choose a different one.' },
  name_taken: { status: 409, message: 'This tag already exists.' },
  changed_elsewhere: { status: 409, message: 'This note was changed in another window.' },
  unknown_tag: { status: 400, message: 'One of the tags no longer exists. Please choose the tags again.' },
};

class InputError extends Error {}

function read<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new InputError(parsed.error.issues[0]?.message ?? 'The input is not valid.');
  return parsed.data;
}

/** An id that is not valid cannot exist, so it gives the same answer as an unknown one. */
function readId(req: Request): string {
  const parsed = Id.safeParse(req.params.id);
  if (!parsed.success) throw new StoreError('not_found');
  return parsed.data;
}

function sendError(res: Response, err: unknown): void {
  if (err instanceof InputError) {
    res.status(400).json({ error: err.message });
  } else if (err instanceof StoreError) {
    const { status, message } = PROBLEMS[err.problem];
    res.status(status).json({ error: message, problem: err.problem });
  } else {
    console.error('[kb] Request failed:', err);
    res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
  }
}

export function registerRoutes(server: HttpServer, deps: { store: Store; ai: Ai; ready: () => Promise<void> }) {
  const { store, ai, ready } = deps;

  /** Waits for the database, runs the handler, and turns any error into a clear answer. */
  const handle = (work: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response) => {
    try {
      await ready();
      await work(req, res);
    } catch (err) {
      sendError(res, err);
    }
  };

  server.extend((app) => {
    app.get(
      '/api/notes',
      handle(async (req, res) => {
        const query = read(ListQuery, req.query);
        res.json(await store.listNotes({ search: query.search, tagId: query.tag, priority: query.priority }));
      })
    );
    app.get(
      '/api/notes/titles',
      handle(async (_req, res) => {
        res.json(await store.listTitles());
      })
    );
    app.get(
      '/api/notes/:id',
      handle(async (req, res) => {
        res.json(await store.getNote(readId(req)));
      })
    );
    app.post(
      '/api/notes',
      handle(async (req, res) => {
        res.status(201).json(await store.createNote(read(NoteBody, req.body)));
      })
    );
    app.put(
      '/api/notes/:id',
      handle(async (req, res) => {
        const { version, ...input } = read(NoteBody.extend({ version: z.number().int() }), req.body);
        res.json(await store.updateNote(readId(req), version, input));
      })
    );
    app.delete(
      '/api/notes/:id',
      handle(async (req, res) => {
        await store.deleteNote(readId(req));
        res.status(204).end();
      })
    );
    app.post(
      '/api/notes/:id/index',
      handle(async (req, res) => {
        res.json(await store.retryIndex(readId(req)));
      })
    );

    app.get(
      '/api/tags',
      handle(async (_req, res) => {
        res.json(await store.listTags());
      })
    );
    app.post(
      '/api/tags',
      handle(async (req, res) => {
        res.status(201).json(await store.createTag(read(TagBody, req.body).name));
      })
    );
    app.put(
      '/api/tags/:id',
      handle(async (req, res) => {
        await store.renameTag(readId(req), read(TagBody, req.body).name);
        res.status(204).end();
      })
    );
    app.delete(
      '/api/tags/:id',
      handle(async (req, res) => {
        await store.deleteTag(readId(req));
        res.status(204).end();
      })
    );

    app.post(
      '/api/assistant/chat',
      handle(async (req, res) => {
        const { question, history } = read(ChatBody, req.body);
        await answer(res, question, history);
      })
    );
  });

  /** Streams: `sources` first, then `delta` for each piece of text, then `done` or `error`. */
  async function answer(res: Response, question: string, history: z.infer<typeof ChatBody>['history']) {
    const stopped = new AbortController();
    const signal = AbortSignal.any([stopped.signal, AbortSignal.timeout(ANSWER_TIMEOUT_MS)]);
    res.on('close', () => stopped.abort());
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    res.write(': start\n\n');
    const heartbeat = setInterval(() => res.write(': wait\n\n'), HEARTBEAT_MS);
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

    try {
      const waiting = await store.indexPending();
      const [passages, overview] = await Promise.all([store.findPassages(question, signal), store.overview()]);
      const sources = numberSources(passages);
      send('sources', { sources, waiting });
      let length = 0;
      for await (const text of ai.chat(buildMessages({ question, history, passages, sources, overview }), signal)) {
        length += text.length;
        send('delta', { text });
      }
      if (length === 0) throw new Error('The chat model sent an empty answer');
      send('done', {});
    } catch (err) {
      if (!stopped.signal.aborted) {
        console.error('[kb] Answer failed:', err);
        send('error', { error: 'The assistant could not answer right now. Please try again.' });
      }
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  }
}
