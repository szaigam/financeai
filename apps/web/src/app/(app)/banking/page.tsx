'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Upload, Wand2 } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { Card, CheckBadge, Drawer, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { DATE_FORMATS, parseStatementCsv } from '@/lib/csv';
import { LedgerAnalysis } from '@/components/financial/ledger-analysis';

function BankForm({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { entity, currencies } = useWorkspace();
  const client = useQueryClient();
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const [form, setForm] = useState({ name: '', accountNumber: '', accountId: '', currency: entity.functional_currency, openingBalance: '0' });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const save = useMutation({
    mutationFn: () => api('/bank-accounts', { method: 'POST', body: { ...form, entityId: entity.id } }),
    onSuccess: (created) => {
      client.invalidateQueries({ queryKey: ['bank-accounts'] });
      onCreated(created.id);
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title="New bank account" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name"><input required className="field w-full" value={form.name} onChange={set('name')} /></Field>
        <Field label="Account number"><input className="field w-full" value={form.accountNumber} onChange={set('accountNumber')} /></Field>
        <Field label="Ledger account" hint="Must be a cash account in the chart of accounts.">
          <select required className="field w-full" value={form.accountId} onChange={set('accountId')}>
            <option value="">Select</option>
            {accounts.data?.filter((a) => a.cash_flow_tag === 'CASH' && a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
          </select>
        </Field>
        <Field label="Currency">
          <select className="field w-full" value={form.currency} onChange={set('currency')}>
            {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
          </select>
        </Field>
        <Field label="Statement opening balance" hint="The bank's balance before the first statement line you import.">
          <input required inputMode="decimal" className="field tabular w-full text-end" value={form.openingBalance} onChange={set('openingBalance')} />
        </Field>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
      </form>
    </Drawer>
  );
}

function ImportDrawer({ bankId, onClose }: { bankId: string; onClose: () => void }) {
  const client = useQueryClient();
  const [text, setText] = useState('');
  const [format, setFormat] = useState<string>(DATE_FORMATS[0]);
  const parsed = useMemo(() => (text ? parseStatementCsv(text, format) : null), [text, format]);
  const load = useMutation({
    mutationFn: () => api(`/bank-accounts/${bankId}/statement`, { method: 'POST', body: { lines: parsed!.lines } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['bank-rec', bankId] }),
  });
  return (
    <Drawer title="Import statement" onClose={onClose}>
      <div className="space-y-3 text-[13px]">
        <p className="text-ink-2">Use a CSV with a header row containing date, description and amount, or separate debit and credit columns. Importing the same file twice adds nothing.</p>
        <Field label="CSV file"><input type="file" accept=".csv,text/csv" onChange={async (e) => { const file = e.target.files?.[0]; if (file) setText(await file.text()); }} /></Field>
        <Field label="Date format">
          <select className="field" value={format} onChange={(e) => setFormat(e.target.value)}>
            {DATE_FORMATS.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </Field>
        {parsed?.error && <p role="alert" className="text-negative">{parsed.error}</p>}
        {parsed && !parsed.error && <p>{parsed.lines.length} line(s) ready.</p>}
        <FormError error={load.error} />
        {load.data && <p role="status" className="text-positive">{load.data.imported} imported, {load.data.skipped} already present.</p>}
        <button className="btn btn-primary" disabled={!parsed || Boolean(parsed.error) || !parsed.lines.length || load.isPending} onClick={() => load.mutate()}>{load.isPending ? 'Importing…' : 'Import'}</button>
      </div>
    </Drawer>
  );
}

function BookLineDrawer({ line, bankId, onClose }: { line: any; bankId: string; onClose: () => void }) {
  const client = useQueryClient();
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const [form, setForm] = useState({ accountId: '', narration: line.description, exchangeRate: '1' });
  const save = useMutation({
    mutationFn: () => api(`/bank-lines/${line.id}/journal`, { method: 'POST', body: form }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['bank-rec', bankId] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title="Book this item" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[13px] text-ink-2">{line.description} · <Money value={line.amount} signed /></p>
        <Field label="Offset account">
          <select required className="field w-full" value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })}>
            <option value="">Select</option>
            {accounts.data?.filter((a) => a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
          </select>
        </Field>
        <Field label="Narration"><input required className="field w-full" value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></Field>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>Send for approval</button>
        <p className="text-[12px] text-ink-2">The line matches automatically once the journal posts.</p>
      </form>
    </Drawer>
  );
}

export default function BankingPage() {
  const { entity, period, user, can } = useWorkspace();
  const client = useQueryClient();
  const banks = useQuery<any[]>({ queryKey: ['bank-accounts', entity.id], queryFn: () => api(`/bank-accounts?entityId=${entity.id}`) });
  const [bankId, setBankId] = useState('');
  const [drawer, setDrawer] = useState<'bank' | 'import' | null>(null);
  const [booking, setBooking] = useState<any | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [asOf, setAsOf] = useState(period?.end_date ?? new Date().toISOString().slice(0, 10));
  useEffect(() => { if (period) setAsOf(period.end_date); }, [period]);
  useEffect(() => {
    if (!banks.data?.some((b) => b.id === bankId)) setBankId(banks.data?.[0]?.id ?? '');
  }, [banks.data, bankId]);

  const rec = useQuery<any>({
    queryKey: ['bank-rec', bankId, asOf],
    queryFn: () => api(`/bank-accounts/${bankId}/reconciliation?asOf=${asOf}`),
    enabled: Boolean(bankId),
  });
  const refresh = () => {
    client.invalidateQueries({ queryKey: ['bank-rec', bankId] });
    setSelected(null);
  };
  const auto = useMutation({ mutationFn: () => api(`/bank-accounts/${bankId}/auto-match`, { method: 'POST', body: { asOf } }), onSuccess: refresh });
  const match = useMutation({ mutationFn: (journalLineId: string) => api(`/bank-lines/${selected}/match`, { method: 'POST', body: { journalLineId } }), onSuccess: refresh });
  const unmatch = useMutation({ mutationFn: (id: string) => api(`/bank-lines/${id}/unmatch`, { method: 'POST', body: {} }), onSuccess: refresh });
  const manage = can('bank.manage');
  const data = rec.data;
  const summary = data?.summary;

  return (
    <>
      <PageHeader
        title="Banking & Reconciliation"
        description="Compare the bank's statement with the ledger, line by line."
        actions={<>
          <select className="field" aria-label="Bank account" value={bankId} onChange={(e) => setBankId(e.target.value)} disabled={!banks.data?.length}>
            {banks.data?.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.currency})</option>)}
          </select>
          <input type="date" className="field" aria-label="As of" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
          {manage && <button className="btn" onClick={() => setDrawer('bank')}><Plus size={15} aria-hidden /> Bank account</button>}
          {manage && bankId && <button className="btn" onClick={() => setDrawer('import')}><Upload size={15} aria-hidden /> Import</button>}
          {manage && bankId && <button className="btn btn-primary" disabled={auto.isPending} onClick={() => auto.mutate()}><Wand2 size={15} aria-hidden /> Auto-match</button>}
        </>}
      />
      <FinancialContext />
      <div className="mb-5"><LedgerAnalysis section="cash" highlights={["cash","sti","cash_ratio","ocf"]} /></div>
      {banks.data?.length === 0 && <Card><EmptyState title="No bank accounts yet" requires="bank.manage">Add one to import statements and record payments.</EmptyState></Card>}
      {rec.isPending && bankId && <Card><Skeleton /></Card>}
      {rec.error && <Card><ErrorState error={rec.error} onRetry={() => rec.refetch()} /></Card>}
      {auto.data && <p role="status" className="mb-2 text-[13px] text-ink-2">{auto.data.matched} line(s) matched.</p>}
      <FormError error={auto.error ?? match.error ?? unmatch.error} />
      {summary && (
        <>
          <Card className="mb-4">
            <dl className="grid gap-3 p-4 text-[13px] sm:grid-cols-3 lg:grid-cols-5">
              <div><dt className="text-ink-2">Statement balance</dt><dd className="text-[18px] font-semibold"><Money value={summary.statement_balance} /></dd></div>
              <div><dt className="text-ink-2">Ledger balance</dt><dd className="text-[18px] font-semibold"><Money value={summary.book_balance} /></dd></div>
              <div><dt className="text-ink-2">On statement only</dt><dd><Money value={summary.in_statement_only} signed /></dd></div>
              <div><dt className="text-ink-2">In ledger only</dt><dd><Money value={summary.in_book_only} signed /></dd></div>
              <div>
                <dt className="text-ink-2">Result ({data.bank.currency})</dt>
                <dd className="mt-1">
                  <CheckBadge
                    ok={summary.reconciled} bad="Unexplained difference"
                    good={Number(summary.in_statement_only) || Number(summary.in_book_only) ? 'Explained by unmatched items' : 'Fully reconciled'}
                  />
                </dd>
                {!summary.reconciled && <dd className="mt-1"><Money value={summary.difference} signed /></dd>}
              </div>
            </dl>
          </Card>
          <div className="grid gap-4 xl:grid-cols-2">
            <Card title="Bank statement">
              {data.statement_lines.length === 0 ? <EmptyState title="No statement lines yet" /> : (
                <div className="max-h-[60vh] overflow-auto">
                  <table className="fin-table">
                    <thead><tr><th>Date</th><th>Description</th><th className="num">Amount</th><th><span className="sr-only">Actions</span></th></tr></thead>
                    <tbody>
                      {data.statement_lines.map((l: any) => (
                        <tr key={l.id} className={selected === l.id ? 'outline-2 outline-accent' : ''}>
                          <td className="whitespace-nowrap">{formatDate(l.line_date, user.locale)}</td>
                          <td>{l.description}{l.reference && <span className="block text-[12px] text-ink-2">{l.reference}</span>}</td>
                          <td className="num"><Money value={l.amount} signed /></td>
                          <td className="whitespace-nowrap text-end text-[12px]">
                            {l.matched_line_id ? (
                              <>
                                <span className="text-positive">Matched</span>
                                {manage && <button className="ms-2 text-accent hover:underline" onClick={() => unmatch.mutate(l.id)}>Undo</button>}
                              </>
                            ) : l.journal_id ? <span className="text-warning">Awaiting approval</span> : manage && (
                              <>
                                <button className="text-accent hover:underline" onClick={() => setSelected(selected === l.id ? null : l.id)}>{selected === l.id ? 'Cancel' : 'Match'}</button>
                                <button className="ms-2 text-accent hover:underline" onClick={() => setBooking(l)}>Book</button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            <Card title={selected ? 'Choose the ledger entry to match' : 'Ledger entries not yet matched'}>
              {data.book_lines.length === 0 ? <EmptyState title="Everything in the ledger is matched" /> : (
                <div className="max-h-[60vh] overflow-auto">
                  <table className="fin-table">
                    <thead><tr><th>Date</th><th>Entry</th><th className="num">Amount</th>{selected && <th><span className="sr-only">Match</span></th>}</tr></thead>
                    <tbody>
                      {data.book_lines.map((b: any) => (
                        <tr key={b.id}>
                          <td className="whitespace-nowrap">{formatDate(b.journal_date, user.locale)}</td>
                          <td>{b.number}<span className="block text-[12px] text-ink-2">{b.narration}</span></td>
                          <td className="num"><Money value={b.amount} signed /></td>
                          {selected && <td className="text-end"><button className="text-accent hover:underline" onClick={() => match.mutate(b.id)}>Match</button></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        </>
      )}
      {drawer === 'bank' && <BankForm onClose={() => setDrawer(null)} onCreated={setBankId} />}
      {drawer === 'import' && <ImportDrawer bankId={bankId} onClose={() => setDrawer(null)} />}
      {booking && <BookLineDrawer line={booking} bankId={bankId} onClose={() => setBooking(null)} />}
    </>
  );
}
