'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Lock, Plus, Send, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import {
  Card, ConfirmDialog, EmptyState, ErrorState, Field, FormError, PageHeader, Skeleton, StatusBadge,
} from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

interface PlanVersion {
  id: string;
  kind: 'BUDGET';
  name: string;
  notes: string | null;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'LOCKED' | 'REJECTED';
  plan_year: number;
  start_month: string;
  months: number;
  is_rolling: boolean;
  created_by_name: string;
  created_at: string;
}

const MONTHS_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function CreateBudgetDrawer({ onClose }: { onClose: () => void }) {
  const { entity } = useWorkspace();
  const client = useQueryClient();
  const [form, setForm] = useState({
    name: '',
    notes: '',
    fiscalYear: String(new Date().getFullYear()),
    startMonth: `${new Date().getFullYear()}-01-01`,
    months: '12',
    isRolling: false,
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string; type?: string; checked?: boolean } }) =>
    setForm({ ...form, [key]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value });

  const save = useMutation({
    mutationFn: () =>
      api('/planning/versions', {
        method: 'POST',
        body: {
          entityId: entity.id,
          kind: 'BUDGET',
          name: form.name,
          notes: form.notes || null,
          fiscalYear: Number(form.fiscalYear),
          startMonth: form.startMonth,
          months: Number(form.months),
          isRolling: form.isRolling,
        },
      }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['planning-versions', entity.id, 'BUDGET'] });
      onClose();
    },
  });

  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/30" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-4 text-[16px] font-semibold">New budget</h2>
        <form onSubmit={submit} className="space-y-3">
          <Field label="Name">
            <input required className="field w-full" value={form.name} onChange={set('name')} placeholder="FY2025 Annual Budget" />
          </Field>
          <Field label="Notes" hint="Optional description or version purpose.">
            <textarea className="field w-full h-16 py-2" value={form.notes} onChange={set('notes')} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Fiscal year">
              <input required type="number" min="2000" max="2100" className="field w-full tabular" value={form.fiscalYear} onChange={set('fiscalYear')} />
            </Field>
            <Field label="Start month">
              <input required type="date" className="field w-full" value={form.startMonth} onChange={set('startMonth')} />
            </Field>
          </div>
          <Field label="Duration (months)">
            <select className="field w-full" value={form.months} onChange={set('months')}>
              {[3, 6, 9, 12, 18, 24].map((m) => <option key={m} value={m}>{m} months</option>)}
            </select>
          </Field>
          <label className="flex items-center gap-2 text-[13px] font-medium">
            <input type="checkbox" checked={form.isRolling} onChange={set('isRolling')} className="rounded" />
            Rolling budget (auto-advance each month)
          </label>
          <FormError error={save.error} />
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Creating…' : 'Create budget'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function CopyModal({ version, onClose }: { version: PlanVersion; onClose: () => void }) {
  const { entity } = useWorkspace();
  const client = useQueryClient();
  const [name, setName] = useState(`${version.name} (copy)`);
  const copy = useMutation({
    mutationFn: () => api(`/planning/versions/${version.id}/copy`, { method: 'POST', body: { name } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['planning-versions', entity.id, 'BUDGET'] });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      title="Copy budget"
      confirmLabel="Copy"
      onConfirm={() => copy.mutate()}
      onCancel={onClose}
      pending={copy.isPending}
      error={copy.error}
      extra={
        <Field label="New name">
          <input className="field mt-1 w-full" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      }
    >
      Creates a full copy of <strong>{version.name}</strong> as a new draft.
    </ConfirmDialog>
  );
}

function RejectModal({ version, onClose }: { version: PlanVersion; onClose: () => void }) {
  const { entity } = useWorkspace();
  const client = useQueryClient();
  const reject = useMutation({
    mutationFn: (reason: string) =>
      api(`/planning/versions/${version.id}/reject`, { method: 'POST', body: { reason } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['planning-versions', entity.id, 'BUDGET'] });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      title="Reject budget"
      confirmLabel="Reject"
      reasonLabel="Reason for rejection"
      danger
      onConfirm={(reason) => reject.mutate(reason)}
      onCancel={onClose}
      pending={reject.isPending}
      error={reject.error}
    >
      Reject <strong>{version.name}</strong>. The submitter will be notified.
    </ConfirmDialog>
  );
}

function DeleteModal({ version, onClose }: { version: PlanVersion; onClose: () => void }) {
  const { entity } = useWorkspace();
  const client = useQueryClient();
  const del = useMutation({
    mutationFn: () => api(`/planning/versions/${version.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['planning-versions', entity.id, 'BUDGET'] });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      title="Delete budget"
      confirmLabel="Delete"
      danger
      onConfirm={() => del.mutate()}
      onCancel={onClose}
      pending={del.isPending}
      error={del.error}
    >
      Permanently delete <strong>{version.name}</strong>. This cannot be undone.
    </ConfirmDialog>
  );
}

type ModalState =
  | { type: 'create' }
  | { type: 'copy'; version: PlanVersion }
  | { type: 'reject'; version: PlanVersion }
  | { type: 'delete'; version: PlanVersion }
  | null;

function BudgetActions({ version }: { version: PlanVersion }) {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const [modal, setModal] = useState<ModalState>(null);

  const submit = useMutation({
    mutationFn: () => api(`/planning/versions/${version.id}/submit`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['planning-versions', entity.id, 'BUDGET'] }),
  });
  const approve = useMutation({
    mutationFn: () => api(`/planning/versions/${version.id}/approve`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['planning-versions', entity.id, 'BUDGET'] }),
  });
  const lock = useMutation({
    mutationFn: () => api(`/planning/versions/${version.id}/lock`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['planning-versions', entity.id, 'BUDGET'] }),
  });

  const isDraft = version.status === 'DRAFT';
  const isSubmitted = version.status === 'SUBMITTED';
  const isApproved = version.status === 'APPROVED';

  return (
    <>
      <div className="flex items-center gap-1.5">
        <Link href={`/planning/budgets/${version.id}`} className="btn text-[12px]">View</Link>
        <button
          className="btn text-[12px]"
          onClick={() => setModal({ type: 'copy', version })}
          title="Copy version"
        >
          <Copy size={13} aria-hidden />
        </button>
        {isDraft && can('planning.edit') && (
          <>
            <button
              className="btn text-[12px]"
              disabled={submit.isPending}
              onClick={() => submit.mutate()}
              title="Submit for approval"
            >
              <Send size={13} aria-hidden />
            </button>
            <button
              className="btn btn-danger text-[12px]"
              onClick={() => setModal({ type: 'delete', version })}
              title="Delete"
            >
              <Trash2 size={13} aria-hidden />
            </button>
          </>
        )}
        {isSubmitted && can('planning.approve') && (
          <>
            <button
              className="btn text-[12px]"
              disabled={approve.isPending}
              onClick={() => approve.mutate()}
              title="Approve"
            >
              <ThumbsUp size={13} aria-hidden />
            </button>
            <button
              className="btn btn-danger text-[12px]"
              onClick={() => setModal({ type: 'reject', version })}
              title="Reject"
            >
              <ThumbsDown size={13} aria-hidden />
            </button>
          </>
        )}
        {isApproved && can('planning.approve') && (
          <button
            className="btn text-[12px]"
            disabled={lock.isPending}
            onClick={() => lock.mutate()}
            title="Lock version"
          >
            <Lock size={13} aria-hidden />
          </button>
        )}
      </div>

      {modal?.type === 'copy' && <CopyModal version={modal.version} onClose={() => setModal(null)} />}
      {modal?.type === 'reject' && <RejectModal version={modal.version} onClose={() => setModal(null)} />}
      {modal?.type === 'delete' && <DeleteModal version={modal.version} onClose={() => setModal(null)} />}
    </>
  );
}

export default function BudgetsPage() {
  const { entity, user, can } = useWorkspace();
  const [creating, setCreating] = useState(false);

  const query = useQuery<PlanVersion[]>({
    queryKey: ['planning-versions', entity.id, 'BUDGET'],
    queryFn: ({ signal }) => api(`/planning/versions?entityId=${entity.id}&kind=BUDGET`, { signal }),
  });

  const periodLabel = (v: PlanVersion) => {
    const start = new Date(`${v.start_month}T00:00:00Z`);
    const end = new Date(start);
    end.setMonth(end.getMonth() + v.months - 1);
    const s = `${MONTHS_LABELS[start.getUTCMonth()]} ${start.getUTCFullYear()}`;
    const e = `${MONTHS_LABELS[end.getUTCMonth()]} ${end.getUTCFullYear()}`;
    return `${s} – ${e}`;
  };

  return (
    <>
      <PageHeader
        title="Budgets"
        description="Annual and multi-period budget versions for approval and lock-down."
        actions={
          can('planning.edit') ? (
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              <Plus size={15} aria-hidden /> New budget
            </button>
          ) : undefined
        }
      />

      <Card>
        {query.isPending && <Skeleton rows={8} />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.length === 0 && (
          <EmptyState title="No budgets yet">
            Create your first budget version to start planning.
          </EmptyState>
        )}
        {query.data && query.data.length > 0 && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Fiscal year</th>
                  <th>Period</th>
                  <th>Status</th>
                  <th>Created by</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {query.data.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <Link href={`/planning/budgets/${v.id}`} className="font-medium text-accent hover:underline">
                        {v.name}
                      </Link>
                      {v.is_rolling && (
                        <span className="ml-2 text-[11px] text-ink-2">rolling</span>
                      )}
                    </td>
                    <td className="tabular">{v.plan_year}</td>
                    <td className="whitespace-nowrap text-[13px]">{periodLabel(v)}</td>
                    <td><StatusBadge status={v.status} /></td>
                    <td>{v.created_by_name}</td>
                    <td className="whitespace-nowrap">{formatDate(v.created_at, user.locale)}</td>
                    <td><BudgetActions version={v} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {creating && <CreateBudgetDrawer onClose={() => setCreating(false)} />}
    </>
  );
}
