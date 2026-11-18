'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Card, ConfirmDialog, EmptyState, ErrorState, Field, FormError, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { readFile } from '@/lib/files';

/** What each kind of source lets a customer choose per dataset. The keys match connection_datasets.source_config. */
const SOURCE_FIELDS: Record<string, { key: string; label: string; hint?: string }[]> = {
  sheets: [{ key: 'range', label: 'Sheet range', hint: 'For example Vendors!A1:F. The first row holds column names.' }, { key: 'key_column', label: 'Column that identifies a row', hint: 'Optional; used to recognise rows already imported' }],
  odata: [
    { key: 'entity_set', label: 'Entity set', hint: 'As listed by Test connection' }, { key: 'filter', label: 'Filter', hint: "Optional OData filter, for example CompanyCode eq '1000'" },
    { key: 'modified_field', label: 'Change date field', hint: 'Enables incremental sync' }, { key: 'id_field', label: 'Identifier field' },
  ],
  files: [{ key: 'key_column', label: 'Column that identifies a row', hint: 'Optional; used to recognise rows already imported' }],
};

function SettingInput({ spec, value, onChange }: { spec: any; value: string; onChange: (v: string) => void }) {
  if (spec.type === 'select') {
    return (
      <select className="field w-full" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose</option>
        {spec.choices.map((c: any) => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
    );
  }
  return <input className="field w-full" type={spec.type === 'date' ? 'date' : spec.type === 'url' ? 'url' : 'text'} value={value} onChange={(e) => onChange(e.target.value)} />;
}

function Settings({ connection, connector, onSaved }: { connection: any; connector: any; onSaved: () => void }) {
  const { entities } = useWorkspace();
  const [settings, setSettings] = useState<Record<string, string>>(connection.settings);
  const [name, setName] = useState(connection.name);
  const [entityId, setEntityId] = useState<string>(connection.entity_id ?? '');
  const save = useMutation({ mutationFn: () => api(`/connections/${connection.id}`, { method: 'PATCH', body: { name, settings, entityId: entityId || null } }), onSuccess: onSaved });
  const needsEntity = connection.datasets.some((d: any) => d.needs_entity);
  return (
    <form className="grid gap-3 p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Name"><input required className="field w-full" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      {needsEntity && (
        <Field label="Company for journals" hint="Journals and opening balances are posted to this company.">
          <select className="field w-full" value={entityId} onChange={(e) => setEntityId(e.target.value)}>
            <option value="">Choose</option>{entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </Field>
      )}
      {connector.settings_spec.map((s: any) => (
        <Field key={s.key} label={`${s.label}${s.required ? '' : ' (optional)'}`} hint={s.hint}>
          <SettingInput spec={s} value={settings[s.key] ?? ''} onChange={(v) => setSettings({ ...settings, [s.key]: v })} />
        </Field>
      ))}
      <div className="sm:col-span-2"><button className="btn btn-primary" disabled={save.isPending}>Save settings</button> <FormError error={save.error} /></div>
    </form>
  );
}

function Credentials({ connection, connector, onSaved }: { connection: any; connector: any; onSaved: () => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: Record<string, string>) => api(`/connections/${connection.id}/credentials`, { method: 'PUT', body: { values: body } }),
    onSuccess: () => { setValues({}); onSaved(); },
  });
  const signIn = useMutation<any, Error>({ mutationFn: () => api(`/connections/${connection.id}/oauth/start`, { method: 'POST', body: {} }), onSuccess: (r) => { window.location.href = r.url; } });
  if (!connector.credential_spec.length && !connector.oauth) return null;
  const entered = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()));
  return (
    <Card title="Credentials">
      <div className="space-y-3 p-4">
        <p className="text-[13px] text-ink-2">
          Stored encrypted and never shown again. {connection.credentials_updated_at ? `Last changed ${formatDate(connection.credentials_updated_at)}.` : 'Not set yet.'} To rotate, enter new values and save.
        </p>
        {connector.oauth && (
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn btn-primary" disabled={signIn.isPending || !connection.oauth_ready} onClick={() => signIn.mutate()}>Sign in with {connector.label}</button>
            {!connection.oauth_ready && <span className="text-[13px] text-ink-2">Enter a client ID and secret below first; the platform has no {connector.label} client configured.</span>}
            <FormError error={signIn.error} />
          </div>
        )}
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(entered); }}>
          {connector.credential_spec.map((s: any) => (
            <Field key={s.key} label={`${s.label} ${connection.credentials_set[s.key] ? '(set)' : '(not set)'}`} hint={s.hint}>
              <span className="flex gap-2">
                <input type="password" autoComplete="off" className="field w-full" placeholder={connection.credentials_set[s.key] ? 'Enter a new value to replace' : ''}
                  value={values[s.key] ?? ''} onChange={(e) => setValues({ ...values, [s.key]: e.target.value })} />
                {connection.credentials_set[s.key] && <button type="button" className="btn" onClick={() => save.mutate({ [s.key]: '' })}>Remove</button>}
              </span>
            </Field>
          ))}
          {connector.credential_spec.length > 0 && <div className="sm:col-span-2"><button className="btn btn-primary" disabled={!Object.keys(entered).length || save.isPending}>Save credentials</button></div>}
        </form>
        <FormError error={save.error} />
      </div>
    </Card>
  );
}

function FeedToken({ connection, onSaved }: { connection: any; onSaved: () => void }) {
  const { entity } = useWorkspace();
  const [issued, setIssued] = useState<any>(null);
  const issue = useMutation<any, Error>({ mutationFn: () => api(`/connections/${connection.id}/feed-token`, { method: 'POST', body: {} }), onSuccess: (r) => { setIssued(r); onSaved(); } });
  const url = issued?.url ?? connection.feed_url;
  const token = issued?.token ?? '<your token>';
  return (
    <Card title="Power BI feed">
      <div className="space-y-3 p-4 text-[13px]">
        <p className="text-ink-2">Power BI reads posted figures with a token. Only a hash of the token is kept: copy it when it is shown, and replace it if it is lost or leaves the team.</p>
        <button className="btn btn-primary" disabled={issue.isPending} onClick={() => issue.mutate()}>{connection.has_feed_token ? 'Replace token' : 'Create token'}</button>
        <FormError error={issue.error} />
        {issued && <p className="rounded-card bg-subtle p-3"><strong>Token, shown once:</strong> <code className="break-all">{issued.token}</code></p>}
        <p>Datasets: {connection.datasets.map((d: any) => <code key={d.code} className="me-2">{url}/{d.code.toLowerCase()}?entityId={entity.id}</code>)}</p>
        <p className="text-ink-2">Add <code>&amp;from=YYYY-MM-DD&amp;to=YYYY-MM-DD</code> to narrow the dates and <code>&amp;format=csv</code> for CSV. In Power BI, choose Get data, Blank query, Advanced editor:</p>
        <pre className="overflow-x-auto rounded-card bg-subtle p-3 text-[12px]">{`let
  Source = Json.Document(Web.Contents("${url}/general_ledger",
    [Query = [entityId = "${entity.id}"], Headers = [Authorization = "Bearer ${token}"]])),
  Table = Table.FromRecords(Source)
in
  Table`}</pre>
      </div>
    </Card>
  );
}

function Dataset({ connection, connector, dataset, frequencies, onSaved }: { connection: any; connector: any; dataset: any; frequencies: any[]; onSaved: () => void }) {
  const { entity, can } = useWorkspace();
  const manage = can('integrations.manage');
  const [form, setForm] = useState({
    isEnabled: dataset.is_enabled, frequencyCode: dataset.frequency_code, autoCommit: dataset.auto_commit,
    sourceConfig: dataset.source_config as Record<string, string>, fieldMap: { ...dataset.default_map, ...dataset.field_map } as Record<string, string>,
  });
  const [fields, setFields] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState('');
  const [result, setResult] = useState<any>(null);
  const save = useMutation({ mutationFn: () => api(`/connections/${connection.id}/datasets/${dataset.code}`, { method: 'PUT', body: form }), onSuccess: onSaved });
  const sync = useMutation<any, Error>({
    mutationFn: async () => {
      await save.mutateAsync();
      return api(`/connections/${connection.id}/datasets/${dataset.code}/sync`, { method: 'POST', body: mode ? { mode } : {} });
    },
    onSuccess: (r) => { setResult(r); onSaved(); },
  });
  const upload = useMutation<any, Error, boolean>({
    mutationFn: async (preview) => {
      if (!preview) await save.mutateAsync();
      return api(`/connections/${connection.id}/datasets/${dataset.code}/upload`, {
        method: 'POST', body: { fileName: file!.name, ...(await readFile(file!)), entityId: dataset.needs_entity ? (connection.entity_id ?? entity.id) : null, preview },
      });
    },
    onSuccess: (r, preview) => {
      if (preview) setFields(r.fields);
      else { setResult(r); onSaved(); }
    },
  });
  const uploads = connector.adapter === 'files' || (connector.adapter === 'tally' && connection.settings.mode === 'file');
  const scheduled = frequencies.filter((f) => connector.supports_schedule || !f.minutes);
  const sourceFields = SOURCE_FIELDS[connector.adapter] ?? [];
  const live = connection.status !== 'DISCONNECTED';
  return (
    <div className="rounded-card border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" checked={form.isEnabled} disabled={!manage} onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })} />
          {dataset.label} <span className="font-normal text-ink-2">into {dataset.target_label}</span>
        </label>
        <span className="text-[12px] text-ink-2">
          {dataset.last_success_at ? `Last successful sync ${formatDate(dataset.last_success_at)}` : 'Never synced'}
          {dataset.cursor_value ? `, changes after ${dataset.cursor_value}` : ''}{dataset.next_run_at ? `, next run ${formatDate(dataset.next_run_at)}` : ''}
        </span>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Field label="Schedule">
          <select className="field w-full" disabled={!manage} value={form.frequencyCode} onChange={(e) => setForm({ ...form, frequencyCode: e.target.value })}>
            {scheduled.map((f) => <option key={f.code} value={f.code}>{f.label}</option>)}
          </select>
        </Field>
        {dataset.target_code !== 'MARKET_PRICES' && (
          <label className="flex items-center gap-2 self-end pb-2 text-[13px]">
            <input type="checkbox" disabled={!manage} checked={form.autoCommit} onChange={(e) => setForm({ ...form, autoCommit: e.target.checked })} />
            {dataset.needs_entity ? 'Send for approval straight away' : 'Import straight away'}
          </label>
        )}
        {sourceFields.map((s) => (
          <Field key={s.key} label={s.label} hint={s.hint}>
            <input className="field w-full" disabled={!manage} value={form.sourceConfig[s.key] ?? ''} onChange={(e) => setForm({ ...form, sourceConfig: { ...form.sourceConfig, [s.key]: e.target.value } })} />
          </Field>
        ))}
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-[13px] font-medium">Field mapping</summary>
        <p className="mt-2 text-[12px] text-ink-2">Source field for each column. Use line.<em>field</em> for a journal line field, and =<em>value</em> for a fixed value.</p>
        <datalist id={`fields-${dataset.code}`}>{fields.map((f) => <option key={f} value={f} />)}</datalist>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {dataset.columns.map((col: string) => (
            <Field key={col} label={humanize(col)}>
              <input className="field w-full" list={`fields-${dataset.code}`} disabled={!manage} value={form.fieldMap[col] ?? ''} onChange={(e) => setForm({ ...form, fieldMap: { ...form.fieldMap, [col]: e.target.value } })} />
            </Field>
          ))}
        </div>
      </details>
      {manage && live && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <button className="btn" disabled={save.isPending} onClick={() => save.mutate()}>Save</button>
          {uploads ? (
            <>
              <input type="file" className="field" accept={connector.adapter === 'tally' ? '.xml' : '.csv,.xlsx'} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setFields([]); }} />
              <button className="btn" disabled={!file || upload.isPending} onClick={() => upload.mutate(true)}>Read columns</button>
              <button className="btn btn-primary" disabled={!file || upload.isPending} onClick={() => upload.mutate(false)}>Import file</button>
            </>
          ) : (
            <>
              {connector.supports_incremental && dataset.initial_done && (
                <select className="field" value={mode} onChange={(e) => setMode(e.target.value)} aria-label="What to read">
                  <option value="">Changes since last sync</option><option value="FULL">Everything again</option>
                </select>
              )}
              <button className="btn btn-primary" disabled={sync.isPending} onClick={() => sync.mutate()}>{dataset.initial_done ? 'Refresh now' : 'Run initial import'}</button>
            </>
          )}
        </div>
      )}
      <FormError error={save.error ?? sync.error ?? upload.error} />
      {fields.length > 0 && <p className="mt-2 text-[12px] text-ink-2">Columns found: {fields.join(', ')}</p>}
      {result && <RunSummary run={result} />}
    </div>
  );
}

function RunSummary({ run }: { run: any }) {
  return (
    <div className="mt-3 rounded-card bg-subtle p-3 text-[13px]">
      <p><StatusBadge status={run.status} /> {run.records_read} read, {run.records_new} new, {run.records_skipped} unchanged or already present, {run.records_changed ?? 0} changed at the source (never overwritten; reverse and re-import to correct), {run.records_failed} not imported.</p>
      <ul className="mt-2 space-y-0.5">{run.logs?.map((l: any) => <li key={l.seq} className={l.level === 'ERROR' ? 'text-negative' : l.level === 'WARN' ? 'text-warning' : 'text-ink-2'}>{l.message}</li>)}</ul>
    </div>
  );
}

function ValueMaps({ connection, onSaved }: { connection: any; onSaved: () => void }) {
  const { can } = useWorkspace();
  const columns = [...new Set(connection.datasets.flatMap((d: any) => d.columns as string[]))] as string[];
  const [form, setForm] = useState({ column: columns.includes('account_code') ? 'account_code' : columns[0] ?? '', source: '', target: '' });
  const add = useMutation({ mutationFn: () => api(`/connections/${connection.id}/value-maps`, { method: 'PUT', body: form }), onSuccess: () => { setForm({ ...form, source: '', target: '' }); onSaved(); } });
  const remove = useMutation({
    mutationFn: (m: any) => api(`/connections/${connection.id}/value-maps?column=${encodeURIComponent(m.column_name)}&source=${encodeURIComponent(m.source_value)}`, { method: 'DELETE' }), onSuccess: onSaved,
  });
  if (!columns.length) return null;
  return (
    <Card title="Value mapping">
      <p className="px-4 pt-3 text-[13px] text-ink-2">Translates the source system&apos;s values to yours, such as its account names to your account codes or its account types to your classifications.</p>
      {connection.value_maps.length ? (
        <div className="overflow-x-auto"><table className="fin-table">
          <thead><tr><th>Column</th><th>Source value</th><th>Becomes</th><th><span className="sr-only">Remove</span></th></tr></thead>
          <tbody>{connection.value_maps.map((m: any) => (
            <tr key={`${m.column_name}-${m.source_value}`}><td>{humanize(m.column_name)}</td><td>{m.source_value}</td><td>{m.target_value}</td>
              <td className="text-end">{can('integrations.manage') && <button className="text-negative hover:underline" onClick={() => remove.mutate(m)}>Remove</button>}</td></tr>
          ))}</tbody>
        </table></div>
      ) : <EmptyState title="No value mappings" />}
      {can('integrations.manage') && (
        <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <Field label="Column"><select className="field" value={form.column} onChange={(e) => setForm({ ...form, column: e.target.value })}>{columns.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}</select></Field>
          <Field label="Source value"><input required className="field" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} /></Field>
          <Field label="Becomes"><input required className="field" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} /></Field>
          <button className="btn" disabled={add.isPending}>Add</button>
          <FormError error={add.error} />
        </form>
      )}
    </Card>
  );
}

function Runs({ connection }: { connection: any }) {
  const { user } = useWorkspace();
  const [open, setOpen] = useState<string | null>(null);
  const detail = useQuery<any>({ queryKey: ['sync-run', open], queryFn: () => api(`/connections/runs/${open}`), enabled: Boolean(open) });
  return (
    <Card title="Sync log">
      {connection.runs.length ? (
        <div className="overflow-x-auto">
          <table className="fin-table">
            <thead><tr><th>Started</th><th>Dataset</th><th>How</th><th>Status</th><th className="num">Read</th><th className="num">New</th><th className="num">Unchanged</th><th className="num">Changed at source</th><th className="num">Failed</th><th>Reconciliation</th><th>Problem</th></tr></thead>
            <tbody>{connection.runs.map((r: any) => (
              <Fragment key={r.id}>
                <tr className="cursor-pointer hover:bg-subtle" onClick={() => setOpen(open === r.id ? null : r.id)}>
                  <td>{formatDate(r.started_at, user.locale, user.timeZone)}</td><td>{r.dataset_code ?? '—'}</td>
                  <td>{humanize(r.trigger_code)}{r.attempt > 1 ? `, attempt ${r.attempt}` : ''}{r.mode === 'INCREMENTAL' ? ', changes only' : ''}</td>
                  <td><StatusBadge status={r.status} />{r.next_retry_at && <span className="block text-[12px] text-ink-2">Retry {formatDate(r.next_retry_at, user.locale, user.timeZone)}</span>}</td>
                  <td className="num">{r.records_read}</td><td className="num">{r.records_new}</td><td className="num">{r.records_skipped}</td><td className={`num ${r.records_changed ? 'font-semibold text-warning' : ''}`}>{r.records_changed ?? 0}</td><td className="num">{r.records_failed}</td><td>{r.reconciliation_status ? <StatusBadge status={r.reconciliation_status} /> : '—'}</td>
                  <td className="max-w-72 truncate text-ink-2">{r.error ?? ''}</td>
                </tr>
                {open === r.id && (
                  <tr><td colSpan={9} className="bg-subtle">
                    {detail.data ? <ul className="space-y-0.5 text-[13px]">{detail.data.logs.map((l: any) => (
                      <li key={l.seq} className={l.level === 'ERROR' ? 'text-negative' : l.level === 'WARN' ? 'text-warning' : 'text-ink-2'}>{l.created_at.slice(11, 19)} {l.message}</li>
                    ))}</ul> : <Skeleton rows={3} />}
                  </td></tr>
                )}
              </Fragment>
            ))}</tbody>
          </table>
        </div>
      ) : <EmptyState title="Nothing has run yet" />}
    </Card>
  );
}

export function ConnectionPanel({ id, connector, frequencies }: { id: string; connector: any; frequencies: any[] }) {
  const { can, user } = useWorkspace();
  const focusKind = useSearchParams().get('kind');
  const client = useQueryClient();
  const query = useQuery<any>({ queryKey: ['connection', id], queryFn: () => api(`/connections/${id}`) });
  const refresh = () => {
    client.invalidateQueries({ queryKey: ['connection', id] });
    client.invalidateQueries({ queryKey: ['connections'] });
  };
  const test = useMutation<any, Error>({ mutationFn: () => api(`/connections/${id}/test`, { method: 'POST', body: {} }), onSuccess: refresh });
  const [confirm, setConfirm] = useState(false);
  const disconnect = useMutation({ mutationFn: () => api(`/connections/${id}/disconnect`, { method: 'POST', body: {} }), onSuccess: () => { setConfirm(false); refresh(); } });
  useEffect(() => test.reset(), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const c = query.data;
  if (query.error) return <Card><ErrorState error={query.error} onRetry={() => query.refetch()} /></Card>;
  if (!c) return <Card><Skeleton rows={8} /></Card>;
  const manage = can('integrations.manage');
  return (
    <div className="space-y-4">
      <Card title={c.name} actions={manage && c.status !== 'DISCONNECTED' && (
        <span className="flex gap-2">
          {connector.adapter !== 'feed' && <button className="btn" disabled={test.isPending} onClick={() => test.mutate()}>Test connection</button>}
          <button className="btn btn-danger" onClick={() => setConfirm(true)}>Disconnect</button>
        </span>
      )}>
        <div className="grid gap-2 p-4 text-[13px] sm:grid-cols-3">
          <p><span className="text-ink-2">Status</span><br /><StatusBadge status={c.status} /></p>
          <p><span className="text-ink-2">Last test</span><br />{c.last_test_at ? `${formatDate(c.last_test_at, user.locale, user.timeZone)}, ${c.last_test_ok ? 'passed' : 'failed'}` : 'Not tested'}</p>
          <p><span className="text-ink-2">Last successful sync</span><br />{c.last_success_at ? formatDate(c.last_success_at, user.locale, user.timeZone) : 'Never'}</p>
          {c.last_test_message && <p className={`sm:col-span-3 ${c.last_test_ok ? 'text-ink-2' : 'text-negative'}`}>{c.last_test_message}</p>}
          {test.data && <p className={`sm:col-span-3 ${test.data.ok ? 'text-positive' : 'text-negative'}`}>{test.data.message}</p>}
          {c.missing_settings.length > 0 && <p className="text-negative sm:col-span-3">Still to fill in: {c.missing_settings.join(', ')}.</p>}
          {c.status === 'DISCONNECTED' && <p className="sm:col-span-3">Disconnected {formatDate(c.disconnected_at, user.locale, user.timeZone)}. Enter credentials again to reconnect; history and imported data are kept.</p>}
        </div>
        <FormError error={test.error} />
      </Card>
      {(connector.settings_spec.length > 0 || c.datasets.some((d: any) => d.needs_entity)) && manage && (
        <Card title="Settings"><Settings key={c.id} connection={c} connector={connector} onSaved={refresh} /></Card>
      )}
      {manage && <Credentials connection={c} connector={connector} onSaved={refresh} />}
      {connector.adapter === 'feed' ? manage && <FeedToken connection={c} onSaved={refresh} /> : (
        <Card title="Datasets">
          <div className="space-y-3 p-4">
            {/* ?kind= (a menu entry such as General Ledger Import) shows that one dataset; the rest are a click away. */}
            {(focusKind && c.datasets.some((d: any) => d.code === focusKind) ? c.datasets.filter((d: any) => d.code === focusKind) : c.datasets).map((d: any) => <Dataset key={`${c.id}-${d.code}`} connection={c} connector={connector} dataset={d} frequencies={frequencies} onSaved={refresh} />)}
            {focusKind && c.datasets.length > 1 && c.datasets.some((d: any) => d.code === focusKind) && <a href={window.location.pathname} className="text-[12px] text-accent hover:underline">Show every dataset</a>}
          </div>
        </Card>
      )}
      {connector.adapter !== 'feed' && <ValueMaps connection={c} onSaved={refresh} />}
      <Runs connection={c} />
      {confirm && (
        <ConfirmDialog title={`Disconnect ${c.name}?`} confirmLabel="Disconnect" danger pending={disconnect.isPending} error={disconnect.error}
          onConfirm={() => disconnect.mutate()} onCancel={() => setConfirm(false)}>
          Scheduled syncs stop, retries are cancelled, and the stored credentials{connector.adapter === 'feed' ? ' and feed token' : ''} are deleted. Imported data and the sync log stay.
        </ConfirmDialog>
      )}
    </div>
  );
}
