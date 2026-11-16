'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Card, CheckBadge, Drawer, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { DeleteButton } from '@/components/delete-button';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { LedgerAnalysis } from '@/components/financial/ledger-analysis';
import { RegisterAgreement } from '@/components/financial/register-agreement';

type Tab = 'stock' | 'documents' | 'items' | 'warehouses';
const TABS: [Tab, string][] = [['stock', 'Stock on hand'], ['documents', 'Movements'], ['items', 'Items'], ['warehouses', 'Warehouses']];

function NrvDrawer({ row, onClose }: { row: any; onClose: () => void }) {
  const { entity } = useWorkspace();
  const client = useQueryClient();
  const [value, setValue] = useState('');
  const save = useMutation({
    mutationFn: () => api(`/inventory/items/${row.item_id}/nrv`, { method: 'POST', body: { entityId: entity.id, netRealisableValue: value } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['inventory'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title={`Net realisable value: ${row.sku}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label={`Per unit, in ${entity.functional_currency}`} hint="What this item can be sold for, less selling costs. Leave empty to clear it. Applies to this entity only.">
          <input inputMode="decimal" className="field tabular w-full text-end" value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>Save</button>
      </form>
    </Drawer>
  );
}

function StockOnHand() {
  const { entity, period, can } = useWorkspace();
  const [nrv, setNrv] = useState<any | null>(null);
  const query = useQuery<any>({ queryKey: ['inventory', 'valuation', entity.id], queryFn: () => api(`/inventory/valuation?entityId=${entity.id}`), enabled: can('reports.read') });
  const asOf = new Date().toISOString().slice(0, 10);
  const check = useQuery<any>({
    queryKey: ['inventory', 'rec', entity.id, period?.id],
    queryFn: () => api(`/inventory/reconciliation?entityId=${entity.id}&asOf=${asOf}`), enabled: can('reports.read'),
  });
  const data = query.data;
  return (
    <>
      {check.data && <div className="mb-3"><RegisterAgreement reconciled={check.data.reconciled} uncovered={check.data.uncovered} register="stock register" good="Agrees to the ledger" bad="Differs from the ledger" /></div>}
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {data?.rows.length === 0 && <EmptyState title="No stock on hand" />}
        {data?.rows.length > 0 && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>SKU</th><th>Item</th><th>Warehouse</th><th className="num">Quantity</th><th className="num">Unit cost</th><th className="num">Value</th><th className="num">Below NRV by</th>{can('inventory.manage') && <th><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>
                {data.rows.map((r: any) => (
                  <tr key={`${r.item_id}-${r.warehouse}`}>
                    <td className="tabular">{r.sku}</td><td>{r.name}</td><td>{r.warehouse}</td>
                    <td className="num">{Number(r.quantity)} {r.unit}</td>
                    <td className="num"><Money value={r.unit_cost} /></td>
                    <td className="num"><Money value={r.value} /></td>
                    <td className="num">{Number(r.nrv_shortfall) ? <Money value={r.nrv_shortfall} /> : <span className="text-ink-3">—</span>}</td>
                    {can('inventory.manage') && <td className="text-end"><button className="text-accent hover:underline" onClick={() => setNrv(r)}>NRV</button></td>}
                  </tr>
                ))}
                <tr className="subtotal grand"><td colSpan={5}>Total</td><td className="num"><Money value={data.total} /></td><td className="num"><Money value={data.nrv_shortfall} /></td>{can('inventory.manage') && <td />}</tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {nrv && <NrvDrawer row={nrv} onClose={() => setNrv(null)} />}
    </>
  );
}

function MovementForm({ onClose }: { onClose: () => void }) {
  const { entity, period, stockTypes } = useWorkspace();
  const client = useQueryClient();
  const items = useQuery<any[]>({ queryKey: ['inventory', 'items'], queryFn: () => api('/inventory/items') });
  const warehouses = useQuery<any[]>({ queryKey: ['inventory', 'warehouses', entity.id], queryFn: () => api(`/inventory/warehouses?entityId=${entity.id}`) });
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const [form, setForm] = useState({
    typeCode: stockTypes[0]?.code ?? '', documentDate: period?.end_date ?? '', narration: '', offsetAccountId: '',
    itemId: '', warehouseId: '', toWarehouseId: '', quantity: '', unitCost: '', value: '',
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const type = stockTypes.find((t) => t.code === form.typeCode);
  const save = useMutation({
    mutationFn: () => api('/inventory/documents', {
      method: 'POST',
      body: {
        entityId: entity.id, typeCode: form.typeCode, documentDate: form.documentDate, narration: form.narration, offsetAccountId: form.offsetAccountId || null,
        lines: [{
          itemId: form.itemId, warehouseId: form.warehouseId, toWarehouseId: form.toWarehouseId || null, quantity: form.quantity || '0',
          unitCost: form.unitCost || null, value: form.value || null,
        }],
      },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['inventory'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const warehouseSelect = (key: 'warehouseId' | 'toWarehouseId', label: string) => (
    <Field label={label}>
      <select required className="field w-full" value={form[key]} onChange={set(key)}>
        <option value="">Select</option>
        {warehouses.data?.filter((w) => w.is_active).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
    </Field>
  );
  return (
    <Drawer title="New stock movement" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Type">
          <select className="field w-full" value={form.typeCode} onChange={set('typeCode')}>{stockTypes.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</select>
        </Field>
        <Field label="Date"><input required type="date" className="field w-full" value={form.documentDate} onChange={set('documentDate')} /></Field>
        <Field label="Description"><input required className="field w-full" value={form.narration} onChange={set('narration')} /></Field>
        <Field label="Item">
          <select required className="field w-full" value={form.itemId} onChange={set('itemId')}>
            <option value="">Select</option>
            {items.data?.filter((i) => i.is_active).map((i) => <option key={i.id} value={i.id}>{i.sku} {i.name}</option>)}
          </select>
        </Field>
        {warehouseSelect('warehouseId', type?.flow === 'MOVE' ? 'From warehouse' : 'Warehouse')}
        {type?.flow === 'MOVE' && warehouseSelect('toWarehouseId', 'To warehouse')}
        {type?.flow !== 'VALUE' && <Field label="Quantity"><input required inputMode="decimal" className="field tabular w-full text-end" value={form.quantity} onChange={set('quantity')} /></Field>}
        {type?.flow === 'IN' && <Field label={`Unit cost (${entity.functional_currency})`}><input required inputMode="decimal" className="field tabular w-full text-end" value={form.unitCost} onChange={set('unitCost')} /></Field>}
        {type?.flow === 'VALUE' && <Field label="Amount to write down"><input required inputMode="decimal" className="field tabular w-full text-end" value={form.value} onChange={set('value')} /></Field>}
        {Boolean(type?.needs_offset) && (
          <Field label="Offset account">
            <select required className="field w-full" value={form.offsetAccountId} onChange={set('offsetAccountId')}>
              <option value="">Select</option>
              {accounts.data?.filter((a) => a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
            </select>
          </Field>
        )}
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Sending…' : type?.flow === 'MOVE' ? 'Transfer' : 'Send for approval'}</button>
        <p className="text-[12px] text-ink-2">{type?.flow === 'MOVE' ? 'Transfers change location only, so they post at once.' : 'Stock changes when the journal posts.'}</p>
      </form>
    </Drawer>
  );
}

function Documents() {
  const { entity, user, can } = useWorkspace();
  const [creating, setCreating] = useState(false);
  const query = useQuery<any>({ queryKey: ['inventory', 'documents', entity.id], queryFn: () => api(`/inventory/documents?entityId=${entity.id}&limit=100`) });
  return (
    <>
      {can('inventory.manage') && <div className="mb-3 flex justify-end"><button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> New movement</button></div>}
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.rows.length === 0 && <EmptyState title="No stock movements yet" />}
        {query.data?.rows.length > 0 && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Number</th><th>Type</th><th>Date</th><th>Description</th><th>Status</th><th className="num">Value</th></tr></thead>
              <tbody>
                {query.data.rows.map((d: any) => (
                  <tr key={d.id}>
                    <td className="tabular whitespace-nowrap">{d.number ?? 'Unnumbered'}</td><td className="whitespace-nowrap">{d.type_label}</td>
                    <td className="whitespace-nowrap">{formatDate(d.document_date, user.locale)}</td><td>{d.narration}</td>
                    <td><StatusBadge status={d.status} /></td><td className="num"><Money value={d.total_value} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && <MovementForm onClose={() => setCreating(false)} />}
    </>
  );
}

function Items() {
  const { can, costingMethods, itemTypes } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any[]>({ queryKey: ['inventory', 'items'], queryFn: () => api('/inventory/items') });
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    sku: '', name: '', unit: 'each', itemType: itemTypes[0]?.code ?? '', costingMethod: costingMethods[0]?.code ?? '',
    inventoryAccountId: '', cogsAccountId: '',
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const save = useMutation({
    mutationFn: () => api('/inventory/items', { method: 'POST', body: form }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['inventory', 'items'] });
      setCreating(false);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const accountSelect = (key: 'inventoryAccountId' | 'cogsAccountId', label: string) => (
    <Field label={label}>
      <select required className="field w-full" value={form[key]} onChange={set(key)}>
        <option value="">Select</option>
        {accounts.data?.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
      </select>
    </Field>
  );
  return (
    <>
      {can('inventory.manage') && <div className="mb-3 flex justify-end"><button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> New item</button></div>}
      <Card>
        {query.isPending && <Skeleton />}
        {query.data?.length === 0 && <EmptyState title="No items yet" />}
        {Boolean(query.data?.length) && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>SKU</th><th>Name</th><th>Type</th><th>Costing</th><th>Unit</th>{can('inventory.manage') && <th><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>{query.data!.map((i) => (
                <tr key={i.id}>
                  <td className="tabular">{i.sku}</td><td>{i.name}</td><td>{i.type_label}</td><td>{i.method_label}</td><td>{i.unit}</td>
                  {can('inventory.manage') && <td className="text-end"><DeleteButton path={`/inventory/items/${i.id}`} name={i.name} invalidate={['inventory']} /></td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && (
        <Drawer title="New item" onClose={() => setCreating(false)}>
          <form onSubmit={submit} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="SKU"><input required className="field w-full" value={form.sku} onChange={set('sku')} /></Field>
              <Field label="Unit"><input required className="field w-full" value={form.unit} onChange={set('unit')} /></Field>
            </div>
            <Field label="Name"><input required className="field w-full" value={form.name} onChange={set('name')} /></Field>
            <Field label="Item type"><select className="field w-full" value={form.itemType} onChange={set('itemType')}>{itemTypes.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</select></Field>
            <Field label="Costing method" hint="Cannot change later. LIFO is refused where the entity's standard does not allow it.">
              <select className="field w-full" value={form.costingMethod} onChange={set('costingMethod')}>{costingMethods.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}</select>
            </Field>
            {accountSelect('inventoryAccountId', 'Inventory account')}
            {accountSelect('cogsAccountId', 'Cost of sales account')}
            <FormError error={save.error} />
            <button className="btn btn-primary" disabled={save.isPending}>Save</button>
          </form>
        </Drawer>
      )}
    </>
  );
}

function Warehouses() {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any[]>({ queryKey: ['inventory', 'warehouses', entity.id], queryFn: () => api(`/inventory/warehouses?entityId=${entity.id}`) });
  const [form, setForm] = useState({ code: '', name: '' });
  const save = useMutation({
    mutationFn: () => api('/inventory/warehouses', { method: 'POST', body: { ...form, entityId: entity.id } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['inventory', 'warehouses'] });
      setForm({ code: '', name: '' });
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <>
      {can('inventory.manage') && (
        <Card className="mb-4">
          <form onSubmit={submit} className="flex flex-wrap items-end gap-3 p-4">
            <Field label="Code"><input required className="field w-32" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
            <Field label="Name"><input required className="field w-64" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <button className="btn btn-primary" disabled={save.isPending}>Add</button>
            <FormError error={save.error} />
          </form>
        </Card>
      )}
      <Card>
        {query.isPending && <Skeleton rows={2} />}
        {query.data?.length === 0 && <EmptyState title="No warehouses yet" />}
        {Boolean(query.data?.length) && (
          <table className="fin-table">
            <thead><tr><th>Code</th><th>Name</th></tr></thead>
            <tbody>{query.data!.map((w) => <tr key={w.id}><td className="tabular">{w.code}</td><td>{w.name}</td></tr>)}</tbody>
          </table>
        )}
      </Card>
    </>
  );
}

export default function InventoryPage() {
  const [tab, setTab] = useState<Tab>('stock');
  return (
    <>
      <PageHeader title="Inventory & Costing" description="Stock is costed per item, and every movement that changes value posts through approval." />
      <FinancialContext />
      <div className="mb-5"><LedgerAnalysis section="inventory" highlights={["inventory","dio","inv_turnover","gmroi"]} /></div>
      <div role="tablist" aria-label="Inventory" className="mb-3 inline-flex rounded-control border border-line bg-surface p-0.5">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`rounded-[5px] px-3 py-1 text-[13px] ${tab === id ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:text-ink'}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'stock' && <StockOnHand />}
      {tab === 'documents' && <Documents />}
      {tab === 'items' && <Items />}
      {tab === 'warehouses' && <Warehouses />}
    </>
  );
}
