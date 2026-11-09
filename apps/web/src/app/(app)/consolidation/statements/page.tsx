'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, Fragment, useState } from 'react';
import { Figure, GroupSelect, NoGroup, ReportError, useGroups, useReport, type Group } from '@/components/consolidation/shared';
import {
  Card, CheckBadge, ConfirmDialog, Drawer, EmptyState, Field, FormError, PageHeader, Skeleton, StatusBadge,
} from '@/components/ui';
import { api, formatDate, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

type Tab = 'tb' | 'income' | 'position' | 'equity' | 'translation' | 'adjustments';
const TABS: [Tab, string][] = [
  ['tb', 'Trial balance'], ['income', 'Income statement'], ['position', 'Balance sheet'], ['equity', 'Changes in equity'],
  ['translation', 'Translation'], ['adjustments', 'Adjustments'],
];
const CHECKS: Record<string, [string, string]> = {
  trial_balance: ['Trial balance balances', 'Trial balance does not balance'],
  balance_sheet: ['Balance sheet balances', 'Balance sheet does not balance'],
  equity: ['Equity agrees to net assets', 'Equity differs from net assets'],
  translation: ['Translation reserve proved', 'Translation reserve unproved'],
  investment: ['Investments fully eliminated', 'Investment differs from cost'],
  intercompany: ['Intercompany agrees', 'Intercompany differences'],
};

function Drill({ row, data, onClose }: { row: any; data: any; onClose: () => void }) {
  const minor = data.minor_units;
  const name = (id: string | null) => data.entities.find((e: any) => e.entity_id === id)?.name ?? '';
  const entries = data.entries.filter((e: any) => e.key === row.key);
  return (
    <Drawer title={`${row.code} ${row.name}`} onClose={onClose}>
      <table className="fin-table">
        <thead><tr><th>Layer</th><th className="num">{data.presentation_currency}</th></tr></thead>
        <tbody>
          {Object.entries(row.entities).map(([id, value]) => <tr key={id}><td>{name(id)}</td><td className="num"><Figure value={value as string} minorUnits={minor} /></td></tr>)}
          <tr className="subtotal"><td>Aggregate of entities</td><td className="num"><Figure value={row.aggregate} minorUnits={minor} /></td></tr>
          {entries.map((e: any, i: number) => (
            <tr key={i}>
              <td>{e.layer === 'ADJUSTMENT' ? `${e.kind}: ${e.narration}` : humanize(e.kind)}{e.entity_id ? ` (${name(e.entity_id)})` : ''}</td>
              <td className="num"><Figure value={e.amount} minorUnits={minor} /></td>
            </tr>
          ))}
          <tr className="subtotal grand"><td>Consolidated</td><td className="num"><Figure value={row.consolidated} minorUnits={minor} /></td></tr>
        </tbody>
      </table>
      <p className="mt-3 text-[12px] text-ink-2">Debits are positive. Eliminations and adjustments exist only in this layer; no entity ledger is changed by consolidation.</p>
    </Drawer>
  );
}

function TrialBalance({ data, onDrill }: { data: any; onDrill: (row: any) => void }) {
  const minor = data.minor_units;
  return (
    <div className="overflow-auto">
      <table className="fin-table">
        <thead>
          <tr>
            <th>Code</th><th>Account</th>
            {data.entities.map((e: any) => <th key={e.entity_id} className="num">{e.name}</th>)}
            <th className="num">Eliminations</th><th className="num">Adjustments</th><th className="num">Debit</th><th className="num">Credit</th>
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r: any) => (
            <tr key={r.key} className="cursor-pointer" onClick={() => onDrill(r)}>
              <td className="tabular">{r.code}</td><td className="text-accent hover:underline">{r.name}</td>
              {data.entities.map((e: any) => <td key={e.entity_id} className="num"><Figure value={r.entities[e.entity_id] ?? '0'} minorUnits={minor} /></td>)}
              <td className="num"><Figure value={r.eliminations} minorUnits={minor} /></td><td className="num"><Figure value={r.adjustments} minorUnits={minor} /></td>
              <td className="num"><Figure value={r.debit} minorUnits={minor} /></td><td className="num"><Figure value={r.credit} minorUnits={minor} /></td>
            </tr>
          ))}
          <tr className="subtotal grand">
            <td colSpan={4 + data.entities.length}>Total</td>
            <td className="num"><Figure value={data.totals.debit} minorUnits={minor} /></td><td className="num"><Figure value={data.totals.credit} minorUnits={minor} /></td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Statement({ statement, data, onDrill, comparative }: { statement: any; data: any; onDrill: (row: any) => void; comparative?: string }) {
  const minor = data.minor_units;
  const open = (accountId: string | null) => {
    const row = data.rows.find((r: any) => r.account_id === accountId);
    if (row) onDrill(row);
  };
  return (
    <table className="fin-table">
      <thead><tr><th>Line</th><th className="num">{data.presentation_currency}</th>{comparative && <th className="num">{comparative}</th>}</tr></thead>
      <tbody>
        {statement.rows.map((r: any) => (r.kind === 'section' ? (
          <Fragment key={r.key}>
            <tr><td colSpan={comparative ? 3 : 2} className="font-medium">{r.label}</td></tr>
            {r.lines.filter((l: any) => l.account_id !== 'retained').map((l: any) => (
              <tr key={l.account_id ?? l.name} className={l.account_id ? 'cursor-pointer' : ''} onClick={() => open(l.account_id)}>
                <td className="ps-6">{l.code} {l.name}</td>
                <td className="num"><Figure value={l.current} minorUnits={minor} /></td>
                {comparative && <td className="num"><Figure value={l.comparative} minorUnits={minor} /></td>}
              </tr>
            ))}
          </Fragment>
        ) : (
          <tr key={r.key} className={r.emphasis ? 'subtotal grand' : 'subtotal'}>
            <td>{r.label}</td><td className="num"><Figure value={r.current} minorUnits={minor} /></td>
            {comparative && <td className="num"><Figure value={r.comparative} minorUnits={minor} /></td>}
          </tr>
        )))}
      </tbody>
    </table>
  );
}

function Income({ data, onDrill }: { data: any; onDrill: (row: any) => void }) {
  const minor = data.minor_units;
  const a = data.attribution;
  const line = (label: string, value: string, strong = false) => (
    <tr className={strong ? 'subtotal grand' : ''}><td>{label}</td><td className="num"><Figure value={value} minorUnits={minor} /></td></tr>
  );
  return (
    <>
      <Statement statement={data.income_statement} data={data} onDrill={onDrill} />
      <table className="fin-table border-t border-line">
        <tbody>
          {line(data.labels.owners, a.owners)}
          {line(data.labels.nci, a.nci)}
          {line(data.labels.translation, a.translation)}
          {line(data.labels.comprehensive, a.comprehensive, true)}
        </tbody>
      </table>
    </>
  );
}

function Equity({ data }: { data: any }) {
  const { columns, rows } = data.changes_in_equity;
  const labels = data.changes_labels;
  return (
    <div className="overflow-auto">
      <table className="fin-table">
        <thead><tr><th><span className="sr-only">Movement</span></th>{columns.map((c: string) => <th key={c} className="num">{labels[c]}</th>)}</tr></thead>
        <tbody>
          {rows.map((r: any) => (
            <tr key={r.key} className={r.key === 'closing' ? 'subtotal grand' : ''}>
              <td>{labels[r.key]}</td>
              {columns.map((c: string) => <td key={c} className="num"><Figure value={r[c]} minorUnits={data.minor_units} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Translation({ data, onDrill }: { data: any; onDrill: (row: any) => void }) {
  const minor = data.minor_units;
  return (
    <div className="space-y-4 p-4">
      <div className="overflow-auto">
        <table className="fin-table">
          <thead>
            <tr>
              <th>Entity</th><th>Currency</th><th className="num">Group interest</th><th className="num">NCI</th><th className="num">Closing rate</th>
              <th className="num">Net assets</th><th className="num">Translation difference</th><th className="num">Goodwill</th><th className="num">NCI balance</th>
            </tr>
          </thead>
          <tbody>
            {data.entities.map((e: any) => (
              <tr key={e.entity_id}>
                <td>{e.name}</td><td>{e.currency}</td><td className="num tabular">{e.interest_percent}%</td><td className="num tabular">{e.nci_percent}%</td>
                <td className="num tabular">{e.closing_rate}</td><td className="num"><Figure value={e.net_assets} minorUnits={minor} /></td>
                <td className="num"><Figure value={e.translation_difference} minorUnits={minor} /></td><td className="num"><Figure value={e.goodwill} minorUnits={minor} /></td>
                <td className="num"><Figure value={e.nci} minorUnits={minor} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.entities.filter((e: any) => e.translated).map((e: any) => (
        <details key={e.entity_id}>
          <summary className="cursor-pointer text-[13px] font-medium">{e.name}: translated balances</summary>
          <table className="fin-table mt-2">
            <thead><tr><th>Account</th><th>Rate basis</th><th className="num">{e.currency}</th><th className="num">{data.presentation_currency}</th></tr></thead>
            <tbody>
              {data.translation[e.entity_id].map((t: any) => {
                const row = data.rows.find((r: any) => r.key === t.key);
                return (
                  <tr key={t.key} className="cursor-pointer" onClick={() => row && onDrill(row)}>
                    <td>{row ? `${row.code} ${row.name}` : t.key}</td><td>{humanize(t.basis)}</td>
                    <td className="num"><Figure value={t.local} /></td><td className="num"><Figure value={t.presentation} minorUnits={minor} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
      ))}
    </div>
  );
}

function AdjustmentForm({ group, onClose, asOf }: { group: Group; onClose: () => void; asOf: string }) {
  const client = useQueryClient();
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const blank = { accountId: '', entityId: '', debit: '', credit: '' };
  const [form, setForm] = useState({ date: asOf, narration: '' });
  const [lines, setLines] = useState([{ ...blank }, { ...blank }]);
  const save = useMutation({
    mutationFn: () => api('/consolidation/adjustments', {
      method: 'POST',
      body: {
        ...form, groupId: group.id,
        lines: lines.map((l) => ({ accountId: l.accountId, entityId: l.entityId || null, debit: l.debit || '0', credit: l.credit || '0' })),
      },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['consolidation'] });
      onClose();
    },
  });
  const change = (index: number, key: keyof typeof blank, value: string) => setLines(lines.map((l, i) => (i === index ? { ...l, [key]: value } : l)));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const members = [...new Map(group.members.map((m) => [m.entity_id, m])).values()];
  return (
    <Drawer title="New consolidation adjustment" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date"><input required type="date" className="field w-full" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="Narration"><input required className="field w-full" value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></Field>
        </div>
        <p className="text-[12px] text-ink-2">In {group.presentation_currency}. Applies only to the consolidated layer and never reaches an entity ledger.</p>
        {lines.map((l, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_90px_90px]">
            <select required aria-label="Account" className="field" value={l.accountId} onChange={(e) => change(i, 'accountId', e.target.value)}>
              <option value="">Account</option>
              {accounts.data?.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
            </select>
            <select aria-label="Entity" className="field" value={l.entityId} onChange={(e) => change(i, 'entityId', e.target.value)}>
              <option value="">Group level</option>
              {members.map((m) => <option key={m.entity_id} value={m.entity_id}>{m.entity_name}</option>)}
            </select>
            <input aria-label="Debit" placeholder="Debit" inputMode="decimal" className="field tabular text-end" value={l.debit} onChange={(e) => change(i, 'debit', e.target.value)} />
            <input aria-label="Credit" placeholder="Credit" inputMode="decimal" className="field tabular text-end" value={l.credit} onChange={(e) => change(i, 'credit', e.target.value)} />
          </div>
        ))}
        <button type="button" className="btn" onClick={() => setLines([...lines, { ...blank }])}>Add line</button>
        <FormError error={save.error} />
        <div><button className="btn btn-primary" disabled={save.isPending}>Send for approval</button></div>
      </form>
    </Drawer>
  );
}

function Adjustments({ group, asOf, minor }: { group: Group; asOf: string; minor: number }) {
  const { user, can } = useWorkspace();
  const client = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [deciding, setDeciding] = useState<{ row: any; action: 'reject' | 'void' } | null>(null);
  const query = useQuery<any[]>({ queryKey: ['consolidation', 'adjustments', group.id], queryFn: () => api(`/consolidation/adjustments?groupId=${group.id}`) });
  const act = useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: string; reason?: string }) => api(`/consolidation/adjustments/${id}/${action}`, { method: 'POST', body: reason ? { reason } : {} }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['consolidation'] });
      setDeciding(null);
    },
  });
  return (
    <div className="p-4">
      {can('consolidation.manage') && <div className="mb-3 flex justify-end"><button className="btn btn-primary" onClick={() => setCreating(true)}>New adjustment</button></div>}
      {query.isPending && <Skeleton rows={2} />}
      {query.data?.length === 0 && <EmptyState title="No consolidation adjustments" />}
      {Boolean(query.data?.length) && (
        <table className="fin-table">
          <thead><tr><th>Number</th><th>Date</th><th>Narration</th><th>Status</th><th className="num">Total</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {query.data!.map((a) => (
              <tr key={a.id}>
                <td className="tabular">{a.number}</td><td className="whitespace-nowrap">{formatDate(a.adjustment_date, user.locale)}</td><td>{a.narration}</td>
                <td><StatusBadge status={a.status} /></td><td className="num"><Figure value={a.total} minorUnits={minor} /></td>
                <td className="whitespace-nowrap text-end">
                  {can('consolidation.approve') && a.status === 'PENDING_APPROVAL' && (
                    <>
                      <button className="text-accent hover:underline" onClick={() => act.mutate({ id: a.id, action: 'approve' })}>Approve</button>{' '}
                      <button className="text-accent hover:underline" onClick={() => { act.reset(); setDeciding({ row: a, action: 'reject' }); }}>Reject</button>
                    </>
                  )}
                  {can('consolidation.approve') && a.status === 'APPROVED' && <button className="text-accent hover:underline" onClick={() => { act.reset(); setDeciding({ row: a, action: 'void' }); }}>Void</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!deciding && <FormError error={act.error} />}
      {creating && <AdjustmentForm group={group} asOf={asOf} onClose={() => setCreating(false)} />}
      {deciding && (
        <ConfirmDialog
          title={`${deciding.action === 'void' ? 'Void' : 'Reject'} ${deciding.row.number}`} confirmLabel={deciding.action === 'void' ? 'Void' : 'Reject'} danger reasonLabel="Reason"
          pending={act.isPending} error={act.error} onCancel={() => setDeciding(null)} onConfirm={(reason) => act.mutate({ id: deciding.row.id, action: deciding.action, reason })}
        >
          The adjustment stops applying to consolidated figures. Its record stays.
        </ConfirmDialog>
      )}
    </div>
  );
}

export default function ConsolidatedStatementsPage() {
  const { period } = useWorkspace();
  const { query: groups, groupId, setGroupId, group } = useGroups();
  const [tab, setTab] = useState<Tab>('tb');
  const [asOf, setAsOf] = useState(period?.end_date ?? '');
  const [from, setFrom] = useState('');
  const [drill, setDrill] = useState<any | null>(null);
  const report = useReport(groupId, asOf, from);
  const data = report.data;
  return (
    <>
      <PageHeader title="Consolidated Statements" description="Translated entity balances, eliminations and adjustments as separate layers. Consolidation never writes to an entity ledger." />
      {!group && <NoGroup loading={groups.isPending} error={groups.error} />}
      {group && (
        <>
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <GroupSelect groups={groups.data!} value={groupId} onChange={setGroupId} />
            <Field label="As at (month end)"><input type="date" className="field" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></Field>
            <Field label="Results from" hint="Blank for the group's fiscal year."><input type="date" className="field" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          </div>
          {data && (
            <div className="mb-3 flex flex-wrap gap-2">
              {data.checks.map((c: any) => <CheckBadge key={c.key} ok={c.ok} good={CHECKS[c.key]?.[0] ?? c.key} bad={CHECKS[c.key]?.[1] ?? c.key} />)}
            </div>
          )}
          <div role="tablist" aria-label="Consolidated statements" className="mb-3 inline-flex flex-wrap rounded-control border border-line bg-surface p-0.5">
            {TABS.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                className={`rounded-[5px] px-3 py-1 text-[13px] ${tab === id ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:text-ink'}`}>
                {label}
              </button>
            ))}
          </div>
          <Card>
            {tab === 'adjustments' && <Adjustments group={group} asOf={asOf} minor={data?.minor_units ?? 2} />}
            {tab !== 'adjustments' && report.isPending && <Skeleton />}
            {tab !== 'adjustments' && report.error && <ReportError error={report.error} onRetry={() => report.refetch()} />}
            {data && tab === 'tb' && <TrialBalance data={data} onDrill={setDrill} />}
            {data && tab === 'income' && <Income data={data} onDrill={setDrill} />}
            {data && tab === 'position' && <Statement statement={data.balance_sheet} data={data} onDrill={setDrill} comparative={data.opening_as_of} />}
            {data && tab === 'equity' && <Equity data={data} />}
            {data && tab === 'translation' && <Translation data={data} onDrill={setDrill} />}
          </Card>
        </>
      )}
      {drill && data && <Drill row={drill} data={data} onClose={() => setDrill(null)} />}
    </>
  );
}
