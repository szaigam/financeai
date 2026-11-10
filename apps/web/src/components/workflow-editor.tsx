'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, ConfirmDialog, EmptyState, ErrorState, FormError, Money, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

type Step = { name: string; roleCode: string; minAmount: string; slaHours: string };
const blank = (): Step => ({ name: '', roleCode: '', minAmount: '0', slaHours: '' });

/** The organisation's multi-step approval workflows, one per subject type, each a chain of role-based steps. */
export function WorkflowEditor() {
  const { can, entity } = useWorkspace();
  const client = useQueryClient();
  const manage = can('workflows.manage');
  const q = useQuery<any>({ queryKey: ['workflows'], queryFn: () => api('/workflows') });
  const [editing, setEditing] = useState<{ type: string; name: string; steps: Step[] } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ['workflows'] });
  const save = useMutation({
    mutationFn: () => api(`/workflows/${editing!.type}`, {
      method: 'PUT',
      body: { name: editing!.name, steps: editing!.steps.map((s) => ({ name: s.name, roleCode: s.roleCode, minAmount: s.minAmount || '0', slaHours: s.slaHours ? Number(s.slaHours) : null })) },
    }),
    onSuccess: () => { setEditing(null); refresh(); },
  });
  const remove = useMutation({ mutationFn: (type: string) => api(`/workflows/${type}`, { method: 'DELETE' }), onSuccess: () => { setRemoving(null); refresh(); } });

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton rows={3} />;
  const setStep = (i: number, patch: Partial<Step>) => setEditing((e) => e && { ...e, steps: e.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  return (
    <Card title="Approval workflows">
      <p className="px-4 pt-3 text-[13px] text-ink-2">
        A chain of steps, each approved by a different person in the named role, never the preparer. A step from an amount applies only to journals at or above it.
        The last step is the journal&apos;s own approval, so its role must be able to approve journals. A journal already submitted keeps the steps it started with.
      </p>
      {q.data.subject_types.map((t: any) => {
        const def = q.data.definitions.find((d: any) => d.subject_type === t.code);
        if (editing?.type === t.code) {
          const form = editing!;
          return (
            <form key={t.code} className="grid gap-3 p-4 text-[13px]" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
              <label className="font-medium">Workflow name
                <input className="field mt-1 block w-full" required value={form.name} onChange={(e) => setEditing({ ...form, name: e.target.value })} />
              </label>
              <div className="overflow-x-auto">
                <table className="fin-table">
                  <thead><tr><th>#</th><th>Step</th><th>Approved by</th><th className="num">From amount ({entity.functional_currency})</th><th className="num">Respond within (hours)</th><th><span className="sr-only">Remove</span></th></tr></thead>
                  <tbody>
                    {form.steps.map((s, i) => (
                      <tr key={i}>
                        <td className="tabular">{i + 1}</td>
                        <td><input className="field w-full" required aria-label="Step name" value={s.name} onChange={(e) => setStep(i, { name: e.target.value })} /></td>
                        <td>
                          <select className="field" required aria-label="Role" value={s.roleCode} onChange={(e) => setStep(i, { roleCode: e.target.value })}>
                            <option value="">Choose…</option>{q.data.roles.map((r: any) => <option key={r.code} value={r.code}>{r.name}</option>)}
                          </select>
                        </td>
                        <td><input className="field w-28 text-end" inputMode="decimal" aria-label="From amount" value={s.minAmount} onChange={(e) => setStep(i, { minAmount: e.target.value })} /></td>
                        <td><input className="field w-20 text-end" inputMode="numeric" aria-label="Respond within hours" value={s.slaHours} onChange={(e) => setStep(i, { slaHours: e.target.value })} /></td>
                        <td>{form.steps.length > 1 && <button type="button" className="text-negative hover:underline" onClick={() => setEditing({ ...form, steps: form.steps.filter((_, j) => j !== i) })}>Remove</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex gap-2">
                {form.steps.length < 10 && <button type="button" className="btn" onClick={() => setEditing({ ...form, steps: [...form.steps, blank()] })}>Add step</button>}
                <button className="btn btn-primary" disabled={save.isPending}>Save workflow</button>
                <button type="button" className="btn" onClick={() => setEditing(null)}>Cancel</button>
              </div>
              <FormError error={save.error} />
            </form>
          );
        }
        return (
          <div key={t.code} className="border-t border-line p-4 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p><span className="font-medium">{t.label}</span>{def ? `: ${def.name}` : ''}</p>
              {manage && (
                <div className="flex gap-2">
                  <button className="btn" onClick={() => setEditing({
                    type: t.code, name: def?.name ?? `${t.label} approval`,
                    steps: def ? def.steps.map((s: any) => ({ name: s.name, roleCode: s.role_code, minAmount: String(Number(s.min_amount)), slaHours: s.sla_hours ? String(s.sla_hours) : '' })) : [blank()],
                  })}>{def ? 'Edit' : 'Set up'}</button>
                  {def && <button className="btn btn-danger" onClick={() => setRemoving(t.code)}>Turn off</button>}
                </div>
              )}
            </div>
            {def ? (
              <ol className="mt-2 space-y-1">
                {def.steps.map((s: any) => (
                  <li key={s.step_no}>
                    {s.step_no}. {s.name}: a {s.role_name}
                    {Number(s.min_amount) > 0 && <> from <Money value={s.min_amount} /></>}
                    {s.sla_hours && <span className="text-ink-2">, within {s.sla_hours} hours</span>}
                  </li>
                ))}
              </ol>
            ) : <EmptyState title="No workflow">{t.description}</EmptyState>}
          </div>
        );
      })}
      {removing && (
        <ConfirmDialog title="Turn off workflow" confirmLabel="Turn off" danger pending={remove.isPending} error={remove.error}
          onCancel={() => setRemoving(null)} onConfirm={() => remove.mutate(removing)}>
          New submissions go back to single approval. Journals already in a workflow finish the steps they started with.
        </ConfirmDialog>
      )}
    </Card>
  );
}
