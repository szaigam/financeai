'use client';

import { useState } from 'react';
import { Input, Loading, Nothing, op, Problem, Section, useAct, useData } from './shared';

const REASON: Record<string, string> = {
  PLAN: 'Not in the plan', RELEASE: 'Not released', DEPENDENCY: 'Needs a closed module', OVERRIDE: 'Switched off for this organisation',
};

/** Registry of modules, capabilities and add-ons. Everything here is read by the platform gate on the next request. */
export function EntitlementRegistry() {
  const { data, error, isPending } = useData<any>('registry', '/entitlements/registry');
  const [view, setView] = useState<'modules' | 'capabilities' | 'add-ons'>('capabilities');
  if (error) return <Problem error={error} />;
  if (isPending || !data) return <Loading />;
  return (
    <>
      <div className="mb-4">
        <h1 className="text-[22px] font-bold tracking-tight text-slate-900">Modules, capabilities & add-ons</h1>
        <p className="mt-0.5 text-[13px] text-slate-600">What each plan and add-on gives. The API enforces it: a closed capability is refused at its endpoints, not just hidden.</p>
      </div>
      <div role="tablist" aria-label="Registry" className="mb-4 inline-flex rounded-[10px] border border-slate-200 bg-white p-1">
        {(['capabilities', 'modules', 'add-ons'] as const).map((v) => (
          <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
            className={`rounded-[7px] px-3 py-1.5 text-[13px] font-medium capitalize ${view === v ? 'bg-[#2563eb] text-white' : 'text-slate-600 hover:text-slate-900'}`}>{v}</button>
        ))}
      </div>
      {view === 'capabilities' && <CapabilityMatrix data={data} />}
      {view === 'modules' && <ModuleRegistry data={data} />}
      {view === 'add-ons' && <AddOns data={data} />}
    </>
  );
}

function CapabilityMatrix({ data }: { data: any }) {
  const [draft, setDraft] = useState<Record<string, Set<string>>>(() => Object.fromEntries(
    data.plans.map((p: any) => [p.code, new Set(data.capabilities.filter((c: any) => c.plans.includes(p.code)).map((c: any) => c.code))]),
  ));
  const save = useAct((plan: string) => op(`/plans/${plan}/capabilities`, 'PUT', { capabilities: [...draft[plan]] }));
  const toggle = (plan: string, code: string) => setDraft((d) => {
    const next = new Set(d[plan]);
    if (next.has(code)) next.delete(code); else next.add(code);
    return { ...d, [plan]: next };
  });
  const changed = (plan: string) => {
    const saved = data.capabilities.filter((c: any) => c.plans.includes(plan)).map((c: any) => c.code).sort().join();
    return [...draft[plan]].sort().join() !== saved;
  };
  const moduleLabel = (code: string) => data.modules.find((m: any) => m.code === code)?.label ?? code;
  return (
    <Section title="Capabilities by plan" actions={<span className="text-[12px] text-slate-500">A capability also needs its module in the plan.</span>}>
      <Problem error={save.error} />
      <div className="overflow-x-auto">
        <table className="fin-table">
          <thead>
            <tr>
              <th>Capability</th><th>Module</th><th>API paths</th>
              {data.plans.map((p: any) => <th key={p.code} className="text-center">{p.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.capabilities.map((c: any) => (
              <tr key={c.code}>
                <td><span className="font-medium">{c.label}</span><span className="block text-[11.5px] text-slate-500">{c.code} · {data.release_states.find((s: any) => s.code === c.release_state_code)?.label}</span></td>
                <td>{moduleLabel(c.module_code)}</td>
                <td className="font-mono text-[11px] text-slate-500">{c.rules.map((r: any) => `${r.http_method} ${r.path_pattern}`).join('\n')}</td>
                {data.plans.map((p: any) => (
                  <td key={p.code} className="text-center">
                    <input type="checkbox" aria-label={`${c.label} in ${p.name}`} checked={draft[p.code].has(c.code)} onChange={() => toggle(p.code, c.code)} />
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <td colSpan={3} className="text-[12px] text-slate-500">Saving replaces the plan's capabilities; organisations on the plan get the change on their next request.</td>
              {data.plans.map((p: any) => (
                <td key={p.code} className="text-center">
                  <button className="btn h-8 px-2.5 text-[12px]" disabled={!changed(p.code) || save.isPending} onClick={() => save.mutate(p.code)}>Save</button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function ModuleRow({ m, data }: { m: any; data: any }) {
  const [state, setState] = useState(m.release_state_code);
  const [version, setVersion] = useState(m.version);
  const [deps, setDeps] = useState<string>(m.depends_on.join(', '));
  const save = useAct(() => op(`/modules/${m.code}`, 'PATCH', { releaseStateCode: state, version }));
  const saveDeps = useAct(() => op(`/modules/${m.code}/dependencies`, 'PUT', { dependsOn: deps.split(',').map((d) => d.trim()).filter(Boolean) }));
  return (
    <tr>
      <td><span className={m.parent_code ? '' : 'font-semibold'}>{m.label}</span><span className="block text-[11.5px] text-slate-500">{m.code}{m.route ? ` · ${m.route}` : ' · no screen'}</span></td>
      <td>
        <select aria-label={`Release state of ${m.label}`} className="field h-8" value={state} onChange={(e) => setState(e.target.value)}>
          {data.release_states.map((s: any) => <option key={s.code} value={s.code}>{s.label}</option>)}
        </select>
      </td>
      <td><input aria-label={`Version of ${m.label}`} className="field h-8 w-20" value={version} onChange={(e) => setVersion(e.target.value)} /></td>
      <td><input aria-label={`Dependencies of ${m.label}`} className="field h-8 w-56" placeholder="module codes, comma separated" value={deps} onChange={(e) => setDeps(e.target.value)} /></td>
      <td className="whitespace-nowrap">
        <button className="btn h-8 px-2.5 text-[12px]" disabled={save.isPending || (state === m.release_state_code && version === m.version)} onClick={() => save.mutate(undefined)}>Save</button>
        <button className="btn ms-1 h-8 px-2.5 text-[12px]" disabled={saveDeps.isPending || deps === m.depends_on.join(', ')} onClick={() => saveDeps.mutate(undefined)}>Save dependencies</button>
        {(save.error || saveDeps.error) && <span role="alert" className="block text-[11.5px] text-rose-700">{((save.error ?? saveDeps.error) as Error).message}</span>}
      </td>
    </tr>
  );
}

function ModuleRegistry({ data }: { data: any }) {
  const [q, setQ] = useState('');
  const shown = data.modules.filter((m: any) => !q || `${m.label} ${m.code}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Section title={`Module registry (${data.modules.length})`} actions={<input aria-label="Find a module" className="field h-8 w-56" placeholder="Find a module" value={q} onChange={(e) => setQ(e.target.value)} />}>
      <p className="px-5 pt-3 text-[12px] text-slate-500">Only {data.release_states.filter((s: any) => s.is_customer_available).map((s: any) => s.label.toLowerCase()).join(' and ')} modules reach customers. A module without a screen cannot be released.</p>
      <div className="max-h-[640px] overflow-auto">
        <table className="fin-table">
          <thead><tr><th>Module</th><th>Release state</th><th>Version</th><th>Depends on</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{shown.map((m: any) => <ModuleRow key={m.code} m={m} data={data} />)}</tbody>
        </table>
      </div>
    </Section>
  );
}

function AddOns({ data }: { data: any }) {
  const blank = { code: '', name: '', description: '', price: '', currency: '', billingPeriod: '', kind: 'LIMIT', target: '', quantity: '1' };
  const [form, setForm] = useState(blank);
  const [grants, setGrants] = useState<{ kind: string; target: string; quantity: number | null }[]>([]);
  const create = useAct(() => op('/add-ons', 'POST', {
    code: form.code, name: form.name, description: form.description, price: form.price || null, currency: form.currency || null, billingPeriod: form.billingPeriod || null, grants,
  }));
  const toggle = useAct((a: any) => op(`/add-ons/${a.code}`, 'PATCH', { isActive: !a.is_active }));
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const targets = form.kind === 'LIMIT' ? data.limit_kinds.map((l: any) => [l.code, l.label])
    : form.kind === 'MODULE' ? data.modules.filter((m: any) => m.parent_code).map((m: any) => [m.code, m.label])
      : data.capabilities.map((c: any) => [c.code, c.label]);
  const describe = (g: any) => {
    if (g.grant_kind === 'LIMIT') return `+${g.quantity} ${data.limit_kinds.find((l: any) => l.code === g.target_code)?.label ?? g.target_code} per unit`;
    const list = g.grant_kind === 'MODULE' ? data.modules : data.capabilities;
    return `Opens ${list.find((x: any) => x.code === g.target_code)?.label ?? g.target_code}`;
  };
  return (
    <>
      <Section title="Add-ons">
        {!data.add_ons.length ? <Nothing title="No add-ons yet">Create one below. Prices are yours to set; none are assumed.</Nothing> : (
          <table className="fin-table">
            <thead><tr><th>Add-on</th><th>Gives per unit</th><th className="num">Price</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{data.add_ons.map((a: any) => (
              <tr key={a.code}>
                <td><span className="font-medium">{a.name}</span><span className="block text-[11.5px] text-slate-500">{a.code} · {a.description}</span></td>
                <td>{a.grants.map((g: any) => <span key={`${g.grant_kind}${g.target_code}`} className="block">{describe(g)}</span>)}</td>
                <td className="num">{a.price ? `${a.price} ${a.currency}${a.billing_period ? ` / ${a.billing_period.toLowerCase()}` : ''}` : 'Not priced'}</td>
                <td>{a.is_active ? 'Active' : 'Switched off'}</td>
                <td><button className="btn h-8 px-2.5 text-[12px]" onClick={() => toggle.mutate(a)}>{a.is_active ? 'Switch off' : 'Switch on'}</button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
        <Problem error={toggle.error} />
      </Section>
      <Section title="New add-on">
        <form className="grid gap-3 p-5 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); create.mutate(undefined, { onSuccess: () => { setForm(blank); setGrants([]); } }); }}>
          <Input label="Code" required value={form.code} onChange={set('code')} placeholder="EXTRA_COMPANIES" />
          <Input label="Name" required value={form.name} onChange={set('name')} />
          <Input label="Description" required value={form.description} onChange={set('description')} />
          <Input label="Price (optional)" value={form.price} onChange={set('price')} inputMode="decimal" />
          <Input label="Currency" value={form.currency} onChange={set('currency')} maxLength={3} placeholder="INR" />
          <label className="block text-[13px] font-medium text-slate-800">Billing period
            <select className="field mt-1 block w-full" value={form.billingPeriod} onChange={set('billingPeriod')}>
              <option value="">Not set</option><option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="ANNUAL">Annual</option><option value="ONE_TIME">One time</option>
            </select>
          </label>
          <fieldset className="rounded-xl border border-slate-200 p-3 md:col-span-3">
            <legend className="px-1 text-[13px] font-semibold">What one unit gives</legend>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-[13px]">Kind
                <select className="field mt-1 block" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value, target: '' })}>
                  <option value="LIMIT">More of a limit</option><option value="MODULE">Open a module</option><option value="CAPABILITY">Open a capability</option>
                </select>
              </label>
              <label className="text-[13px]">Target
                <select className="field mt-1 block" value={form.target} onChange={set('target')}>
                  <option value="">Choose</option>{targets.map(([c, l]: string[]) => <option key={c} value={c}>{l}</option>)}
                </select>
              </label>
              {form.kind === 'LIMIT' && <label className="text-[13px]">Quantity<input className="field mt-1 block w-24" inputMode="numeric" value={form.quantity} onChange={set('quantity')} /></label>}
              <button type="button" className="btn" disabled={!form.target} onClick={() => setGrants([...grants, { kind: form.kind, target: form.target, quantity: form.kind === 'LIMIT' ? Number(form.quantity) : null }])}>Add grant</button>
            </div>
            <ul className="mt-2 text-[13px]">{grants.map((g, i) => (
              <li key={i} className="flex items-center gap-2">{describe({ grant_kind: g.kind, target_code: g.target, quantity: g.quantity })}
                <button type="button" className="text-[12px] text-rose-700 hover:underline" onClick={() => setGrants(grants.filter((_, j) => j !== i))}>Remove</button></li>
            ))}</ul>
          </fieldset>
          <div className="md:col-span-3"><button className="btn btn-primary" disabled={!grants.length || create.isPending}>Create add-on</button></div>
        </form>
        <Problem error={create.error} />
      </Section>
    </>
  );
}

/** This month's metered use across every organisation. Counts only; no organisation's records are read. */
export function PlatformUsage() {
  const { data, error, isPending } = useData<any>('usage', '/usage');
  if (error) return <Problem error={error} />;
  if (isPending || !data) return <Loading />;
  return (
    <>
      <div className="mb-4">
        <h1 className="text-[22px] font-bold tracking-tight text-slate-900">Usage metering</h1>
        <p className="mt-0.5 text-[13px] text-slate-600">Use in {data.month}, by meter, with the organisations using most. Limits and add-ons are on each organisation's page.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {data.meters.map((m: any) => (
          <Section key={m.code} title={`${m.label}: ${m.total.toLocaleString()} ${m.unit}`}>
            {!m.tenants.length ? <Nothing title="No use this month" /> : (
              <table className="fin-table">
                <thead><tr><th>Organisation</th><th className="num">{m.unit}</th><th className="num">Share</th></tr></thead>
                <tbody>{m.tenants.map((t: any) => (
                  <tr key={t.tenant_id}><td>{t.name}</td><td className="num">{t.quantity.toLocaleString()}</td><td className="num">{m.total ? `${((t.quantity / m.total) * 100).toFixed(1)}%` : '—'}</td></tr>
                ))}</tbody>
              </table>
            )}
          </Section>
        ))}
      </div>
    </>
  );
}

/** One organisation's effective access, its add-ons and capability overrides, from the same answer the gate uses. */
export function TenantEntitlements({ id }: { id: string }) {
  const { data, error } = useData<any>(`entitlements-${id}`, `/tenants/${id}/entitlements`);
  const registry = useData<any>('registry', '/entitlements/registry');
  const [addOn, setAddOn] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [endsOn, setEndsOn] = useState('');
  const assign = useAct(() => op(`/tenants/${id}/add-ons`, 'POST', { addOnCode: addOn, quantity: Number(quantity), endsOn: endsOn || null }));
  const end = useAct((assignment: string) => op(`/tenants/${id}/add-ons/${assignment}/end`, 'POST', {}));
  const override = useAct(({ code, enabled }: { code: string; enabled: boolean | null }) => {
    const reason = window.prompt('Reason for the change (kept in the audit log)');
    if (!reason) return Promise.resolve();
    return op(`/tenants/${id}/capabilities/${code}`, 'PUT', { enabled, reason });
  });
  if (error) return <Problem error={error} />;
  if (!data) return <Loading />;
  const closedModules = data.modules.filter((m: any) => !m.open && m.parent);
  return (
    <>
      <Section title="Limits: plan, add-ons and use">
        <table className="fin-table">
          <thead><tr><th>Limit</th><th className="num">Plan</th><th className="num">Add-ons</th><th className="num">Allowed</th><th className="num">Used</th></tr></thead>
          <tbody>{data.limits.map((l: any) => (
            <tr key={l.code}><td>{l.label}</td><td className="num">{l.plan ?? 'Unlimited'}</td><td className="num">{l.add_ons ? `+${l.add_ons}` : '—'}</td>
              <td className="num font-semibold">{l.effective ?? 'Unlimited'}</td><td className={`num ${l.effective !== null && l.used >= l.effective ? 'font-semibold text-rose-700' : ''}`}>{l.used}</td></tr>
          ))}</tbody>
        </table>
      </Section>
      <Section title="Add-ons held">
        {!data.add_ons.length ? <Nothing title="No add-ons" /> : (
          <table className="fin-table">
            <thead><tr><th>Add-on</th><th className="num">Units</th><th>From</th><th>Until</th><th>Status</th><th>By</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{data.add_ons.map((a: any) => (
              <tr key={a.id}><td>{a.name}</td><td className="num">{a.quantity}</td><td>{String(a.starts_on).slice(0, 10)}</td><td>{a.ends_on ? String(a.ends_on).slice(0, 10) : 'Open-ended'}</td>
                <td>{a.status === 'ACTIVE' ? 'Active' : 'Ended'}</td><td>{a.created_by}</td>
                <td>{a.status === 'ACTIVE' && <button className="btn h-8 px-2.5 text-[12px]" onClick={() => window.confirm(`End ${a.name}? What it gives stops now; nothing already created is deleted.`) && end.mutate(a.id)}>End</button>}</td></tr>
            ))}</tbody>
          </table>
        )}
        <form className="flex flex-wrap items-end gap-2 border-t border-slate-100 p-4" onSubmit={(e) => { e.preventDefault(); assign.mutate(undefined); }}>
          <label className="text-[13px]">Add-on
            <select className="field mt-1 block" required value={addOn} onChange={(e) => setAddOn(e.target.value)}>
              <option value="">Choose</option>{registry.data?.add_ons.filter((a: any) => a.is_active).map((a: any) => <option key={a.code} value={a.code}>{a.name}</option>)}
            </select>
          </label>
          <label className="text-[13px]">Units<input className="field mt-1 block w-20" inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
          <label className="text-[13px]">Until (optional)<input type="date" className="field mt-1 block" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} /></label>
          <button className="btn btn-primary" disabled={!addOn || assign.isPending}>Assign</button>
        </form>
        <Problem error={assign.error ?? end.error} />
      </Section>
      <Section title="Capabilities">
        <table className="fin-table">
          <thead><tr><th>Capability</th><th>Access</th><th><span className="sr-only">Override</span></th></tr></thead>
          <tbody>{data.capabilities.map((c: any) => (
            <tr key={c.code}>
              <td>{c.label}<span className="block text-[11.5px] text-slate-500">{c.code}</span></td>
              <td className={c.open ? 'text-emerald-700' : 'text-rose-700'}>{c.open ? 'Open' : REASON[c.reason] ?? 'Closed'}</td>
              <td className="whitespace-nowrap">
                <button className="btn h-8 px-2 text-[12px]" onClick={() => override.mutate({ code: c.code, enabled: true })}>Allow</button>
                <button className="btn ms-1 h-8 px-2 text-[12px]" onClick={() => override.mutate({ code: c.code, enabled: false })}>Block</button>
                <button className="btn ms-1 h-8 px-2 text-[12px]" onClick={() => override.mutate({ code: c.code, enabled: null })}>Follow plan</button>
              </td>
            </tr>
          ))}</tbody>
        </table>
        <Problem error={override.error} />
      </Section>
      {closedModules.length > 0 && (
        <Section title={`Closed modules (${closedModules.length})`}>
          <ul className="grid gap-1 p-4 text-[13px] md:grid-cols-2">{closedModules.map((m: any) => <li key={m.code}>{m.label} <span className="text-slate-500">· {REASON[m.reason] ?? m.reason}</span></li>)}</ul>
        </Section>
      )}
    </>
  );
}
