'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Figure, GroupSelect, NoGroup, ReportError, useGroups, useReport, type Group } from '@/components/consolidation/shared';
import {
  Card, CheckBadge, Drawer, EmptyState, ErrorState, Field, FormError, PageHeader, Skeleton, StatusBadge,
} from '@/components/ui';
import { api, formatDate, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

type Tab = 'structure' | 'transactions' | 'reconciliation';
const TABS: [Tab, string][] = [['structure', 'Group structure'], ['transactions', 'Transactions and loans'], ['reconciliation', 'Reconciliation']];

function GroupForm({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState({ code: '', name: '', presentationCurrency: '' });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const save = useMutation({
    mutationFn: () => api('/consolidation/groups', { method: 'POST', body: { ...form, presentationCurrency: form.presentationCurrency.toUpperCase() } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['consolidation', 'groups'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title="New group" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Code"><input required className="field w-full" value={form.code} onChange={set('code')} /></Field>
        <Field label="Name"><input required className="field w-full" value={form.name} onChange={set('name')} /></Field>
        <Field label="Presentation currency" hint="ISO code. Subsidiaries translate into this currency."><input required maxLength={3} className="field w-24 uppercase" value={form.presentationCurrency} onChange={set('presentationCurrency')} /></Field>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>Save</button>
      </form>
    </Drawer>
  );
}

function MemberForm({ group, onClose }: { group: Group; onClose: () => void }) {
  const { entities, entity } = useWorkspace();
  const client = useQueryClient();
  const [form, setForm] = useState({ entityId: entity.id, holderEntityId: '', ownershipPercent: '100', investmentCost: '0', effectiveFrom: '' });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const save = useMutation({
    mutationFn: () => api(`/consolidation/groups/${group.id}/members`, { method: 'POST', body: { ...form, holderEntityId: form.holderEntityId || null } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['consolidation', 'groups'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const holders = [...new Map(group.members.map((m) => [m.entity_id, m])).values()];
  return (
    <Drawer title={`Add to ${group.name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Entity">
          <select className="field w-full" value={form.entityId} onChange={set('entityId')}>
            {entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </Field>
        <Field label="Held by" hint="Leave empty for the holding company.">
          <select className="field w-full" value={form.holderEntityId} onChange={set('holderEntityId')}>
            <option value="">Holding company (no holder)</option>
            {holders.map((m) => <option key={m.entity_id} value={m.entity_id}>{m.entity_name}</option>)}
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ownership (%)"><input required inputMode="decimal" className="field tabular w-full text-end" value={form.ownershipPercent} onChange={set('ownershipPercent')} /></Field>
          <Field label="Effective from" hint="The acquisition date for a subsidiary."><input required type="date" className="field w-full" value={form.effectiveFrom} onChange={set('effectiveFrom')} /></Field>
        </div>
        <Field label="Investment cost" hint="In the holder's functional currency. Must agree to its investment account."><input inputMode="decimal" className="field tabular w-full text-end" value={form.investmentCost} onChange={set('investmentCost')} /></Field>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>Save</button>
      </form>
    </Drawer>
  );
}

function Structure({ group }: { group: Group | undefined }) {
  const { user, can } = useWorkspace();
  const [adding, setAdding] = useState(false);
  if (!group) return <EmptyState title="No group yet" requires="consolidation.manage">Create a group, then add its holding company and subsidiaries.</EmptyState>;
  return (
    <>
      {can('consolidation.manage') && <div className="mb-3 flex justify-end"><button className="btn" onClick={() => setAdding(true)}>Add entity or stake</button></div>}
      <Card>
        {group.members.length === 0 && <EmptyState title="No members yet" />}
        {group.members.length > 0 && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Entity</th><th>Held by</th><th>Currency</th><th className="num">Ownership</th><th className="num">Investment cost</th><th>From</th><th>To</th></tr></thead>
              <tbody>
                {group.members.map((m) => (
                  <tr key={m.id}>
                    <td>{m.entity_name}</td><td>{m.holder_name ?? 'Holding company'}</td><td>{m.functional_currency}</td>
                    <td className="num tabular">{String(m.ownership_percent)}%</td><td className="num"><Figure value={m.investment_cost} /></td>
                    <td className="whitespace-nowrap">{formatDate(m.effective_from, user.locale)}</td>
                    <td className="whitespace-nowrap">{m.effective_to ? formatDate(m.effective_to, user.locale) : 'Open'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {adding && <MemberForm group={group} onClose={() => setAdding(false)} />}
    </>
  );
}

function TransactionForm({ group, onClose }: { group: Group; onClose: () => void }) {
  const { period } = useWorkspace();
  const client = useQueryClient();
  const types = useQuery<any[]>({ queryKey: ['consolidation', 'types'], queryFn: () => api('/consolidation/types') });
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const entities = [...new Map(group.members.map((m) => [m.entity_id, m])).values()];
  const [form, setForm] = useState({
    typeCode: '', fromEntityId: '', toEntityId: '', date: period?.end_date ?? '', currency: group.presentation_currency, amount: '',
    fromAccountId: '', toAccountId: '', reference: '', narration: '',
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const type = types.data?.find((t) => t.code === form.typeCode);
  const save = useMutation({
    mutationFn: () => api('/consolidation/transactions', {
      method: 'POST',
      body: { ...form, groupId: group.id, currency: form.currency.toUpperCase(), fromAccountId: form.fromAccountId || null, toAccountId: form.toAccountId || null, reference: form.reference || null },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['consolidation'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const entitySelect = (key: 'fromEntityId' | 'toEntityId', label: string) => (
    <Field label={label}>
      <select required className="field w-full" value={form[key]} onChange={set(key)}>
        <option value="">Select</option>
        {entities.map((m) => <option key={m.entity_id} value={m.entity_id}>{m.entity_name}</option>)}
      </select>
    </Field>
  );
  const accountSelect = (key: 'fromAccountId' | 'toAccountId', label: string) => (
    <Field label={label}>
      <select required className="field w-full" value={form[key]} onChange={set(key)}>
        <option value="">Select</option>
        {accounts.data?.filter((a) => a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
      </select>
    </Field>
  );
  return (
    <Drawer title="New intercompany transaction" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Type">
          <select required className="field w-full" value={form.typeCode} onChange={set('typeCode')}>
            <option value="">Select</option>
            {types.data?.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
          </select>
        </Field>
        {type && (
          <div className="grid gap-3 sm:grid-cols-2">
            {entitySelect('fromEntityId', type.from_label)}
            {entitySelect('toEntityId', type.to_label)}
            {type.from_account_hint && accountSelect('fromAccountId', type.from_account_hint)}
            {type.to_account_hint && accountSelect('toAccountId', type.to_account_hint)}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Date"><input required type="date" className="field w-full" value={form.date} onChange={set('date')} /></Field>
          <Field label="Currency"><input required maxLength={3} className="field w-full uppercase" value={form.currency} onChange={set('currency')} /></Field>
          <Field label="Amount"><input required inputMode="decimal" className="field tabular w-full text-end" value={form.amount} onChange={set('amount')} /></Field>
        </div>
        <Field label="Reference"><input className="field w-full" value={form.reference} onChange={set('reference')} /></Field>
        <Field label="Narration"><input required className="field w-full" value={form.narration} onChange={set('narration')} /></Field>
        <p className="text-[12px] text-ink-2">Creates one journal in each entity at the maintained rate for that date. Both go through approval.</p>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Send for approval'}</button>
      </form>
    </Drawer>
  );
}

function Transactions({ group }: { group: Group }) {
  const { user, can } = useWorkspace();
  const [creating, setCreating] = useState(false);
  const query = useQuery<any[]>({ queryKey: ['consolidation', 'transactions', group.id], queryFn: () => api(`/consolidation/transactions?groupId=${group.id}`) });
  return (
    <>
      {can('consolidation.manage') && <div className="mb-3 flex justify-end"><button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> New transaction</button></div>}
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.length === 0 && <EmptyState title="No intercompany transactions yet" />}
        {Boolean(query.data?.length) && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Number</th><th>Date</th><th>Type</th><th>From</th><th>To</th><th className="num">Amount</th><th>Status</th><th>Narration</th></tr></thead>
              <tbody>
                {query.data!.map((t, idx) => (
                  <tr key={t.id ? `${t.id}-${idx}` : `ic-${idx}`}>
                    <td className="tabular">{t.number}</td><td className="whitespace-nowrap">{formatDate(t.transaction_date, user.locale)}</td>
                    <td>{t.type_label}</td><td>{t.from_name}</td><td>{t.to_name}</td>
                    <td className="num"><Figure value={t.amount} /> {t.currency}</td>
                    <td><StatusBadge status={t.status} /></td><td>{t.narration}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && <TransactionForm group={group} onClose={() => setCreating(false)} />}
    </>
  );
}

function Reconciliation({ group }: { group: Group }) {
  const { period } = useWorkspace();
  const [asOf, setAsOf] = useState(period?.end_date ?? '');
  const query = useReport(group.id, asOf, '');
  const data = query.data;
  const name = (id: string) => group.members.find((m) => m.entity_id === id)?.entity_name ?? id;
  return (
    <>
      <div className="mb-3 flex items-end justify-between gap-3">
        <Field label="As at (month end)"><input type="date" className="field" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></Field>
        {data && <CheckBadge ok={data.reconciliation.every((r: any) => r.reconciled)} good="Intercompany agrees" bad="Differences to clear" />}
      </div>
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ReportError error={query.error} onRetry={() => query.refetch()} />}
        {data?.reconciliation.length === 0 && <EmptyState title="No intercompany balances at this date" />}
        {data?.reconciliation.length > 0 && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Receivable in</th><th>Payable in</th><th>Kind</th><th>Currency</th>
                  <th className="num">Receivable (txn)</th><th className="num">Payable (txn)</th><th className="num">Difference (txn)</th>
                  <th className="num">Receivable ({data.presentation_currency})</th><th className="num">Payable ({data.presentation_currency})</th><th className="num">Difference</th>
                </tr>
              </thead>
              <tbody>
                {data.reconciliation.map((r: any) => (
                  <tr key={`${r.from_entity_id}${r.to_entity_id}${r.kind}${r.currency}`}>
                    <td>{name(r.from_entity_id)}</td><td>{name(r.to_entity_id)}</td><td>{humanize(r.kind)}</td><td>{r.currency}</td>
                    <td className="num"><Figure value={r.receivable_txn} /></td><td className="num"><Figure value={r.payable_txn} /></td>
                    <td className="num"><Figure value={r.difference_txn} /></td>
                    <td className="num"><Figure value={r.receivable} minorUnits={data.minor_units} /></td><td className="num"><Figure value={r.payable} minorUnits={data.minor_units} /></td>
                    <td className={`num font-medium ${r.reconciled ? '' : 'text-negative'}`}><Figure value={r.difference} minorUnits={data.minor_units} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data?.pending.length > 0 && (
          <p className="border-t border-line px-4 py-2 text-[13px] text-ink-2">
            Not fully posted: {data.pending.map((p: any) => `${p.number} (${humanize(p.status)})`).join(', ')}. These explain differences until both journals post.
          </p>
        )}
      </Card>
    </>
  );
}

export default function ConsolidationPage() {
  const { can } = useWorkspace();
  const { query, groupId, setGroupId, group } = useGroups();
  const [tab, setTab] = useState<Tab>('structure');
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader
        title="Intercompany"
        description="The group structure, transactions between entities and their reconciliation. Every entry posts through journal approval in both entities."
        actions={can('consolidation.manage') ? <button className="btn" onClick={() => setCreating(true)}>New group</button> : undefined}
      />
      {Boolean(query.data?.length) && <div className="mb-3"><GroupSelect groups={query.data!} value={groupId} onChange={setGroupId} /></div>}
      <div role="tablist" aria-label="Intercompany" className="mb-3 inline-flex rounded-control border border-line bg-surface p-0.5">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`rounded-[5px] px-3 py-1 text-[13px] ${tab === id ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:text-ink'}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'structure' && <Structure group={group} />}
      {tab !== 'structure' && !group && <NoGroup loading={query.isPending} error={query.error} />}
      {tab === 'transactions' && group && <Transactions group={group} />}
      {tab === 'reconciliation' && group && <Reconciliation group={group} />}
      {creating && <GroupForm onClose={() => setCreating(false)} />}
    </>
  );
}
