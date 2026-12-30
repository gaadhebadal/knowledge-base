# Knowledge Base

A notes app with a Markdown editor, tags, linked notes and an AI assistant that answers from your notes.
It runs on Databricks Apps (AppKit) and Lakebase Postgres with pgvector. Made for the Databricks AppQuest, Quest 5.

App (asks for a Databricks login): https://knowledge-base-7474652565843560.aws.databricksapps.com

## Features

- Markdown editor with a live, safe preview
- Tags: create, rename, delete, filter
- AI assistant (RAG) that shows its sources and knows a change as soon as a note is saved
- Linked notes: write `[[Title]]`; each note shows "Linked from"
- Priority, search and filters

## Code

- `server/kb/` – server: `routes.ts` (web API), `store.ts` (database and indexing), `assistant.ts` (instructions
  for the model), `ai.ts` (model calls), `schema.ts` (tables), `text.ts` (cutting notes into pieces)
- `client/src/` – screens
- `PLAN.md`, `plans/` – how it was planned. The assistant follows the
  [DevHub RAG chat template](https://developers.databricks.com/templates/rag-chat)

It was built with Claude Code from these plans.

## Run your own

You need a Databricks workspace with a Lakebase project. In `databricks.yml`, change `host`, `postgres_branch` and
`postgres_database` to yours.

```bash
npm install
npm test
databricks apps deploy   # first: the deployed app creates the tables
cp .env.example .env     # then fill it in for a local run
npm run dev
```

Everyone who can open the app sees all notes. Do not store private information in it.

## Licence

MIT, see `LICENSE`. Parts from the AppKit starter template are under Apache-2.0, see `licenses/`.
