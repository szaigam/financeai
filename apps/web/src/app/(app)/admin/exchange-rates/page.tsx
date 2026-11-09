'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FormError, PageHeader, Skeleton } from '@/components/ui';
import { DeleteButton } from '@/components/delete-button';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function ExchangeRatesPage() {
  const { currencies, entity, user, can } = useWorkspace();
  const client = useQueryClient();
  const [form, setForm] = useState({
    fromCurrency: '', toCurrency: entity.functional_currency, rateDate: new Date().toISOString().slice(0, 10), rate: '', source: '',
  });
  const query = useQuery<any[]>({ queryKey: ['exchange-rates'], queryFn: () => api('/exchange-rates') });
  const save = useMutation({
    mutationFn: () => api('/exchange-rates', { method: 'POST', body: form }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['exchange-rates'] });
      setForm({ ...form, rate: '' });
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const select = (key: 'fromCurrency' | 'toCurrency', label: string) => (
    <Field label={label}>
      <select required className="field" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })}>
        <option value="">Select</option>
        {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
      </select>
    </Field>
  );

  return (
    <>
      <PageHeader title="Exchange Rates" description="New journals use the latest rate on or before their date. Saving the same pair and date replaces the rate." />
      {can('rates.manage') && (
        <Card className="mb-4">
          <form onSubmit={submit} className="flex flex-wrap items-end gap-3 p-4">
            {select('fromCurrency', 'From')}
            {select('toCurrency', 'To')}
            <Field label="Date"><input required type="date" className="field" value={form.rateDate} onChange={(e) => setForm({ ...form, rateDate: e.target.value })} /></Field>
            <Field label="Rate"><input required inputMode="decimal" className="field tabular w-32 text-end" value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} /></Field>
            <Field label="Source"><input className="field w-40" maxLength={64} value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} /></Field>
            <button className="btn btn-primary" disabled={save.isPending}>Save rate</button>
            <FormError error={save.error} />
          </form>
        </Card>
      )}
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.length === 0 && <EmptyState title="No exchange rates yet" />}
        {Boolean(query.data?.length) && (
          <div className="max-h-[60vh] overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Date</th><th>From</th><th>To</th><th className="num">Rate</th><th>Source</th>{can('rates.manage') && <th><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>
                {query.data!.map((r) => (
                  <tr key={r.id}>
                    <td>{formatDate(r.rate_date, user.locale)}</td><td>{r.from_currency}</td><td>{r.to_currency}</td>
                    <td className="num">{r.rate}</td><td>{r.source ?? '—'}</td>
                    {can('rates.manage') && <td className="text-end"><DeleteButton path={`/exchange-rates/${r.id}`} name="this rate" invalidate={['exchange-rates']} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
