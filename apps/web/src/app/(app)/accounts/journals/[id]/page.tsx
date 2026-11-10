'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { Card, ConfirmDialog, ErrorState, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { DeleteButton } from '@/components/delete-button';
import { api, formatDate, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

type Action = 'submit' | 'approve' | 'reject' | 'post' | 'reverse' | 'step-approve' | 'step-reject';

export default function JournalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { entity, setEntityId, user, can } = useWorkspace();
  const client = useQueryClient();
  const [dialog, setDialog] = useState<Action | null>(null);
  const [reversalDate, setReversalDate] = useState(new Date().toISOString().slice(0, 10));
  const query = useQuery({ queryKey: ['journal', id], queryFn: () => api(`/journals/${id}`) });
  const j = query.data;
  // The approval workflow, when the organisation has one: its steps, who approved each, and whether this person may act.
  const workflow = useQuery<any>({ queryKey: ['journal-workflow', id], queryFn: () => api(`/workflows/journals/${id}`), enabled: Boolean(j) });
  const running = workflow.data?.instances.find((i: any) => i.status === 'RUNNING');

  // A shared link can name a journal in another entity; the page must show that entity's context.
  const journalEntity = j?.entity_id;
  useEffect(() => {
    if (journalEntity && journalEntity !== entity.id) setEntityId(journalEntity);
  }, [journalEntity, entity.id, setEntityId]);

  const act = useMutation({
    mutationFn: ({ action, reason }: { action: Action; reason: string }) =>
      action === 'step-approve' ? api(`/workflows/instances/${running.id}/approve`, { method: 'POST', body: { note: reason || null } })
        : action === 'step-reject' ? api(`/workflows/instances/${running.id}/reject`, { method: 'POST', body: { reason } })
        : api(`/journals/${id}/${action}`, {
          method: 'POST',
          body: action === 'reject' ? { reason } : action === 'reverse' ? { reason, journalDate: reversalDate } : {},
        }),
    onSuccess: () => {
      // A posting moves every figure, so nothing cached for this entity can be trusted.
      client.invalidateQueries();
      setDialog(null);
    },
  });
  const open = (action: Action) => {
    act.reset();
    setDialog(action);
  };

  if (query.isPending) return <Skeleton rows={10} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;

  const isPreparer = j.created_by === user.id;
  const canEdit = ['DRAFT', 'REJECTED'].includes(j.status) && (isPreparer || can('journal.create'));
  const canDelete = ['DRAFT', 'REJECTED'].includes(j.status) && j.source === 'MANUAL' && (isPreparer || can('journal.create'));
  // Under a workflow, the journal's own approval is its last step; earlier steps are approved on the workflow.
  const canApprove = j.status === 'PENDING_APPROVAL' && can('journal.approve') && (!running || (running.is_last_step && workflow.data?.can_act));
  const canApproveStep = j.status === 'PENDING_APPROVAL' && Boolean(running) && !running.is_last_step && Boolean(workflow.data?.can_act);
  const currentStep = running?.steps.find((s: any) => s.step_no === running.current_step);
  const canPost = j.status === 'APPROVED' && can('journal.post');
  const canReverse = j.status === 'POSTED' && !j.reversal_of_id && can('journal.reverse');

  const actions = (
    <>
      {canEdit && <Link className="btn" href={`/accounts/journals/${id}/edit`}>Edit</Link>}
      {canDelete && <DeleteButton className="btn btn-danger" path={`/journals/${id}`} name="this draft journal" invalidate={['journals']} onDeleted={() => window.location.assign('/accounts/journals')} />}
      {j.status === 'DRAFT' && can('journal.submit') && <button className="btn btn-primary" onClick={() => open('submit')}>Submit for approval</button>}
      {canApproveStep && (
        <>
          <button className="btn btn-danger" onClick={() => open('step-reject')}>Reject</button>
          <button className="btn btn-primary" onClick={() => open('step-approve')}>Approve step {currentStep?.step_no}</button>
        </>
      )}
      {canApprove && (
        <>
          <button className="btn btn-danger" onClick={() => open('reject')}>Reject</button>
          <button className="btn btn-primary" onClick={() => open('approve')}>Approve</button>
        </>
      )}
      {canPost && <button className="btn btn-primary" onClick={() => open('post')}>Post to ledger</button>}
      {canReverse && <button className="btn btn-danger" onClick={() => open('reverse')}>Reverse</button>}
    </>
  );

  const facts: [string, React.ReactNode][] = [
    ['Entity', entity.name],
    ['Journal date', formatDate(j.journal_date, user.locale)],
    ['Reference', j.reference ?? '—'],
    ['Source', humanize(j.source)],
    ['Prepared by', j.prepared_by_name],
    ['Approved by', j.approved_by_name ?? '—'],
    ['Posted by', j.posted_by_name ?? '—'],
    ['Posted at', formatDate(j.posted_at, user.locale, user.timeZone)],
  ];

  return (
    <>
      <PageHeader
        title={j.number ?? 'Unnumbered journal'}
        description={j.narration}
        actions={actions}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <StatusBadge status={j.status} />
        {j.reversal_of_id && <Link className="text-[13px] text-accent hover:underline" href={`/accounts/journals/${j.reversal_of_id}`}>Reverses {j.reference}</Link>}
        {j.reversed_by_id && <Link className="text-[13px] text-accent hover:underline" href={`/accounts/journals/${j.reversed_by_id}`}>View reversal</Link>}
      </div>
      {j.status === 'REJECTED' && (
        <p role="status" className="mb-4 rounded-card border border-negative bg-negative-soft p-3 text-[13px] text-negative">Rejected: {j.rejection_reason}</p>
      )}

      <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
        <div className="space-y-4">
          <Card title="Details">
            <dl className="grid gap-x-6 gap-y-2 p-4 text-[13px] sm:grid-cols-2 md:grid-cols-4">
              {facts.map(([label, value]) => <div key={label}><dt className="text-ink-2">{label}</dt><dd className="font-medium">{value}</dd></div>)}
            </dl>
          </Card>
          <Card title="Lines">
            <div className="overflow-x-auto">
              <table className="fin-table">
                <thead><tr><th>#</th><th>Account</th><th>Description</th><th>Transaction</th><th className="num">Debit ({entity.functional_currency})</th><th className="num">Credit ({entity.functional_currency})</th></tr></thead>
                <tbody>
                  {j.lines.map((l: any) => (
                    <tr key={l.id}>
                      <td className="tabular text-ink-2">{l.line_no}</td>
                      <td>{l.account_code} {l.account_name}</td>
                      <td>
                        {l.description ?? '—'}
                        {l.dimensions.map((d: any) => <span key={d.id} className="block text-[12px] text-ink-2">{d.type_label}: {d.code} {d.name}</span>)}
                      </td>
                      <td className="tabular whitespace-nowrap text-ink-2">
                        {l.txn_currency === entity.functional_currency ? '—' : `${l.txn_currency} ${Number(l.txn_debit) ? l.txn_debit : l.txn_credit} at ${Number(l.exchange_rate)}`}
                      </td>
                      <td className="num"><Money value={l.base_debit} /></td>
                      <td className="num"><Money value={l.base_credit} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
        <div className="space-y-4 self-start">
        {Boolean(workflow.data?.instances.length) && (
          <Card title="Approval workflow">
            {workflow.data.instances.slice(0, 1).map((w: any) => (
              <ol key={w.id} className="p-4 text-[13px]">
                {w.steps.map((step: any) => {
                  const done = w.actions.find((a: any) => a.step_no === step.step_no);
                  const isCurrent = w.status === 'RUNNING' && step.step_no === w.current_step;
                  return (
                    <li key={step.step_no} className={`border-s-2 ps-3 pb-3 last:pb-0 ${done?.action === 'APPROVE' ? 'border-positive' : done ? 'border-negative' : isCurrent ? 'border-accent' : 'border-line'}`}>
                      <p className="font-medium">{step.step_no}. {step.name}</p>
                      <p className="text-[12px] text-ink-2">
                        {done ? `${done.action === 'APPROVE' ? 'Approved' : 'Rejected'} by ${done.actor_name} · ${formatDate(done.acted_at, user.locale, user.timeZone)}`
                          : isCurrent ? `Waiting for a ${step.approver_name}${step.sla_hours ? `, within ${step.sla_hours} hours` : ''}` : `Then a ${step.approver_name}`}
                      </p>
                      {done?.note && <p className="text-[12px] text-ink-2">“{done.note}”</p>}
                      {isCurrent && w.overdue && <p className="text-[12px] font-medium text-negative">Overdue</p>}
                    </li>
                  );
                })}
              </ol>
            ))}
            {running && !workflow.data.can_act && workflow.data.blocked_reason && j.status === 'PENDING_APPROVAL' && (
              <p className="border-t border-line px-4 py-2 text-[12px] text-ink-2">{workflow.data.blocked_reason}</p>
            )}
          </Card>
        )}
        <Card title="Audit history">
          <ol className="p-4 text-[13px]">
            {j.history.map((h: any, index: number) => (
              <li key={index} className="border-s-2 border-line ps-3 pb-3 last:pb-0">
                <p className="font-medium">{humanize(h.action.replace('journal.', ''))}</p>
                <p className="text-[12px] text-ink-2">{h.actor_name} · {formatDate(h.created_at, user.locale, user.timeZone)}</p>
              </li>
            ))}
          </ol>
        </Card>
        </div>
      </div>

      {dialog === 'submit' && (
        <ConfirmDialog title="Submit for approval" confirmLabel="Submit" pending={act.isPending} error={act.error}
          onCancel={() => setDialog(null)} onConfirm={(reason) => act.mutate({ action: 'submit', reason })}>
          The lines lock and the journal goes to an approver. It stays out of the ledger until posted.
        </ConfirmDialog>
      )}
      {dialog === 'approve' && (
        <ConfirmDialog title="Approve journal" confirmLabel="Approve" pending={act.isPending} error={act.error}
          onCancel={() => setDialog(null)} onConfirm={(reason) => act.mutate({ action: 'approve', reason })}>
          You confirm this journal for {entity.name} is correct. Your name is recorded as approver.
        </ConfirmDialog>
      )}
      {dialog === 'step-approve' && currentStep && (
        <ConfirmDialog title={`Approve step ${currentStep.step_no}: ${currentStep.name}`} confirmLabel="Approve step" reasonLabel="Note (optional)" reasonOptional pending={act.isPending} error={act.error}
          onCancel={() => setDialog(null)} onConfirm={(reason) => act.mutate({ action: 'step-approve', reason })}>
          Your approval is recorded against this step and the journal moves to the next approver. You cannot approve another step of it.
        </ConfirmDialog>
      )}
      {dialog === 'step-reject' && (
        <ConfirmDialog title="Reject journal" confirmLabel="Reject" danger reasonLabel="Reason for rejection" pending={act.isPending} error={act.error}
          onCancel={() => setDialog(null)} onConfirm={(reason) => act.mutate({ action: 'step-reject', reason })}>
          Rejecting at this step returns the journal to its preparer and ends the workflow.
        </ConfirmDialog>
      )}
      {dialog === 'reject' && (
        <ConfirmDialog title="Reject journal" confirmLabel="Reject" danger reasonLabel="Reason for rejection" pending={act.isPending} error={act.error}
          onCancel={() => setDialog(null)} onConfirm={(reason) => act.mutate({ action: 'reject', reason })}>
          The preparer sees your reason and can correct and resubmit.
        </ConfirmDialog>
      )}
      {dialog === 'post' && (
        <ConfirmDialog title="Post to ledger" confirmLabel="Post journal" pending={act.isPending} error={act.error}
          onCancel={() => setDialog(null)} onConfirm={(reason) => act.mutate({ action: 'post', reason })}>
          This updates the ledger and statements of {entity.name}, dated {formatDate(j.journal_date, user.locale)}.
          A posted journal cannot be edited or deleted, only reversed.
        </ConfirmDialog>
      )}
      {dialog === 'reverse' && (
        <ConfirmDialog
          title="Reverse journal" confirmLabel="Post reversal" danger reasonLabel="Reason for reversal" pending={act.isPending} error={act.error}
          onCancel={() => setDialog(null)} onConfirm={(reason) => act.mutate({ action: 'reverse', reason })}
          extra={<label className="mt-3 block text-[13px] font-medium">Reversal date
            <input type="date" className="field mt-1 w-full" value={reversalDate} onChange={(e) => setReversalDate(e.target.value)} /></label>}
        >
          This immediately posts an equal and opposite journal. {j.number} stays in the ledger, marked as reversed.
        </ConfirmDialog>
      )}
    </>
  );
}
