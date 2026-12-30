import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@databricks/appkit-ui/react';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { ConfirmDelete } from '@/components/ConfirmDelete';
import { Markdown } from '@/components/Markdown';
import { ErrorMessage, LoadingRows } from '@/components/Messages';
import { TagPicker } from '@/components/TagPicker';
import { api, ApiError, errorText, useLoad } from '@/lib/api';
import { PRIORITIES, type Note, type NoteTitle, type Tag } from '@/lib/types';

interface Draft {
  title: string;
  content: string;
  priority: number;
  tagIds: string[];
}

const EMPTY: Draft = { title: '', content: '', priority: 2, tagIds: [] };

function toDraft(note: Note): Draft {
  return { title: note.title, content: note.content, priority: note.priority, tagIds: note.tags.map((t) => t.id) };
}

function same(a: Draft, b: Draft): boolean {
  return (
    a.title.trim() === b.title.trim() &&
    a.content === b.content &&
    a.priority === b.priority &&
    [...a.tagIds].sort().join() === [...b.tagIds].sort().join()
  );
}

export function NewNotePage() {
  return <Editor />;
}

export function NotePage() {
  const { id = '' } = useParams();
  return <SavedNote key={id} id={id} />;
}

function SavedNote({ id }: { id: string }) {
  const { data, error, loading, reload } = useLoad<Note>(`/api/notes/${id}`);
  if (error) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <BackLink />
        <ErrorMessage text={error} onRetry={reload} />
      </div>
    );
  }
  if (!data || loading) return <LoadingRows />;
  return <Editor key={data.version} initial={data} onReload={reload} />;
}

function BackLink() {
  return (
    <Link to="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> All notes
    </Link>
  );
}

function Editor({ initial, onReload }: { initial?: Note; onReload?: () => void }) {
  const navigate = useNavigate();
  const titles = useLoad<NoteTitle[]>('/api/notes/titles');
  const allTags = useLoad<Tag[]>('/api/tags');
  const [newTags, setNewTags] = useState<Tag[]>([]);
  const [note, setNote] = useState(initial);
  const [draft, setDraft] = useState<Draft>(initial ? toDraft(initial) : EMPTY);
  const [phoneView, setPhoneView] = useState<'write' | 'preview'>('write');
  const [busy, setBusy] = useState<'save' | 'index' | 'delete'>();
  const [error, setError] = useState<string>();
  const [conflict, setConflict] = useState(false);
  const leaving = useRef(false);

  const dirty = !same(draft, note ? toDraft(note) : EMPTY);
  const blocker = useBlocker(() => dirty && !leaving.current);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = (part: Partial<Draft>) => setDraft((d) => ({ ...d, ...part }));

  const run = async (kind: 'save' | 'index' | 'delete', work: () => Promise<void>) => {
    setBusy(kind);
    setError(undefined);
    try {
      await work();
    } catch (err) {
      if (err instanceof ApiError && err.problem === 'changed_elsewhere') setConflict(true);
      else setError(errorText(err));
    } finally {
      setBusy(undefined);
    }
  };

  const save = (overwrite = false) =>
    run('save', async () => {
      if (!note) {
        const created = await api<Note>('/api/notes', 'POST', draft);
        leaving.current = true;
        await navigate(`/notes/${created.id}`, { replace: true });
        return;
      }
      const version = overwrite ? (await api<Note>(`/api/notes/${note.id}`)).version : note.version;
      setNote(await api<Note>(`/api/notes/${note.id}`, 'PUT', { ...draft, version }));
      setConflict(false);
      titles.reload();
    });

  const remove = () =>
    run('delete', async () => {
      await api(`/api/notes/${note?.id}`, 'DELETE');
      leaving.current = true;
      await navigate('/');
    });

  const retryIndex = () =>
    run('index', async () => {
      const { indexed } = await api<Note>(`/api/notes/${note?.id}/index`, 'POST');
      setNote((n) => n && { ...n, indexed });
    });

  const tags = [...(allTags.data ?? []), ...newTags.filter((t) => !allTags.data?.some((a) => a.id === t.id))];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackLink />
        <div className="flex flex-wrap items-center gap-2">
          {note && <IndexStatus note={note} busy={busy === 'index'} onRetry={() => void retryIndex()} />}
          {dirty && <span className="text-sm text-muted-foreground">Not saved</span>}
          {note && (
            <ConfirmDelete
              what={`“${note.title}”`}
              explanation="The note is removed for good, and the assistant forgets it."
              disabled={busy !== undefined}
              onConfirm={() => void remove()}
            />
          )}
          <Button size="sm" disabled={busy !== undefined || !dirty || !draft.title.trim()} onClick={() => void save()}>
            {busy === 'save' ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>

      {blocker.state === 'blocked' && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>You have changes that are not saved.</span>
            <Button size="sm" variant="outline" onClick={() => blocker.reset()}>
              Stay here
            </Button>
            <Button size="sm" variant="outline" onClick={() => blocker.proceed()}>
              Leave without saving
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {conflict && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>This note was changed in another window. Which text do you want to keep?</span>
            <Button size="sm" variant="outline" disabled={busy !== undefined} onClick={onReload}>
              Load the other text
            </Button>
            <Button size="sm" variant="outline" disabled={busy !== undefined} onClick={() => void save(true)}>
              Keep my text
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {error && <ErrorMessage text={error} />}

      <div className="grid gap-4 md:grid-cols-[1fr_10rem]">
        <div className="space-y-1">
          <Label htmlFor="title">Title</Label>
          <Input
            id="title"
            maxLength={200}
            placeholder="What is this note about?"
            value={draft.title}
            onChange={(e) => change({ title: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="priority">Priority</Label>
          <Select value={String(draft.priority)} onValueChange={(v) => change({ priority: Number(v) })}>
            <SelectTrigger id="priority" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORITIES.map((p) => (
                <SelectItem key={p.value} value={String(p.value)}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1">
        <Label>Tags</Label>
        {allTags.error ? (
          <ErrorMessage text={allTags.error} onRetry={allTags.reload} />
        ) : (
          <TagPicker
            tags={tags}
            selected={draft.tagIds}
            onChange={(tagIds) => change({ tagIds })}
            onCreated={(tag) => setNewTags((t) => [...t, tag])}
          />
        )}
      </div>

      <div className="flex gap-2 md:hidden">
        <Button size="sm" variant={phoneView === 'write' ? 'default' : 'outline'} onClick={() => setPhoneView('write')}>
          Write
        </Button>
        <Button
          size="sm"
          variant={phoneView === 'preview' ? 'default' : 'outline'}
          onClick={() => setPhoneView('preview')}
        >
          Preview
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className={`space-y-1 ${phoneView === 'preview' ? 'hidden md:block' : ''}`}>
          <Label htmlFor="content">Text (Markdown)</Label>
          <Textarea
            id="content"
            className="h-[55vh] resize-none font-mono text-sm"
            maxLength={50000}
            placeholder={'# Heading\n\n- a list\n- **bold** text\n\nLink another note with [[Its title]]'}
            value={draft.content}
            onChange={(e) => change({ content: e.target.value })}
          />
        </div>
        <div className={`min-w-0 space-y-1 ${phoneView === 'write' ? 'hidden md:block' : ''}`}>
          <Label>Preview</Label>
          <div className="h-[55vh] overflow-auto rounded-md border p-4">
            {draft.content.trim() ? (
              <Markdown text={draft.content} titles={titles.data} />
            ) : (
              <p className="text-sm text-muted-foreground">The formatted text appears here.</p>
            )}
          </div>
        </div>
      </div>

      {note && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Linked from</h3>
          {note.backlinks.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No other note links here. Write [[{note.title}]] in a note to link it.
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {note.backlinks.map((b) => (
                <li key={b.id}>
                  <Link to={`/notes/${b.id}`} className="text-sm underline underline-offset-4">
                    {b.title}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function IndexStatus({ note, busy, onRetry }: { note: Note; busy: boolean; onRetry: () => void }) {
  if (note.indexed) return <Badge variant="secondary">Assistant is up to date</Badge>;
  return (
    <>
      <Badge variant="outline">Not indexed yet</Badge>
      <Button size="sm" variant="outline" disabled={busy} onClick={onRetry}>
        {busy ? 'Trying…' : 'Retry'}
      </Button>
    </>
  );
}
