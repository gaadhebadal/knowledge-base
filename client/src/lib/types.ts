export interface Tag {
  id: string;
  name: string;
}

export interface TagWithCount extends Tag {
  noteCount: number;
}

export interface NoteTitle {
  id: string;
  title: string;
}

export interface NoteListItem extends NoteTitle {
  excerpt: string;
  priority: number;
  indexed: boolean;
  updatedAt: string;
  tags: Tag[];
}

export interface NoteList {
  total: number;
  notes: NoteListItem[];
}

export interface Note extends NoteTitle {
  content: string;
  priority: number;
  version: number;
  indexed: boolean;
  createdAt: string;
  updatedAt: string;
  tags: Tag[];
  backlinks: NoteTitle[];
}

export interface Source {
  number: number;
  noteId: string;
  title: string;
}

export const PRIORITIES = [
  { value: 3, label: 'High' },
  { value: 2, label: 'Medium' },
  { value: 1, label: 'Low' },
] as const;

export function priorityLabel(value: number): string {
  return PRIORITIES.find((p) => p.value === value)?.label ?? 'Medium';
}
