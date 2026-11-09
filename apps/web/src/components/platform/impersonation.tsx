'use client';

import { useState } from 'react';
import { Input, Loading, Problem, Section, op, useAct, useData } from './shared';

export function SupportImpersonation() {
  const sessions = useData<any[]>('impersonation-sessions', '/impersonation/sessions');
  const auditLogs = useData<any[]>('impersonation-audit', '/impersonation/audit');
  const tenants = useData<any[]>('tenants', '/tenants');

  const [showRequestModal, setShowRequestModal] = useState(false);
  const [requestForm, setRequestForm] = useState({
    tenantId: '',
    reason: '',
    durationMinutes: 30,
    scope: 'DIAGNOSTIC_SUPPORT',
  });

  const requestSession = useAct(async () => {
    await op('/impersonation/request', 'POST', requestForm);
    setShowRequestModal(false);
    setRequestForm({ tenantId: '', reason: '', durationMinutes: 30, scope: 'DIAGNOSTIC_SUPPORT' });
  });

  const revokeSession = useAct(async (id: string) => {
    await op(`/impersonation/${id}/revoke`, 'POST', {});
  });

  const startSession = async (id: string) => {
    try {
      await op(`/impersonation/${id}/start`, 'POST', {});
      window.open('/overview', '_blank');
    } catch (err: any) {
      alert(`Could not start impersonation session: ${err.message}`);
    }
  };

  return (
    <Section title="Regulated Support Impersonation & Diagnostic Access">
      <div className="p-4 space-y-4">
        <div className="rounded-card border border-line bg-subtle p-3 text-[13px] flex justify-between items-center">
          <div>
            <p className="font-semibold text-ink">Strictly Audited, Time-Limited Diagnostic Support Sessions</p>
            <p className="text-ink-2">
              Platform operators may request scoped read-only diagnostic sessions to inspect ledger anomalies or assist customers. All actions within the impersonated tenant workspace are immutably logged.
            </p>
          </div>
          <button onClick={() => setShowRequestModal(true)} className="btn btn-primary btn-sm whitespace-nowrap">
            + Request Impersonation Session
          </button>
        </div>

        {/* Active & Historical Sessions */}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-ink">Impersonation Sessions</h3>
          <table className="fin-table">
            <thead>
              <tr>
                <th>Tenant</th>
                <th>Operator</th>
                <th>Scope</th>
                <th>Reason</th>
                <th>Created</th>
                <th>Expires</th>
                <th>Status</th>
                <th>Diagnostic Action</th>
              </tr>
            </thead>
            <tbody>
              {sessions.data?.map((s) => (
                <tr key={s.id}>
                  <td className="font-medium text-ink">{s.tenant_name}</td>
                  <td className="text-xs text-ink-2">{s.operator_name}</td>
                  <td>
                    <span className="rounded bg-line px-1.5 py-0.5 text-[11px] font-mono uppercase">
                      {s.scope}
                    </span>
                  </td>
                  <td className="text-xs text-ink-2 max-w-xs truncate" title={s.reason}>
                    {s.reason}
                  </td>
                  <td className="tabular text-xs text-ink-3">{s.created_at?.slice(0, 19)}</td>
                  <td className="tabular text-xs text-ink-3">{s.expires_at?.slice(0, 19)}</td>
                  <td>
                    <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                      s.is_live ? 'bg-success-soft text-success' :
                      s.status === 'REVOKED' ? 'bg-negative-soft text-negative' : 'bg-subtle text-ink-3'
                    }`}>
                      {s.is_live ? 'ACTIVE' : s.status}
                    </span>
                  </td>
                  <td className="space-x-2">
                    {s.is_live ? (
                      <>
                        <button
                          onClick={() => startSession(s.id)}
                          className="btn btn-primary btn-sm text-xs"
                          title="Open tenant workspace in new tab under active diagnostic token"
                        >
                          Launch Workspace ↗
                        </button>
                        <button
                          onClick={() => revokeSession.mutate(s.id)}
                          className="text-xs text-negative hover:underline"
                        >
                          Revoke
                        </button>
                      </>
                    ) : (
                      <span className="text-xs text-ink-3">Session closed</span>
                    )}
                  </td>
                </tr>
              ))}
              {sessions.data?.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center text-xs text-ink-3 py-4">No impersonation sessions requested yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Request Modal */}
        {showRequestModal && (
          <div className="rounded-card border border-accent bg-surface p-4 max-w-lg space-y-3">
            <h3 className="text-sm font-semibold text-ink">Request Tenant Diagnostic Impersonation</h3>
            <p className="text-xs text-ink-2">
              All queries and inspections will be attributed to your Super Admin identity and tracked in compliance records.
            </p>
            <div>
              <label className="block text-[13px] font-medium text-ink">Target Tenant</label>
              <select
                className="field mt-1 block w-full text-xs"
                value={requestForm.tenantId}
                onChange={(e) => setRequestForm({ ...requestForm, tenantId: e.target.value })}
              >
                <option value="">Select Tenant…</option>
                {tenants.data?.map((t) => (
                  <option key={t.id} value={t.id}>{t.name} ({t.id.slice(0, 8)})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[13px] font-medium text-ink">Access Scope</label>
              <select
                className="field mt-1 block w-full text-xs"
                value={requestForm.scope}
                onChange={(e) => setRequestForm({ ...requestForm, scope: e.target.value })}
              >
                <option value="READ_ONLY">Read-Only Diagnostic (No ledger or billing mutations permitted)</option>
                <option value="DIAGNOSTIC_SUPPORT">Diagnostic Support (Allows troubleshooting assistance)</option>
              </select>
            </div>
            <Input
              label="Session Duration (Minutes, max 240)"
              type="number"
              value={requestForm.durationMinutes}
              onChange={(e) => setRequestForm({ ...requestForm, durationMinutes: Number(e.target.value) })}
            />
            <Input
              label="Mandatory Audit Justification / Reason"
              value={requestForm.reason}
              onChange={(e) => setRequestForm({ ...requestForm, reason: e.target.value })}
              placeholder="e.g. Investigation of reconcilation difference on invoice INV-9042"
            />
            <div className="flex gap-2">
              <button
                onClick={() => requestSession.mutate(undefined)}
                disabled={!requestForm.tenantId || requestForm.reason.length < 5}
                className="btn btn-primary btn-sm"
              >
                Authorize Session
              </button>
              <button onClick={() => setShowRequestModal(false)} className="btn btn-sm">
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Audit Log */}
        <div className="space-y-2 pt-4 border-t border-line">
          <h3 className="text-sm font-semibold text-ink">Impersonation Event Audit Log</h3>
          <table className="fin-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Operator</th>
                <th>Action</th>
                <th>Endpoint</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.data?.map((l) => (
                <tr key={l.id}>
                  <td className="tabular text-xs text-ink-3">{l.created_at?.slice(0, 19)}</td>
                  <td className="text-xs font-mono">{l.operator_id?.slice(0, 8)}</td>
                  <td><span className="font-mono text-xs font-semibold text-accent">{l.action}</span></td>
                  <td className="font-mono text-xs text-ink-2">{l.endpoint}</td>
                  <td className="text-xs text-ink-2 max-w-sm truncate">{l.details_json}</td>
                </tr>
              ))}
              {auditLogs.data?.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-center text-xs text-ink-3 py-4">No audit events logged yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Section>
  );
}
