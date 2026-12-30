import { Badge } from '@databricks/appkit-ui/react';
import { priorityLabel } from '@/lib/types';

export function PriorityBadge({ value }: { value: number }) {
  return <Badge variant={value === 3 ? 'destructive' : 'secondary'}>{priorityLabel(value)}</Badge>;
}
