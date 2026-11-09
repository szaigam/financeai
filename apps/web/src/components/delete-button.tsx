'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * Deletes after a confirmation. The API refuses anything in use or posted and says why, and that reason is shown here,
 * so the screen never needs to know the rules.
 */
export function DeleteButton({ path, name, invalidate, onDeleted, className = 'text-negative hover:underline' }: {
  path: string; name: string; invalidate: string[]; onDeleted?: () => void; className?: string;
}) {
  const client = useQueryClient();
  const remove = useMutation({
    mutationFn: () => api(path, { method: 'DELETE' }),
    onSuccess: () => { for (const key of invalidate) client.invalidateQueries({ queryKey: [key] }); onDeleted?.(); },
    onError: (error) => window.alert((error as Error).message),
  });
  return (
    <button type="button" className={className} disabled={remove.isPending} onClick={() => { if (window.confirm(`Delete ${name}? This cannot be undone.`)) remove.mutate(); }}>
      {remove.isPending ? 'Deleting…' : 'Delete'}
    </button>
  );
}
