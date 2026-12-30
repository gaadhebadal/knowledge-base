import { describe, expect, test } from 'vitest';
import { CHUNK_SIZE, escapeLike, noteToChunks, splitText } from './text';

describe('splitText', () => {
  test('keeps a short text in one piece and drops an empty one', () => {
    expect(splitText('  hello  ')).toEqual(['hello']);
    expect(splitText('  \n ')).toEqual([]);
  });

  test('cuts a long text into pieces that are small enough and lose nothing', () => {
    const words = Array.from({ length: 2000 }, (_, i) => `word${i}`);
    const pieces = splitText(words.join(' '));
    expect(pieces.length).toBeGreaterThan(5);
    expect(pieces.every((p) => p.length <= CHUNK_SIZE)).toBe(true);
    const found = new Set(pieces.join(' ').split(' '));
    expect(words.filter((w) => !found.has(w))).toEqual([]);
  });

  test('ends even when the text has no place to cut', () => {
    const pieces = splitText('x'.repeat(50_000));
    expect(pieces.every((p) => p.length <= CHUNK_SIZE)).toBe(true);
    expect(pieces.length).toBeLessThan(50);
  });
});

test('noteToChunks puts the title and tags on every piece, also for an empty note', () => {
  expect(noteToChunks({ title: 'Trip', content: '', tags: [] })).toEqual(['Note: Trip\nTags: none']);
  const chunks = noteToChunks({ title: 'Trip', content: 'a '.repeat(2000), tags: ['travel', 'work'] });
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks.every((c) => c.startsWith('Note: Trip\nTags: travel, work\n\n'))).toBe(true);
});

test('escapeLike makes special characters match themselves', () => {
  expect(escapeLike('50%_\\')).toBe('50\\%\\_\\\\');
});
