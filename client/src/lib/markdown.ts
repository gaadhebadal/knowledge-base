import { Marked } from 'marked';
import type { NoteTitle, Source } from './types';

// "[1]" or "[1, 2]", but not a normal link such as "[1](https://...)"
const CITATION = /\[(\d+(?:\s*,\s*\d+)*)\](?!\()/;
const NOTE_LINK = /\[\[([^[\]\n]+)\]\]/;

export interface MarkdownContext {
  /** Notes that [[Title]] can point to. */
  titles?: NoteTitle[];
  /** Notes that [1] can point to in an answer. */
  sources?: Source[];
}

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c
  );
}

function citedNumbers(text: string): number[] {
  return text.split(',').map((n) => Number(n.trim()));
}

/** The sources that an answer really names, in number order. */
export function citedSources(answer: string, sources: Source[]): Source[] {
  const numbers = new Set([...answer.matchAll(new RegExp(CITATION, 'g'))].flatMap((m) => citedNumbers(m[1])));
  return sources.filter((s) => numbers.has(s.number));
}

/** Takes the source numbers out of an old answer, because they change with each question. */
export function withoutCitations(answer: string): string {
  return answer.replace(new RegExp(`\\s*${CITATION.source}`, 'g'), '');
}

/** Turns Markdown into HTML. The result is NOT safe yet: clean it before showing it. */
export function markdownToHtml(text: string, { titles, sources }: MarkdownContext): string {
  const marked = new Marked({ gfm: true, breaks: true });
  marked.use({
    extensions: [
      {
        name: 'noteLink',
        level: 'inline',
        start: (src) => src.indexOf('[['),
        tokenizer(src) {
          const match = new RegExp(`^${NOTE_LINK.source}`).exec(src);
          return match ? { type: 'noteLink', raw: match[0], title: match[1] } : undefined;
        },
        renderer(token) {
          const wanted = String(token.title);
          const note = titles?.find((t) => t.title.toLowerCase() === wanted.toLowerCase());
          return note ? `<a href="/notes/${note.id}">${escapeHtml(note.title)}</a>` : escapeHtml(wanted);
        },
      },
      {
        name: 'citation',
        level: 'inline',
        start: (src) => src.search(CITATION),
        tokenizer(src) {
          const match = sources && new RegExp(`^${CITATION.source}`).exec(src);
          return match ? { type: 'citation', raw: match[0], numbers: match[1] } : undefined;
        },
        renderer(token) {
          return citedNumbers(String(token.numbers))
            .map((n) => {
              const source = sources?.find((s) => s.number === n);
              return source ? `<a href="/notes/${source.noteId}" title="${escapeHtml(source.title)}">[${n}]</a>` : '';
            })
            .join('');
        },
      },
    ],
  });
  return marked.parse(text, { async: false });
}
