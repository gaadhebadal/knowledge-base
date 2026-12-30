export const CHUNK_SIZE = 1500;
export const CHUNK_OVERLAP = 200;

/** Finds a good place to cut at or before `end`: a paragraph, a line, a sentence or a word. */
function cutPoint(text: string, start: number, end: number): number {
  if (end >= text.length) return text.length;
  const earliest = start + Math.floor(CHUNK_SIZE / 2);
  for (const mark of ['\n\n', '\n', '. ', ' ']) {
    const at = text.lastIndexOf(mark, end - mark.length);
    if (at >= earliest) return at + mark.length;
  }
  return end;
}

/** Cuts a long text into pieces that overlap a little, so no fact is lost at a border. */
export function splitText(text: string): string[] {
  const clean = text.trim();
  const pieces: string[] = [];
  let start = 0;
  while (start < clean.length) {
    const end = cutPoint(clean, start, start + CHUNK_SIZE);
    pieces.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = end - CHUNK_OVERLAP;
  }
  return pieces.filter((piece) => piece !== '');
}

/** Each piece carries the title and tags, so the assistant can find a note by them too. */
export function noteToChunks(note: { title: string; content: string; tags: string[] }): string[] {
  const header = `Note: ${note.title}\nTags: ${note.tags.length > 0 ? note.tags.join(', ') : 'none'}`;
  const pieces = splitText(note.content);
  return pieces.length === 0 ? [header] : pieces.map((piece) => `${header}\n\n${piece}`);
}

/** Makes %, _ and \ in a search text match themselves in a SQL LIKE. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}
