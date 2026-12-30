import { Button, Textarea } from '@databricks/appkit-ui/react';
import { Send, Square } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext } from 'react-router';
import { Markdown } from '@/components/Markdown';
import { ErrorMessage } from '@/components/Messages';
import type { Chat, ChatTurn } from '@/lib/chat';
import { citedSources } from '@/lib/markdown';

const EXAMPLES = ['Which notes do I have?', 'What are my high priority notes about?', 'What should I do next?'];

export function AssistantPage() {
  const { turns, ask, stop, clear } = useOutletContext<Chat>();
  const [question, setQuestion] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const working = turns.at(-1)?.status === 'working';

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [turns]);

  const send = (text: string) => {
    if (!text.trim() || working) return;
    setQuestion('');
    void ask(text.trim(), turns);
  };

  return (
    <div className="mx-auto flex h-[calc(100vh-7rem)] w-full max-w-3xl flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold">Assistant</h2>
          <p className="text-sm text-muted-foreground">
            Answers come only from your saved notes. They are made by AI, so check the sources.
          </p>
        </div>
        {turns.length > 0 && (
          <Button variant="outline" size="sm" onClick={clear}>
            New chat
          </Button>
        )}
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto rounded-lg border p-4" aria-live="polite">
        {turns.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-muted-foreground">
            <p>Ask something about your notes. For example:</p>
            {EXAMPLES.map((text) => (
              <Button key={text} variant="outline" size="sm" onClick={() => send(text)}>
                {text}
              </Button>
            ))}
          </div>
        )}
        {turns.map((turn, i) => (
          <Answer key={turn.id} turn={turn} onRetry={() => void ask(turn.question, turns.slice(0, i))} />
        ))}
        {turns.length > 0 && <div ref={end} />}
      </div>

      <form
        className="flex items-end gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          send(question);
        }}
      >
        <Textarea
          aria-label="Your question"
          placeholder="Ask about your notes"
          className="max-h-40 min-h-11 flex-1 resize-none"
          rows={1}
          maxLength={2000}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(question);
            }
          }}
        />
        {working ? (
          <Button type="button" variant="outline" onClick={stop}>
            <Square className="h-4 w-4" /> Stop
          </Button>
        ) : (
          <Button type="submit" disabled={!question.trim()}>
            <Send className="h-4 w-4" /> Ask
          </Button>
        )}
      </form>
    </div>
  );
}

function Answer({ turn, onRetry }: { turn: ChatTurn; onRetry: () => void }) {
  const cited = turn.status === 'working' ? [] : citedSources(turn.answer, turn.sources);
  return (
    <div className="space-y-3">
      <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-primary px-3 py-2 text-sm break-words whitespace-pre-wrap text-primary-foreground">
        {turn.question}
      </p>
      {turn.status === 'working' && !turn.answer && (
        <p className="text-sm text-muted-foreground" role="status">
          Reading your notes…
        </p>
      )}
      {turn.answer && (
        <div className="max-w-[95%] text-sm">
          <Markdown text={turn.answer} sources={turn.sources} />
        </div>
      )}
      {cited.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span>Sources:</span>
          {cited.map((s) => (
            <Link key={s.number} to={`/notes/${s.noteId}`} className="underline underline-offset-4">
              [{s.number}] {s.title}
            </Link>
          ))}
        </div>
      )}
      {turn.waiting > 0 && (
        <p className="text-sm text-muted-foreground">
          {turn.waiting === 1 ? '1 note is' : `${turn.waiting} notes are`} not indexed yet, so this answer may miss
          recent changes.
        </p>
      )}
      {turn.status === 'stopped' && <p className="text-sm text-muted-foreground">You stopped this answer.</p>}
      {turn.status === 'error' && <ErrorMessage text={turn.error ?? 'Something went wrong.'} onRetry={onRetry} />}
    </div>
  );
}
