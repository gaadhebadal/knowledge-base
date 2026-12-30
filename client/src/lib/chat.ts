import { useCallback, useRef, useState } from 'react';
import { errorText, readError } from './api';
import { withoutCitations } from './markdown';
import { readEvents } from './sse';
import type { Source } from './types';

const HISTORY_LENGTH = 6;

export interface ChatTurn {
  id: number;
  question: string;
  answer: string;
  sources: Source[];
  /** Notes that the assistant could not read yet. */
  waiting: number;
  status: 'working' | 'done' | 'stopped' | 'error';
  error?: string;
}

/** Keeps the conversation and streams new answers into it. */
export function useChat() {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const running = useRef<AbortController>(undefined);
  const nextId = useRef(1);

  const ask = useCallback(async (question: string, earlier: ChatTurn[]) => {
    const id = nextId.current++;
    const controller = new AbortController();
    running.current = controller;
    const update = (change: (turn: ChatTurn) => Partial<ChatTurn>) =>
      setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...change(t) } : t)));
    setTurns([...earlier, { id, question, answer: '', sources: [], waiting: 0, status: 'working' }]);

    const history = earlier
      .filter((t) => t.status === 'done')
      .slice(-HISTORY_LENGTH / 2)
      .flatMap((t) => [
        { role: 'user', content: t.question },
        { role: 'assistant', content: withoutCitations(t.answer) },
      ]);
    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, history }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) throw await readError(res);
      for await (const { event, data } of readEvents(res.body)) {
        if (event === 'sources') {
          const { sources, waiting } = JSON.parse(data) as { sources: Source[]; waiting: number };
          update(() => ({ sources, waiting }));
        } else if (event === 'delta') {
          const { text } = JSON.parse(data) as { text: string };
          update((t) => ({ answer: t.answer + text }));
        } else if (event === 'error') {
          const { error } = JSON.parse(data) as { error: string };
          update(() => ({ status: 'error', error }));
          return;
        } else if (event === 'done') {
          update(() => ({ status: 'done' }));
          return;
        }
      }
      update(() => ({ status: 'error', error: 'The connection was cut before the answer was complete.' }));
    } catch (err) {
      if (controller.signal.aborted) update(() => ({ status: 'stopped' }));
      else update(() => ({ status: 'error', error: errorText(err) }));
    }
  }, []);

  const stop = useCallback(() => running.current?.abort(), []);
  const clear = useCallback(() => {
    running.current?.abort();
    setTurns([]);
  }, []);
  return { turns, ask, stop, clear };
}

export type Chat = ReturnType<typeof useChat>;
