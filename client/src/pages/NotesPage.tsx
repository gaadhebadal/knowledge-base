import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@databricks/appkit-ui/react';
import { Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { ErrorMessage, LoadingRows } from '@/components/Messages';
import { PriorityBadge } from '@/components/PriorityBadge';
import { useLoad } from '@/lib/api';
import { PRIORITIES, type NoteList, type TagWithCount } from '@/lib/types';

const ALL = 'all';

export function NotesPage() {
  const [filters, setFilters] = useSearchParams();
  const query = filters.toString();
  const { data, error, loading, reload } = useLoad<NoteList>(`/api/notes${query ? `?${query}` : ''}`, 200);
  const tags = useLoad<TagWithCount[]>('/api/tags');

  const setFilter = (name: string, value: string) => {
    const next = new URLSearchParams(filters);
    if (value && value !== ALL) next.set(name, value);
    else next.delete(name);
    setFilters(next, { replace: true });
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-2xl font-semibold">Notes</h2>
        <Button asChild>
          <Link to="/notes/new">
            <Plus className="h-4 w-4" /> New note
          </Link>
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        <Input
          type="search"
          aria-label="Search notes"
          placeholder="Search in titles and text"
          className="min-w-48 flex-1"
          maxLength={200}
          value={filters.get('search') ?? ''}
          onChange={(e) => setFilter('search', e.target.value)}
        />
        <Select value={filters.get('tag') ?? ALL} onValueChange={(v) => setFilter('tag', v)}>
          <SelectTrigger className="w-40" aria-label="Filter by tag">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All tags</SelectItem>
            {tags.data?.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filters.get('priority') ?? ALL} onValueChange={(v) => setFilter('priority', v)}>
          <SelectTrigger className="w-40" aria-label="Filter by priority">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All priorities</SelectItem>
            {PRIORITIES.map((p) => (
              <SelectItem key={p.value} value={String(p.value)}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {error && <ErrorMessage text={error} onRetry={reload} />}
      {!data && loading && !error && <LoadingRows />}
      {data && data.notes.length === 0 && !loading && (
        <div className="space-y-3 rounded-lg border border-dashed p-10 text-center text-muted-foreground">
          <p>{query ? 'No note matches these filters.' : 'No notes yet. Write your first one.'}</p>
          {query && (
            <Button variant="outline" size="sm" onClick={() => setFilters({}, { replace: true })}>
              Clear filters
            </Button>
          )}
        </div>
      )}
      {data && data.notes.length > 0 && (
        <>
          <ul className="space-y-3">
            {data.notes.map((note) => (
              <li key={note.id}>
                <Link to={`/notes/${note.id}`} className="block">
                  <Card className="py-4 transition-colors hover:bg-muted/50">
                    <CardContent className="space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <span className="font-medium break-words">{note.title}</span>
                        <PriorityBadge value={note.priority} />
                      </div>
                      {note.excerpt && (
                        <p className="line-clamp-2 text-sm break-words text-muted-foreground">{note.excerpt}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {note.tags.map((t) => (
                          <Badge key={t.id} variant="outline">
                            {t.name}
                          </Badge>
                        ))}
                        <span>Changed {new Date(note.updatedAt).toLocaleString()}</span>
                        {!note.indexed && <span>· Not indexed yet</span>}
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            {data.total > data.notes.length
              ? `Showing the latest ${data.notes.length} of ${data.total} notes. Search to find older ones.`
              : `${data.total} ${data.total === 1 ? 'note' : 'notes'}`}
          </p>
        </>
      )}
    </div>
  );
}
