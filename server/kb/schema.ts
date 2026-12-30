import type { Db } from './types';

export const EMBEDDING_SIZE = 1024;

const SETUP_SQL = `
  CREATE SCHEMA IF NOT EXISTS kb;
  CREATE EXTENSION IF NOT EXISTS vector SCHEMA kb;

  CREATE TABLE IF NOT EXISTS kb.notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    priority SMALLINT NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3),
    version INTEGER NOT NULL DEFAULT 1,
    rev INTEGER NOT NULL DEFAULT 1,
    indexed_rev INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS notes_title_key ON kb.notes (lower(title));

  CREATE TABLE IF NOT EXISTS kb.tags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS tags_name_key ON kb.tags (lower(name));

  CREATE TABLE IF NOT EXISTS kb.note_tags (
    note_id UUID NOT NULL REFERENCES kb.notes(id) ON DELETE CASCADE,
    tag_id UUID NOT NULL REFERENCES kb.tags(id) ON DELETE CASCADE,
    PRIMARY KEY (note_id, tag_id)
  );
  CREATE INDEX IF NOT EXISTS note_tags_tag_idx ON kb.note_tags (tag_id);

  CREATE TABLE IF NOT EXISTS kb.note_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    note_id UUID NOT NULL REFERENCES kb.notes(id) ON DELETE CASCADE,
    chunk_no INTEGER NOT NULL,
    content TEXT NOT NULL,
    embedding kb.vector(${EMBEDDING_SIZE}) NOT NULL,
    UNIQUE (note_id, chunk_no)
  );
`;

/**
 * Makes sure the tables exist. Only the deployed app creates them, so that its own
 * identity owns the schema. A local run uses the tables and never creates them.
 */
export async function prepareDatabase(db: Db, mayCreate: boolean): Promise<void> {
  if (mayCreate) {
    await db.query(SETUP_SQL);
    return;
  }
  const { rows } = await db.query(`SELECT to_regclass('kb.note_chunks') IS NOT NULL AS ready`);
  if (rows[0]?.ready !== true) {
    throw new Error('The kb tables do not exist yet. Deploy the app once before running it locally.');
  }
}
