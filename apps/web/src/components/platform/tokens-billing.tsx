'use client';

import { useState } from 'react';
import { Input, Loading, Problem, Section, op, useAct, useData } from './shared';

export function TokensAndBilling() {
  const [subTab, setSubTab] = useState<'packages' | 'ledger' | 'proration'>('packages');

  // Queries
  const packages = useData<any[]>('token-packages', '/ai-token/packages');
  const transactions = useData<any[]>('token-tx', '/ai-token/transactions');
  const tenants = useData<any[]>('tenants', '/tenants');
  const plans = useData<any[]>('plans', '/plans');

  // Admin Grant Form
  const [showGrantModal, setShowGrantModal] = useState(false);
  const [grantForm, setGrantForm] = useState({
    tenantId: '',
    tokenAmount: 250000,
    reference: 'Administrative Allowance',
    reason: 'Enterprise AI Tier 1 Allocation',
  });

  const grantCredits = useAct(async () => {
    await op('/ai-token/credits/grant', 'POST', grantForm);
    setShowGrantModal(false);
  });

  // Package Form
  const [showNewPack, setShowNewPack] = useState(false);
  const [packForm, setPackForm] = useState({
    code: '',
    name: '',
    tokenAmount: 100000,
    price: 15,
    currency: 'USD',
    isActive: true,
    sortOrder: 10,
  });

  const createPackage = useAct(async () => {
    await op('/ai-token/packages', 'POST', packForm);
    setShowNewPack(false);
    setPackForm({ code: '', name: '', tokenAmount: 100000, price: 15, currency: 'USD', isActive: true, sortOrder: 10 });
  });

  // Proration Preview State
  const [prorationTenantId, setProrationTenantId] = useState('');
  const [prorationTargetPlan, setProrationTargetPlan] = useState('');
  const [previewResult, setPreviewResult] = useState<any>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const calculateProration = async () => {
    if (!prorationTenantId || !prorationTargetPlan) return;
    setLoadingPreview(true);
    setPreviewError(null);
    try {
      const res = await op('/billing/proration/preview', 'POST', {
        tenantId: prorationTenantId,
        targetPlanCode: prorationTargetPlan,
      });
      setPreviewResult(res);
    } catch (err: any) {
      setPreviewError(err.message);
      setPreviewResult(null);
    } finally {
      setLoadingPreview(false);
    }
  };

  const applyProration = useAct(async () => {
    if (!prorationTenantId || !prorationTargetPlan) return;
    const result: any = await op('/billing/proration/apply', 'POST', {
      tenantId: prorationTenantId,
      targetPlanCode: prorationTargetPlan,
    });
    setPreviewResult(null);
    alert(result.issued ? `Plan changed. ${result.issued.kind === 'INVOICE' ? 'Invoice' : 'Credit note'} ${result.issued.number} issued.` : 'Plan changed. Nothing was owed either way.');
  });
  const money = (value: string) => `${value} ${previewResult?.calculation.currency ?? ''}`.trim();

  return (
    <Section title="AI Token Credits, Packages & Subscription Proration Engine">
      <div className="flex flex-wrap gap-2 border-b border-line p-3 bg-surface">
        {([
          ['packages', 'AI Token Top-Up Packages'],
          ['ledger', 'Token Ledger & Transactions'],
          ['proration', 'Subscription Plan Proration Calculator'],
        ] as const).map(([t, label]) => (
          <button
            key={t}
            onClick={() => setSubTab(t)}
            className={`rounded px-3 py-1.5 text-[13px] font-medium transition ${
              subTab === t ? 'bg-accent text-white shadow-sm' : 'bg-subtle text-ink-2 hover:bg-line'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. TOKEN PACKAGES */}
      {subTab === 'packages' && (
        <div className="p-4 space-y-4">
          <div className="flex justify-between items-center">
            <div>
              <p className="font-semibold text-ink">Commercial AI Token Add-On Packages</p>
              <p className="text-xs text-ink-2">Standard token top-ups available to tenant administrators for instant checkout.</p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setShowGrantModal(true)} className="btn btn-primary btn-sm">
                + Grant Tokens to Tenant
              </button>
              <button onClick={() => setShowNewPack(true)} className="btn btn-sm">
                + New Package
              </button>
            </div>
          </div>

          <table className="fin-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Package Name</th>
                <th>Tokens Included</th>
                <th>Price</th>
                <th>Currency</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {packages.data?.map((p) => (
                <tr key={p.code}>
                  <td className="font-mono text-xs font-semibold">{p.code}</td>
                  <td className="font-medium text-ink">{p.name}</td>
                  <td className="tabular text-xs font-semibold text-accent">{Number(p.token_amount).toLocaleString()} tokens</td>
                  <td className="tabular text-xs font-semibold">${Number(p.price).toFixed(2)}</td>
                  <td className="font-mono text-xs uppercase">{p.currency}</td>
                  <td>
                    <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${p.is_active ? 'bg-success-soft text-success' : 'bg-subtle text-ink-3'}`}>
                      {p.is_active ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {showNewPack && (
            <div className="rounded-card border border-line bg-surface p-4 max-w-md space-y-3">
              <h3 className="text-sm font-semibold text-ink">Create Token Package</h3>
              <Input label="Package Code" value={packForm.code} onChange={(e) => setPackForm({ ...packForm, code: e.target.value.toUpperCase() })} placeholder="AI_PACK_2M" />
              <Input label="Display Name" value={packForm.name} onChange={(e) => setPackForm({ ...packForm, name: e.target.value })} placeholder="2,000,000 AI Tokens Enterprise" />
              <Input label="Token Amount" type="number" value={packForm.tokenAmount} onChange={(e) => setPackForm({ ...packForm, tokenAmount: Number(e.target.value) })} />
              <Input label="Price ($)" type="number" step="0.01" value={packForm.price} onChange={(e) => setPackForm({ ...packForm, price: Number(e.target.value) })} />
              <div className="flex gap-2">
                <button onClick={() => createPackage.mutate(undefined)} disabled={!packForm.code || !packForm.name} className="btn btn-primary btn-sm">
                  Save Package
                </button>
                <button onClick={() => setShowNewPack(false)} className="btn btn-sm">
                  Cancel
                </button>
              </div>
            </div>
          )}

          {showGrantModal && (
            <div className="rounded-card border border-accent bg-surface p-4 max-w-md space-y-3">
              <h3 className="text-sm font-semibold text-ink">Administrative AI Token Credit Grant</h3>
              <p className="text-xs text-ink-2">Credit will be immediately posted to the tenant balance and recorded in the append-only ledger.</p>
              <div>
                <label className="block text-[13px] font-medium text-ink">Select Tenant</label>
                <select
                  className="field mt-1 block w-full text-xs"
                  value={grantForm.tenantId}
                  onChange={(e) => setGrantForm({ ...grantForm, tenantId: e.target.value })}
                >
                  <option value="">Choose Tenant…</option>
                  {tenants.data?.map((t) => (
                    <option key={t.id} value={t.id}>{t.name} ({t.id.slice(0, 8)})</option>
                  ))}
                </select>
              </div>
              <Input
                label="Token Amount to Grant"
                type="number"
                value={grantForm.tokenAmount}
                onChange={(e) => setGrantForm({ ...grantForm, tokenAmount: Number(e.target.value) })}
              />
              <Input
                label="Transaction Reference"
                value={grantForm.reference}
                onChange={(e) => setGrantForm({ ...grantForm, reference: e.target.value })}
              />
              <Input
                label="Reason / Audit Note"
                value={grantForm.reason}
                onChange={(e) => setGrantForm({ ...grantForm, reason: e.target.value })}
              />
              <div className="flex gap-2">
                <button onClick={() => grantCredits.mutate(undefined)} disabled={!grantForm.tenantId} className="btn btn-primary btn-sm">
                  Confirm Credit Grant
                </button>
                <button onClick={() => setShowGrantModal(false)} className="btn btn-sm">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. LEDGER TRANSACTIONS */}
      {subTab === 'ledger' && (
        <div className="p-4 space-y-4">
          <div className="rounded-card border border-line bg-subtle p-3 text-[13px]">
            <p className="font-semibold text-ink">Append-Only AI Token Transaction Ledger</p>
            <p className="text-ink-2">Immutable double-entry record of all token grants, purchases, consumption deductions, and admin adjustments.</p>
          </div>

          <table className="fin-table">
            <thead>
              <tr>
                <th>Date & Time</th>
                <th>Tenant</th>
                <th>Type</th>
                <th>Amount</th>
                <th>Balance After</th>
                <th>Reference</th>
                <th>Authorized By</th>
              </tr>
            </thead>
            <tbody>
              {transactions.data?.map((tx) => (
                <tr key={tx.id}>
                  <td className="tabular text-xs text-ink-2">{tx.created_at?.slice(0, 19)}</td>
                  <td className="font-medium text-ink">{tx.tenant_name}</td>
                  <td>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      tx.type === 'GRANT' ? 'bg-success-soft text-success' :
                      tx.type === 'PURCHASE' ? 'bg-accent-soft text-accent' :
                      tx.type === 'CONSUMPTION' ? 'bg-negative-soft text-negative' : 'bg-line text-ink'
                    }`}>
                      {tx.type}
                    </span>
                  </td>
                  <td className={`tabular text-xs font-semibold ${tx.type === 'CONSUMPTION' ? 'text-negative' : 'text-success'}`}>
                    {tx.type === 'CONSUMPTION' ? '-' : '+'}{tx.token_amount.toLocaleString()}
                  </td>
                  <td className="tabular text-xs font-mono font-medium text-ink">{tx.balance_after.toLocaleString()}</td>
                  <td className="text-xs text-ink-2">{tx.reference || '—'}</td>
                  <td className="text-xs text-ink-3">{tx.performed_by}</td>
                </tr>
              ))}
              {transactions.data?.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center text-xs text-ink-3 py-4">No token transactions logged yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* 3. SUBSCRIPTION PRORATION */}
      {subTab === 'proration' && (
        <div className="p-4 space-y-4">
          <div className="rounded-card border border-line bg-subtle p-3 text-[13px]">
            <p className="font-semibold text-ink">Enterprise Mid-Cycle Subscription Proration Engine</p>
            <p className="text-ink-2">
              Calculates daily rate breakdown, unconsumed credit on existing plan, and net prorated charge or credit note for mid-cycle plan upgrades or downgrades.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-card border border-line bg-surface p-4 space-y-3">
              <h3 className="text-sm font-semibold text-ink">Plan Change Parameters</h3>
              <div>
                <label className="block text-[13px] font-medium text-ink">Select Tenant</label>
                <select
                  className="field mt-1 block w-full text-xs"
                  value={prorationTenantId}
                  onChange={(e) => setProrationTenantId(e.target.value)}
                >
                  <option value="">Choose Tenant…</option>
                  {tenants.data?.map((t) => (
                    <option key={t.id} value={t.id}>{t.name} {t.plan_name ? `(current: ${t.plan_name})` : ''}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[13px] font-medium text-ink">Target Subscription Plan</label>
                <select
                  className="field mt-1 block w-full text-xs"
                  value={prorationTargetPlan}
                  onChange={(e) => setProrationTargetPlan(e.target.value)}
                >
                  <option value="">Choose Plan…</option>
                  {plans.data?.map((p) => (
                    <option key={p.code} value={p.code}>{p.name}: {p.price} {p.currency} / {p.billing_period}</option>
                  ))}
                </select>
              </div>
              <button
                onClick={calculateProration}
                disabled={!prorationTenantId || !prorationTargetPlan || loadingPreview}
                className="btn btn-primary btn-sm"
              >
                {loadingPreview ? 'Calculating…' : 'Calculate Exact Proration'}
              </button>
              {previewError && <p className="text-xs text-negative">{previewError}</p>}
            </div>

            {previewResult && (
              <div className="rounded-card border border-accent bg-surface p-4 space-y-3">
                <h3 className="text-sm font-semibold text-ink">Proration statement</h3>
                <p className="text-xs text-ink-2">
                  Based on paid invoice {previewResult.paid_invoice.number} ({previewResult.paid_invoice.period_start} to {previewResult.paid_invoice.period_end}),
                  {' '}{money(previewResult.paid_invoice.subtotal)} before tax.
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-ink-3">Current plan</span>
                    <p className="font-semibold text-ink">{previewResult.current_plan.name} ({previewResult.current_plan.price} {previewResult.current_plan.currency})</p>
                  </div>
                  <div>
                    <span className="text-ink-3">Target plan</span>
                    <p className="font-semibold text-accent">{previewResult.target_plan.name} ({previewResult.target_plan.price} {previewResult.target_plan.currency})</p>
                  </div>
                  <div>
                    <span className="text-ink-3">Days remaining</span>
                    <p className="font-semibold text-ink">{previewResult.calculation.days_remaining} of {previewResult.calculation.days_in_period}</p>
                  </div>
                  <div>
                    <span className="text-ink-3">Unused on the current plan</span>
                    <p className="font-semibold text-ink tabular">{money(previewResult.calculation.unused_credit)}</p>
                  </div>
                  <div>
                    <span className="text-ink-3">Target plan for those days</span>
                    <p className="font-semibold text-ink tabular">{money(previewResult.calculation.new_plan_cost)}</p>
                  </div>
                  <div>
                    <span className="text-ink-3">{previewResult.document.kind === 'CREDIT_NOTE' ? 'Credit note, with tax' : 'Invoice, with tax'}</span>
                    <p className="text-base font-bold text-ink tabular">{previewResult.document.kind === 'NONE' ? 'Nothing to issue' : money(previewResult.document.total)}</p>
                  </div>
                </div>
                <div className="pt-2 border-t border-line">
                  <button onClick={() => applyProration.mutate(undefined)} className="btn btn-primary btn-sm w-full justify-center">
                    {previewResult.document.kind === 'INVOICE' ? `Change plan and issue invoice for ${money(previewResult.document.total)}`
                      : previewResult.document.kind === 'CREDIT_NOTE' ? `Change plan and issue credit note for ${money(previewResult.document.total)}`
                      : 'Change plan'}
                  </button>
                  <Problem error={applyProration.error} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Section>
  );
}
