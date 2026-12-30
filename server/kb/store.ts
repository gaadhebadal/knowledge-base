import { z } from 'zod';
import { escapeLike, noteToChunks } from './text';
import type { Ai, Db, Query, Row } from './types';

export const LIST_LIMIT = 200;
const OVERVIEW_LIMIT = 50;
const PENDING_LIMIT = 20;
const INDEX_AT_ONCE = 2;
const SEARCH_LIMIT = 6;

const Tag = z.object({ id: z.string(), name: z.string() });
const When = z.date().transform((d) => d.toISOString());

const ListItem = z.object({
  id: z.string(),
  title: z.string(),
  excerpt: z.string(),
  priority: z.number(),
  indexed: z.boolean(),
  updatedAt: When,
  tags: z.array(Tag),
});
const FullNote = ListItem.omit({ excerpt: true }).extend({
  content: z.string(),
  version: z.number(),
  createdAt: When,
  backlinks: z.array(z.object({ id: z.string(), title: z.string() })),
});
const Passage = z.object({ noteId: z.string(), title: z.string(), content: z.string(), similarity: z.number() });
const OverviewRow = z.object({ title: z.string(), priority: z.number(), tags: z.array(z.string()) });

export type NoteListItem = z.infer<typeof ListItem>;
export type Note = z.infer<typeof FullNote>;
export type NotePassage = z.infer<typeof Passage>;
export type Overview = { total: number; notes: z.infer<typeof OverviewRow>[] };

export interface NoteInput {
  title: string;
  content: string;
  priority: number;
  tagIds: string[];
}

export interface NoteFilter {
  search?: string;
  tagId?: string;
  priority?: number;
}

export type Problem = 'not_found' | 'title_taken' | 'name_taken' | 'changed_elsewhere' | 'unknown_tag';

/** A problem that the user can understand and fix. */
export class StoreError extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}

function pgCode(err: unknown): string | undefined {
  return err instanceof Error && 'code' in err && typeof err.code === 'string' ? err.code : undefined;
}

/** Turns a "duplicate" or "missing tag" answer from the database into a clear problem. */
async function explain<T>(work: Promise<T>, duplicate: Problem): Promise<T> {
  try {
    return await work;
  } catch (err) {
    if (pgCode(err) === '23505') throw new StoreError(duplicate);
    if (pgCode(err) === '23503') throw new StoreError('unknown_tag');
    throw err;
  }
}

const TAGS_OF_NOTE = `
  COALESCE((
    SELECT json_agg(json_build_object('id', t.id, 'name', t.name) ORDER BY lower(t.name))
    FROM kb.note_tags nt JOIN kb.tags t ON t.id = nt.tag_id
    WHERE nt.note_id = n.id
  ), '[]'::json) AS tags`;

async function setTags(query: Query, noteId: string, tagIds: string[]): Promise<void> {
  await query('DELETE FROM kb.note_tags WHERE note_id = $1', [noteId]);
  await query('INSERT INTO kb.note_tags (note_id, tag_id) SELECT $1, unnest($2::uuid[])', [
    noteId,
    [...new Set(tagIds)],
  ]);
}

function firstId(rows: Row[]): string | undefined {
  return z.object({ id: z.string() }).safeParse(rows[0]).data?.id;
}

export function createStore(db: Db, ai: Ai) {
  /**
   * Makes the assistant's copy of one note match the saved note.
   * If the note changes while this runs, the result is thrown away and the newer save does its own.
   */
  async function indexNote(noteId: string): Promise<void> {
    const { rows } = await db.query(
      `SELECT n.title, n.content, n.rev, ${TAGS_OF_NOTE} FROM kb.notes n WHERE n.id = $1`,
      [noteId]
    );
    if (rows.length === 0) return;
    const note = z
      .object({ title: z.string(), content: z.string(), rev: z.number(), tags: z.array(Tag) })
      .parse(rows[0]);
    const chunks = noteToChunks({ ...note, tags: note.tags.map((t) => t.name) });
    const vectors = await ai.embed(chunks);

    await db.transaction(async (query) => {
      const current = await query('SELECT id FROM kb.notes WHERE id = $1 AND rev = $2 FOR UPDATE', [noteId, note.rev]);
      if (current.rows.length === 0) return;
      await query('DELETE FROM kb.note_chunks WHERE note_id = $1', [noteId]);
      await query(
        `INSERT INTO kb.note_chunks (note_id, chunk_no, content, embedding)
         SELECT $1, c.no, c.content, c.embedding::kb.vector
         FROM unnest($2::int[], $3::text[], $4::text[]) AS c(no, content, embedding)`,
        [noteId, chunks.map((_, i) => i), chunks, vectors.map((v) => JSON.stringify(v))]
      );
      await query('UPDATE kb.notes SET indexed_rev = rev WHERE id = $1', [noteId]);
    });
  }

  /** Indexes several notes. One failure does not stop the others, and the notes stay saved. */
  async function indexMany(noteIds: string[]): Promise<void> {
    const waiting = [...noteIds];
    const worker = async () => {
      for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
        try {
          await indexNote(id);
        } catch (err) {
          console.error('[kb] Could not index a note:', err instanceof Error ? err.message : err);
        }
      }
    };
    await Promise.all(Array.from({ length: INDEX_AT_ONCE }, worker));
  }

  async function getNote(id: string): Promise<Note> {
    const { rows } = await db.query(
      `SELECT n.id, n.title, n.content, n.priority, n.version, n.indexed_rev = n.rev AS indexed,
              n.created_at AS "createdAt", n.updated_at AS "updatedAt", ${TAGS_OF_NOTE},
              COALESCE((
                SELECT json_agg(json_build_object('id', o.id, 'title', o.title) ORDER BY lower(o.title))
                FROM kb.notes o
                WHERE o.id <> n.id AND position(lower('[[' || n.title || ']]') IN lower(o.content)) > 0
              ), '[]'::json) AS backlinks
       FROM kb.notes n WHERE n.id = $1`,
      [id]
    );
    if (rows.length === 0) throw new StoreError('not_found');
    return FullNote.parse(rows[0]);
  }

  return {
    getNote,

    async listNotes(filter: NoteFilter): Promise<{ total: number; notes: NoteListItem[] }> {
      const params = [
        filter.search ? `%${escapeLike(filter.search)}%` : null,
        filter.tagId ?? null,
        filter.priority ?? null,
      ];
      const where = `
        ($1::text IS NULL OR n.title ILIKE $1 OR n.content ILIKE $1)
        AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM kb.note_tags f WHERE f.note_id = n.id AND f.tag_id = $2))
        AND ($3::int IS NULL OR n.priority = $3)`;
      const [count, list] = await Promise.all([
        db.query(`SELECT count(*)::int AS total FROM kb.notes n WHERE ${where}`, params),
        db.query(
          `SELECT n.id, n.title, left(n.content, 240) AS excerpt, n.priority, n.indexed_rev = n.rev AS indexed,
                  n.updated_at AS "updatedAt", ${TAGS_OF_NOTE}
           FROM kb.notes n WHERE ${where}
           ORDER BY n.updated_at DESC LIMIT ${LIST_LIMIT}`,
          params
        ),
      ]);
      return {
        total: z.object({ total: z.number() }).parse(count.rows[0]).total,
        notes: z.array(ListItem).parse(list.rows),
      };
    },

    async listTitles(): Promise<{ id: string; title: string }[]> {
      const { rows } = await db.query('SELECT id, title FROM kb.notes ORDER BY lower(title)');
      return z.array(z.object({ id: z.string(), title: z.string() })).parse(rows);
    },

    async createNote(input: NoteInput): Promise<Note> {
      const id = await explain(
        db.transaction(async (query) => {
          const { rows } = await query(
            'INSERT INTO kb.notes (title, content, priority) VALUES ($1, $2, $3) RETURNING id',
            [input.title, input.content, input.priority]
          );
          const newId = firstId(rows);
          if (!newId) throw new Error('The database did not return the new note');
          await setTags(query, newId, input.tagIds);
          return newId;
        }),
        'title_taken'
      );
      await indexMany([id]);
      return getNote(id);
    },

    async updateNote(id: string, version: number, input: NoteInput): Promise<Note> {
      await explain(
        db.transaction(async (query) => {
          const { rows } = await query(
            `UPDATE kb.notes SET title = $3, content = $4, priority = $5,
                    version = version + 1, rev = rev + 1, updated_at = NOW()
             WHERE id = $1 AND version = $2 RETURNING id`,
            [id, version, input.title, input.content, input.priority]
          );
          if (rows.length === 0) {
            const existing = await query('SELECT id FROM kb.notes WHERE id = $1', [id]);
            throw new StoreError(existing.rows.length > 0 ? 'changed_elsewhere' : 'not_found');
          }
          await setTags(query, id, input.tagIds);
        }),
        'title_taken'
      );
      await indexMany([id]);
      return getNote(id);
    },

    async deleteNote(id: string): Promise<void> {
      const { rows } = await db.query('DELETE FROM kb.notes WHERE id = $1 RETURNING id', [id]);
      if (rows.length === 0) throw new StoreError('not_found');
    },

    /** Tries again after a failed index. The error is passed on, so the user sees it. */
    async retryIndex(id: string): Promise<Note> {
      await indexNote(id);
      return getNote(id);
    },

    async listTags(): Promise<{ id: string; name: string; noteCount: number }[]> {
      const { rows } = await db.query(
        `SELECT t.id, t.name, count(nt.note_id)::int AS "noteCount"
         FROM kb.tags t LEFT JOIN kb.note_tags nt ON nt.tag_id = t.id
         GROUP BY t.id ORDER BY lower(t.name)`
      );
      return z.array(Tag.extend({ noteCount: z.number() })).parse(rows);
    },

    async createTag(name: string): Promise<{ id: string; name: string }> {
      const { rows } = await explain(
        db.query('INSERT INTO kb.tags (name) VALUES ($1) RETURNING id, name', [name]),
        'name_taken'
      );
      return Tag.parse(rows[0]);
    },

    async renameTag(id: string, name: string): Promise<void> {
      const noteIds = await explain(
        db.transaction(async (query) => {
          const { rows } = await query('UPDATE kb.tags SET name = $2 WHERE id = $1 RETURNING id', [id, name]);
          if (rows.length === 0) throw new StoreError('not_found');
          return markNotesOfTag(query, id);
        }),
        'name_taken'
      );
      await indexMany(noteIds);
    },

    async deleteTag(id: string): Promise<void> {
      const noteIds = await db.transaction(async (query) => {
        const marked = await markNotesOfTag(query, id);
        const { rows } = await query('DELETE FROM kb.tags WHERE id = $1 RETURNING id', [id]);
        if (rows.length === 0) throw new StoreError('not_found');
        return marked;
      });
      await indexMany(noteIds);
    },

    /** Indexes notes that an earlier save could not. Returns how many are still waiting. */
    async indexPending(): Promise<number> {
      const pending = await db.query(
        `SELECT id FROM kb.notes WHERE indexed_rev <> rev ORDER BY updated_at DESC LIMIT ${PENDING_LIMIT}`
      );
      if (pending.rows.length === 0) return 0;
      await indexMany(
        z
          .array(z.object({ id: z.string() }))
          .parse(pending.rows)
          .map((r) => r.id)
      );
      const { rows } = await db.query('SELECT count(*)::int AS total FROM kb.notes WHERE indexed_rev <> rev');
      return z.object({ total: z.number() }).parse(rows[0]).total;
    },

    async findPassages(question: string, signal: AbortSignal): Promise<NotePassage[]> {
      const [vector] = await ai.embed([question], signal);
      const { rows } = await db.query(
        `SELECT n.id AS "noteId", n.title, c.content, 1 - (c.embedding OPERATOR(kb.<=>) $1::kb.vector) AS similarity
         FROM kb.note_chunks c JOIN kb.notes n ON n.id = c.note_id
         ORDER BY c.embedding OPERATOR(kb.<=>) $1::kb.vector LIMIT ${SEARCH_LIMIT}`,
        [JSON.stringify(vector)]
      );
      return z.array(Passage).parse(rows);
    },

    async overview(): Promise<Overview> {
      const [count, list] = await Promise.all([
        db.query('SELECT count(*)::int AS total FROM kb.notes'),
        db.query(
          `SELECT n.title, n.priority,
                  ARRAY(SELECT t.name FROM kb.note_tags nt JOIN kb.tags t ON t.id = nt.tag_id
                        WHERE nt.note_id = n.id ORDER BY lower(t.name)) AS tags
           FROM kb.notes n ORDER BY n.updated_at DESC LIMIT ${OVERVIEW_LIMIT}`
        ),
      ]);
      return {
        total: z.object({ total: z.number() }).parse(count.rows[0]).total,
        notes: z.array(OverviewRow).parse(list.rows),
      };
    },
  };
}

/** Marks every note with this tag as "to be indexed again" and returns the note ids. */
async function markNotesOfTag(query: Query, tagId: string): Promise<string[]> {
  const { rows } = await query(
    `UPDATE kb.notes SET rev = rev + 1
     WHERE id IN (SELECT note_id FROM kb.note_tags WHERE tag_id = $1) RETURNING id`,
    [tagId]
  );
  return z
    .array(z.object({ id: z.string() }))
    .parse(rows)
    .map((r) => r.id);
}

export type Store = ReturnType<typeof createStore>;
