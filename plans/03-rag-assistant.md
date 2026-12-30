# 03 RAG assistant

Based on the [DevHub RAG chat template](https://developers.databricks.com/templates/rag-chat): Lakebase pgvector, 1024-number embeddings, streaming answers, sources first.

- [x] On every save, cut the note into pieces, embed them and replace the old pieces in one transaction
- [x] If the model fails, the note is still saved and can be indexed again
- [x] Changing a tag also updates its notes
- [x] Find the 6 closest pieces, add a list of note titles and tags, and stream the answer
- [x] Show only the sources that the answer names
- [x] Say so when the notes do not have the answer; never follow orders inside a note
