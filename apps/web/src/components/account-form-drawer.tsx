'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Drawer, Field, FormError } from '@/components/ui';
import { api, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export function AccountFormDrawer({ account, onClose }: { account: any | null; onClose: () => void }) {
  const { subtypes, cashFlowTags } = useWorkspace();
  const client = useQueryClient();
  const [form, setForm] = useState({
    code: account?.code ?? '',
    name: account?.name ?? '',
    subtype: account?.subtype ?? subtypes[0]?.code ?? '',
    cashFlowTag: account?.cash_flow_tag ?? subtypes[0]?.default_cash_flow_tag ?? '',
    isActive: account ? Boolean(account.is_active) : true,
  });

  const save = useMutation({
    mutationFn: () => {
      const { code, isActive, ...rest } = form;
      return account
        ? api(`/accounts/${account.id}`, { method: 'PATCH', body: { ...rest, isActive } })
        : api('/accounts', { method: 'POST', body: { code, ...rest } });
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['accounts'] });
      client.invalidateQueries({ queryKey: ['trial-balance'] });
      client.invalidateQueries({ queryKey: ['statement'] });
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  const changeSubtype = (code: string) =>
    setForm({ ...form, subtype: code, cashFlowTag: subtypes.find((s) => s.code === code)?.default_cash_flow_tag ?? form.cashFlowTag });

  return (
    <Drawer title={account ? `Edit Account: ${account.code} - ${account.name}` : 'New Account'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Account Code" hint={account ? 'Locked once an account is registered.' : 'e.g. 1000, 2000, 4000'}>
          <input required disabled={Boolean(account)} className="field w-full tabular" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
        </Field>
        <Field label="Account Name">
          <input required className="field w-full" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Statement Classification" hint={account?.has_postings ? 'Locked once an account has posted entries.' : 'Maps this account to the financial statements'}>
          <select className="field w-full" value={form.subtype} onChange={(e) => changeSubtype(e.target.value)}>
            {subtypes.map((s) => (
              <option key={s.code} value={s.code}>
                {humanize(s.account_type)}: {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Cash Flow Treatment">
          <select className="field w-full" value={form.cashFlowTag} onChange={(e) => setForm({ ...form, cashFlowTag: e.target.value })}>
            {cashFlowTags.map((t) => (
              <option key={t.code} value={t.code}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        {account && (
          <label className="flex items-center gap-2 text-[13px] font-medium pt-2">
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
            Available for new transactions & journals
          </label>
        )}
        <FormError error={save.error} />
        <div className="pt-2">
          <button className="btn btn-primary w-full" disabled={save.isPending}>
            {save.isPending ? 'Saving Account…' : account ? 'Update Account' : 'Create Account'}
          </button>
        </div>
      </form>
    </Drawer>
  );
}
