import { Button, Input } from '@databricks/appkit-ui/react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ConfirmDelete } from '@/components/ConfirmDelete';
import { ErrorMessage, LoadingRows } from '@/components/Messages';
import { api, errorText, useLoad } from '@/lib/api';
import type { TagWithCount } from '@/lib/types';

export function TagsPage() {
  const { data, error: loadError, reload } = useLoad<TagWithCount[]>('/api/tags');
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = async (work: () => Promise<unknown>, after: () => void) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
      after();
      reload();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const create = (e: FormEvent) => {
    e.preventDefault();
    void run(
      () => api('/api/tags', 'POST', { name }),
      () => setName('')
    );
  };
  const rename = (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    void run(
      () => api(`/api/tags/${editing.id}`, 'PUT', { name: editing.name }),
      () => setEditing(undefined)
    );
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <h2 className="text-2xl font-semibold">Tags</h2>
      <form onSubmit={create} className="flex gap-2">
        <Input
          aria-label="New tag name"
          placeholder="New tag name"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" disabled={busy || !name.trim()}>
          Create
        </Button>
      </form>
      {error && <ErrorMessage text={error} />}
      {loadError && <ErrorMessage text={loadError} onRetry={reload} />}
      {!data && !loadError && <LoadingRows />}
      {data?.length === 0 && (
        <p className="rounded-lg border border-dashed p-10 text-center text-muted-foreground">
          No tags yet. Create one here or while you write a note.
        </p>
      )}
      <ul className="divide-y rounded-lg border empty:hidden">
        {data?.map((tag) => (
          <li key={tag.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
            {editing?.id === tag.id ? (
              <form onSubmit={rename} className="flex flex-1 gap-2">
                <Input
                  autoFocus
                  aria-label="Tag name"
                  maxLength={40}
                  value={editing.name}
                  onChange={(e) => setEditing({ id: tag.id, name: e.target.value })}
                />
                <Button type="submit" size="sm" disabled={busy || !editing.name.trim()}>
                  Save
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setEditing(undefined)}>
                  Cancel
                </Button>
              </form>
            ) : (
              <>
                <Link to={`/?tag=${tag.id}`} className="break-words hover:underline">
                  {tag.name}{' '}
                  <span className="text-sm text-muted-foreground">
                    ({tag.noteCount} {tag.noteCount === 1 ? 'note' : 'notes'})
                  </span>
                </Link>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    aria-label={`Rename ${tag.name}`}
                    onClick={() => setEditing({ id: tag.id, name: tag.name })}
                  >
                    Rename
                  </Button>
                  <ConfirmDelete
                    what={`the tag “${tag.name}”`}
                    explanation="The tag is taken off its notes. The notes stay."
                    disabled={busy}
                    onConfirm={() =>
                      void run(
                        () => api(`/api/tags/${tag.id}`, 'DELETE'),
                        () => undefined
                      )
                    }
                  />
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
