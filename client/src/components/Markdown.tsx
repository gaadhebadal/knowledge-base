import DOMPurify from 'dompurify';
import { useMemo, type MouseEvent } from 'react';
import { useNavigate } from 'react-router';
import { markdownToHtml } from '@/lib/markdown';
import type { NoteTitle, Source } from '@/lib/types';

interface Props {
  text: string;
  titles?: NoteTitle[];
  sources?: Source[];
}

/** Shows Markdown as formatted text. Scripts and forms inside the text are removed. */
export function Markdown({ text, titles, sources }: Props) {
  const navigate = useNavigate();
  const html = useMemo(
    () =>
      DOMPurify.sanitize(markdownToHtml(text, { titles, sources }), {
        // An answer never needs a picture, and a picture could send note text to another site.
        FORBID_TAGS: sources ? ['style', 'form', 'button', 'img', 'video', 'audio'] : ['style', 'form', 'button'],
        FORBID_ATTR: ['style'],
      }),
    [text, titles, sources]
  );

  const openLink = (e: MouseEvent) => {
    const link = e.target instanceof Element ? e.target.closest('a') : null;
    if (!link?.href || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (link.origin === window.location.origin) void navigate(link.pathname);
    else window.open(link.href, '_blank', 'noopener,noreferrer');
  };

  return <div className="markdown" onClick={openLink} dangerouslySetInnerHTML={{ __html: html }} />;
}
