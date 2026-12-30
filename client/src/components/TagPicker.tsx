import { Badge, Button, Input } from '@databricks/appkit-ui/react';
import { Check, Plus } from 'lucide-react';
import { useState } from 'react';
import { api, errorText } from '@/lib/api';
import type { Tag } from '@/lib/types';

interface Props {
  tags: Tag[];
  selected: string[];
  onChange: (tagIds: string[]) => void;
  onCreated: (tag: Tag) => void;
}

/** Click a tag to put it on the note or take it off. A new name creates the tag. */
export function TagPicker({ tags, selected, onChange, onCreated }: Props) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const add = async () => {
    const wanted = name.trim();
    if (!wanted) return;
    setBusy(true);
    setError(undefined);
    try {
      let tag = tags.find((t) => t.name.toLowerCase() === wanted.toLowerCase());
      if (!tag) {
        tag = await api<Tag>('/api/tags', 'POST', { name: wanted });
        onCreated(tag);
      }
      if (!selected.includes(tag.id)) onChange([...selected, tag.id]);
      setName('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {tags.map((tag) => {
          const on = selected.includes(tag.id);
          return (
            <button
              key={tag.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? selected.filter((id) => id !== tag.id) : [...selected, tag.id])}
            >
              <Badge variant={on ? 'default' : 'outline'}>
                {on && <Check className="h-3 w-3" />} {tag.name}
              </Badge>
            </button>
          );
        })}
        <div className="flex gap-1">
          <Input
            aria-label="New tag"
            placeholder="New tag"
            className="h-8 w-32"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void add();
              }
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label="Add tag"
            disabled={busy || !name.trim()}
            onClick={() => void add()}
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
