'use client';

import { useState } from 'react';
import { Input, Section, op, useAct, useData } from './shared';

export function EmailAndDelivery() {
  const [subTab, setSubTab] = useState<'providers' | 'templates' | 'invitations' | 'logs'>('providers');

  const providers = useData<any[]>('email-providers', '/email/providers');
  const templates = useData<any[]>('email-templates', '/email/templates');
  const invitations = useData<any[]>('email-invitations', '/email/invitations');
  const logs = useData<any[]>('email-logs', '/email/logs');

  // Provider Form
  const [showNewProvider, setShowNewProvider] = useState(false);
  const [providerForm, setProviderForm] = useState({
    id: '',
    label: '',
    adapter: 'sendgrid' as string,
    host: '',
    port: 587,
    username: '',
    password: '',
    fromAddress: '',
    fromName: '',
    isEnabled: true,
    isDefault: false,
  });

  const saveProvider = useAct(async () => {
    await op('/email/providers', 'POST', providerForm);
    setShowNewProvider(false);
  });

  // Template Edit State
  const [editingTemplate, setEditingTemplate] = useState<any>(null);
  const updateTemplate = useAct(async () => {
    if (!editingTemplate) return;
    await op(`/email/templates/${editingTemplate.code}`, 'PATCH', {
      subject: editingTemplate.subject,
      htmlBody: editingTemplate.html_body,
    });
    setEditingTemplate(null);
  });

  // Test Email State
  const [testEmail, setTestEmail] = useState('');
  const [testTpl, setTestTpl] = useState('INVITATION');
  const [testProvider, setTestProvider] = useState('');
  const enabledProviders = (providers.data ?? []).filter((p) => p.is_enabled);
  const [testResult, setTestResult] = useState<any>(null);
  const [sendingTest, setSendingTest] = useState(false);

  const sendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testEmail) return;
    setSendingTest(true);
    setTestResult(null);
    try {
      const providerCode = testProvider || enabledProviders.find((p) => p.is_default)?.id || enabledProviders[0]?.id;
      if (!providerCode) {
        setTestResult({ ok: false, message: 'No email provider is enabled. Add and enable one first.' });
        return;
      }
      // The provider's own answer decides what is shown: a failed or refused send is never reported as delivered.
      const res = await op('/email/send-test', 'POST', { recipientEmail: testEmail, templateCode: testTpl, providerCode });
      setTestResult(res?.ok
        ? { ok: true, message: `The provider accepted the test email to ${testEmail} (status ${res.status}).` }
        : { ok: false, message: `Not sent: status ${res?.status ?? 'unknown'}${res?.detail ? ` — ${res.detail}` : ''}.` });
    } catch (err: any) {
      setTestResult({ ok: false, message: `Failed to send: ${err.message}` });
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <Section title="Email Infrastructure & Single-Use Invitation Delivery">
      <div className="flex flex-wrap gap-2 border-b border-line p-3 bg-surface">
        {([
          ['providers', 'Email Providers (SMTP / SES)'],
          ['templates', 'Email Templates'],
          ['invitations', 'Single-Use Tenant Invitations'],
          ['logs', 'Delivery Logs'],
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

      {/* 1. PROVIDERS */}
      {subTab === 'providers' && (
        <div className="p-4 space-y-4">
          <div className="flex justify-between items-center">
            <div>
              <p className="font-semibold text-ink">Enterprise Mail Dispatcher Adapters</p>
              <p className="text-xs text-ink-2">Configure the provider that sends transactional email. SendGrid and Resend send; the API key goes in the password field.</p>
            </div>
            <button onClick={() => setShowNewProvider(true)} className="btn btn-primary btn-sm">
              + Add Email Provider
            </button>
          </div>

          <table className="fin-table">
            <thead>
              <tr>
                <th>Provider ID</th>
                <th>Label</th>
                <th>Adapter</th>
                <th>Host & Port</th>
                <th>From Address</th>
                <th>Credentials</th>
                <th>Default</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {providers.data?.map((p) => (
                <tr key={p.id}>
                  <td className="font-mono text-xs font-semibold">{p.id}</td>
                  <td className="font-medium text-ink">{p.label}</td>
                  <td className="uppercase text-[11px] font-mono">{p.adapter}</td>
                  <td className="text-xs text-ink-2">{p.host ? `${p.host}:${p.port}` : '—'}</td>
                  <td className="text-xs">{p.from_name} &lt;{p.from_address}&gt;</td>
                  <td>
                    {p.has_password ? (
                      <span className="rounded bg-success-soft px-1.5 py-0.5 text-[11px] text-success font-medium">Sealed (AES-GCM)</span>
                    ) : (
                      <span className="text-ink-3 text-xs">None</span>
                    )}
                  </td>
                  <td>{p.is_default ? <span className="text-xs font-bold text-success">DEFAULT</span> : '—'}</td>
                  <td>
                    <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${p.is_enabled ? 'bg-success-soft text-success' : 'bg-subtle text-ink-3'}`}>
                      {p.is_enabled ? 'ENABLED' : 'DISABLED'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {showNewProvider && (
            <div className="rounded-card border border-line bg-surface p-4 max-w-lg space-y-3">
              <h3 className="text-sm font-semibold text-ink">Add Enterprise Mail Provider</h3>
              <Input label="Provider ID" value={providerForm.id} onChange={(e) => setProviderForm({ ...providerForm, id: e.target.value })} placeholder="smtp-sendgrid" />
              <Input label="Display Label" value={providerForm.label} onChange={(e) => setProviderForm({ ...providerForm, label: e.target.value })} placeholder="SendGrid Production Relay" />
              <div>
                <label className="block text-[13px] font-medium text-ink">Adapter Type</label>
                <select
                  className="field mt-1 block w-full text-xs"
                  value={providerForm.adapter}
                  onChange={(e) => setProviderForm({ ...providerForm, adapter: e.target.value as any })}
                >
                  <option value="smtp">SMTP relay (sending not available in this build)</option>
                  <option value="sendgrid">SendGrid API</option>
                  <option value="ses">Amazon SES (sending not available in this build)</option>
                  <option value="resend">Resend API</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <Input label="Host" value={providerForm.host} onChange={(e) => setProviderForm({ ...providerForm, host: e.target.value })} placeholder="smtp.sendgrid.net" />
                </div>
                <Input label="Port" type="number" value={providerForm.port} onChange={(e) => setProviderForm({ ...providerForm, port: Number(e.target.value) })} />
              </div>
              <Input label="Username / API Key Name" value={providerForm.username} onChange={(e) => setProviderForm({ ...providerForm, username: e.target.value })} />
              <Input label="Password / Secret Key" type="password" value={providerForm.password} onChange={(e) => setProviderForm({ ...providerForm, password: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <Input label="From Address" value={providerForm.fromAddress} onChange={(e) => setProviderForm({ ...providerForm, fromAddress: e.target.value })} />
                <Input label="From Display Name" value={providerForm.fromName} onChange={(e) => setProviderForm({ ...providerForm, fromName: e.target.value })} />
              </div>
              <div className="flex gap-2">
                <button onClick={() => saveProvider.mutate(undefined)} disabled={!providerForm.id || !providerForm.label} className="btn btn-primary btn-sm">
                  Save Provider
                </button>
                <button onClick={() => setShowNewProvider(false)} className="btn btn-sm">
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Test Dispatch Form */}
          <div className="rounded-card border border-line bg-surface p-4 max-w-md space-y-3 mt-4">
            <h3 className="text-sm font-semibold text-ink">Send Test Transactional Email</h3>
            <form onSubmit={sendTest} className="space-y-3">
              <Input label="Recipient Email" type="email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="cfo@company.com" required />
              <div>
                <label className="block text-[13px] font-medium text-ink">Provider
                  <select className="field mt-1 block w-full text-xs" value={testProvider} onChange={(e) => setTestProvider(e.target.value)}>
                    <option value="">Default enabled provider</option>
                    {enabledProviders.map((p) => (
                      <option key={p.id} value={p.id}>{p.label} ({p.adapter})</option>
                    ))}
                  </select>
                </label>
              </div>
              <div>
                <label className="block text-[13px] font-medium text-ink">Template</label>
                <select className="field mt-1 block w-full text-xs" value={testTpl} onChange={(e) => setTestTpl(e.target.value)}>
                  {templates.data?.map((t) => (
                    <option key={t.code} value={t.code}>{t.code} - {t.subject}</option>
                  ))}
                </select>
              </div>
              <button type="submit" disabled={sendingTest || !testEmail} className="btn btn-primary btn-sm">
                {sendingTest ? 'Sending…' : 'Dispatch Test Email'}
              </button>
              {testResult && (
                <p className={`text-xs p-2 rounded ${testResult.ok ? 'bg-success-soft text-success' : 'bg-negative-soft text-negative'}`}>
                  {testResult.message}
                </p>
              )}
            </form>
          </div>
        </div>
      )}

      {/* 2. TEMPLATES */}
      {subTab === 'templates' && (
        <div className="p-4 space-y-4">
          <p className="text-xs text-ink-2">Manage HTML layouts and subject lines for automated notifications and invitations.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {templates.data?.map((t) => (
              <div key={t.code} className="rounded-card border border-line bg-surface p-4 space-y-2">
                <div className="flex justify-between items-center">
                  <h4 className="font-semibold text-sm font-mono text-accent">{t.code}</h4>
                  <button onClick={() => setEditingTemplate(t)} className="text-xs text-accent hover:underline">
                    Edit
                  </button>
                </div>
                <p className="text-xs font-medium text-ink">{t.subject}</p>
                <div className="text-[11px] text-ink-3">
                  Variables: <span className="font-mono text-ink-2">{t.variables_json}</span>
                </div>
              </div>
            ))}
          </div>

          {editingTemplate && (
            <div className="rounded-card border border-accent bg-surface p-4 max-w-2xl space-y-3">
              <h3 className="text-sm font-semibold text-ink">Edit Template: {editingTemplate.code}</h3>
              <Input
                label="Subject Line"
                value={editingTemplate.subject}
                onChange={(e) => setEditingTemplate({ ...editingTemplate, subject: e.target.value })}
              />
              <div>
                <label className="block text-[13px] font-medium text-ink">HTML Body</label>
                <textarea
                  className="field mt-1 block w-full h-44 text-xs font-mono"
                  value={editingTemplate.html_body}
                  onChange={(e) => setEditingTemplate({ ...editingTemplate, html_body: e.target.value })}
                />
              </div>
              <div className="flex gap-2">
                <button onClick={() => updateTemplate.mutate(undefined)} className="btn btn-primary btn-sm">
                  Save Template
                </button>
                <button onClick={() => setEditingTemplate(null)} className="btn btn-sm">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. INVITATIONS */}
      {subTab === 'invitations' && (
        <div className="p-4 space-y-4">
          <div className="rounded-card border border-line bg-subtle p-3 text-[13px]">
            <p className="font-semibold text-ink">Single-Use Secure Tenant Invitations</p>
            <p className="text-ink-2">Cryptographically hashed, single-use token invitations issued to organisation administrators and users.</p>
          </div>

          <table className="fin-table">
            <thead>
              <tr>
                <th>Invitee Name</th>
                <th>Invitee Email</th>
                <th>Tenant</th>
                <th>Created</th>
                <th>Expires</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {invitations.data?.map((i) => (
                <tr key={i.id}>
                  <td className="font-medium text-ink">{i.name}</td>
                  <td className="text-xs text-ink-2 font-mono">{i.email}</td>
                  <td className="text-xs">{i.tenant_name}</td>
                  <td className="tabular text-xs text-ink-3">{i.created_at?.slice(0, 19)}</td>
                  <td className="tabular text-xs text-ink-3">{i.expires_at?.slice(0, 19)}</td>
                  <td>
                    <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                      i.status === 'ACCEPTED' ? 'bg-success-soft text-success' :
                      i.status === 'EXPIRED' ? 'bg-negative-soft text-negative' : 'bg-accent-soft text-accent'
                    }`}>
                      {i.status}
                    </span>
                  </td>
                </tr>
              ))}
              {invitations.data?.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center text-xs text-ink-3 py-4">No invitations tracked yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* 4. DELIVERY LOGS */}
      {subTab === 'logs' && (
        <div className="p-4 space-y-4">
          <h3 className="text-sm font-semibold text-ink">Transactional Email Delivery Logs</h3>
          <table className="fin-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Recipient</th>
                <th>Template</th>
                <th>Subject</th>
                <th>Provider</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {logs.data?.map((l) => (
                <tr key={l.id}>
                  <td className="tabular text-xs text-ink-3">{l.sent_at?.slice(0, 19)}</td>
                  <td className="font-mono text-xs text-ink">{l.recipient_email}</td>
                  <td><span className="font-mono text-[11px] bg-line px-1.5 py-0.5 rounded">{l.template_code}</span></td>
                  <td className="text-xs text-ink-2 max-w-xs truncate">{l.subject}</td>
                  <td className="text-xs font-mono">{l.provider_code}</td>
                  <td>
                    <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                      l.status === 'SENT' ? 'bg-success-soft text-success' :
                      l.status === 'FAILED' ? 'bg-negative-soft text-negative' : 'bg-warning-soft text-warning'
                    }`}>
                      {l.status}
                    </span>
                  </td>
                </tr>
              ))}
              {logs.data?.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center text-xs text-ink-3 py-4">No delivery logs recorded yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
