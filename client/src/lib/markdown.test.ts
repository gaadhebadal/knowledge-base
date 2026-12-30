import { describe, expect, test } from 'vitest';
import { citedSources, markdownToHtml, withoutCitations } from './markdown';
import { readEvents } from './sse';

const titles = [{ id: 'n1', title: 'Trip <plan>' }];
const sources = [
  { number: 1, noteId: 'a', title: 'A' },
  { number: 2, noteId: 'b', title: 'B' },
];

describe('markdownToHtml', () => {
  test('formats headings, lists, tables and code', () => {
    const html = markdownToHtml('# H\n\n- [x] a\n\n|a|b|\n|-|-|\n|1|2|\n\n`c`', {});
    for (const part of ['<h1>H</h1>', '<li>', 'checkbox', '<table>', '<code>c</code>']) expect(html).toContain(part);
  });

  test('links [[Title]] in any letter case, and shows an unknown title as plain text', () => {
    expect(markdownToHtml('see [[trip <PLAN>]]', { titles })).toContain('<a href="/notes/n1">Trip &lt;plan&gt;</a>');
    const unknown = markdownToHtml('see [[<b>nope</b>]]', { titles });
    expect(unknown).not.toContain('<a ');
    expect(unknown).toContain('&lt;b&gt;nope');
  });

  test('does not link inside code', () => {
    expect(markdownToHtml('`[[Trip <plan>]]`', { titles })).not.toContain('<a ');
  });

  test('turns [1] into a link to the source, but keeps normal links', () => {
    const html = markdownToHtml('Friday [1, 2] and [3](https://x.test)', { sources });
    expect(html).toContain('<a href="/notes/a" title="A">[1]</a><a href="/notes/b" title="B">[2]</a>');
    expect(html).toContain('<a href="https://x.test">3</a>');
    expect(markdownToHtml('Friday [1]', {})).toContain('[1]');
  });
});

test('citedSources lists only the sources that the answer names', () => {
  expect(citedSources('Friday [2].', sources)).toEqual([sources[1]]);
  expect(citedSources('Not in your notes.', sources)).toEqual([]);
});

test('withoutCitations takes the numbers out of an old answer', () => {
  expect(withoutCitations('Friday [1][2]. Ok [1, 2]')).toBe('Friday. Ok');
});

test('readEvents reads events that arrive in parts and skips signs of life', async () => {
  const parts = [': start\n\nevent: del', 'ta\ndata: {"text":"a"}\n', '\n: wait\n\nevent: done\ndata: {}\n\n'];
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const p of parts) controller.enqueue(new TextEncoder().encode(p));
      controller.close();
    },
  });
  const events = [];
  for await (const e of readEvents(body)) events.push(e);
  expect(events).toEqual([
    { event: 'delta', data: '{"text":"a"}' },
    { event: 'done', data: '{}' },
  ]);
});
