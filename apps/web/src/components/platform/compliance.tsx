'use client';

import { useState } from 'react';
import { Input, Loading, Problem, Section, op, useAct, useData } from './shared';

export function ComplianceGovernance() {
  const [subTab, setSubTab] = useState<'exports' | 'deletions' | 'audit'>('exports');

  const exports = useData<any[]>('compliance-exports', '/compliance/exports');
  const deletions = useData<any[]>('compliance-deletions', '/compliance/deletion-requests');
  const auditLogs = useData<any[]>('compliance-audit', '/compliance/audit-log');
  const tenants = useData<any[]>('tenants', '/tenants');

  // Export State
  const [exportTenantId, setExportTenantId] = useState('');
  const [selectedManifest, setSelectedManifest] = useState<any>(null);
  const [loadingManifest, setLoadingManifest] = useState(false);

  const generateExport = useAct(async () => {
    if (!exportTenantId) return;
    await op(`/compliance/exports/${exportTenantId}`, 'POST', {});
    setExportTenantId('');
  });

  const viewManifest = async (jobId: string) => {
    setLoadingManifest(true);
    try {
      const res = await op(`/compliance/exports/${jobId}/manifest`, 'GET');
      setSelectedManifest(res);
    } catch (err: any) {
      alert(`Could not load manifest: ${err.message}`);
    } finally {
      setLoadingManifest(false);
    }
  };

  // Deletion Request Form
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [delForm, setDelForm] = useState({
    tenantId: '',
    reason: '',
    legalHold: false,
    retentionNotes: '',
  });

  const createDeletionRequest = useAct(async () => {
    await op('/compliance/deletion-requests', 'POST', delForm);
    setShowDeleteModal(false);
    setDelForm({ tenantId: '', reason: '', legalHold: false, retentionNotes: '' });
  });

  const suspendForErasure = useAct(async (requestId: string) => {
    if (!window.confirm('Suspend this organisation pending erasure? No data is deleted by this step.')) return;
    try {
      const r: any = await op(`/compliance/deletion-requests/${requestId}/suspend`, 'POST', {});
      const h = r.still_held;
      alert(`Organisation suspended. Nothing was deleted: ${h.companies} companies, ${h.journals} journals and ${h.users} users are still held. Erase each company with company deletion.`);
    } catch (err: any) {
      alert(`Cannot suspend: ${err.message}`);
    }
  });

  return (
    <Section title="GDPR, Compliance & Enterprise Tenant Data Governance">
      <div className="flex flex-wrap gap-2 border-b border-line p-3 bg-surface">
        {([
          ['exports', 'Tenant Data Export Archives (GDPR Article 20)'],
          ['deletions', 'Right-to-Be-Forgotten & Legal Holds'],
          ['audit', 'Compliance Audit Trail'],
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

      {/* 1. EXPORT ARCHIVES */}
      {subTab === 'exports' && (
        <div className="p-4 space-y-4">
          <div className="flex justify-between items-center">
            <div>
              <p className="font-semibold text-ink">Deterministic Tenant Data Export Engine</p>
              <p className="text-xs text-ink-2">
                Generates complete multi-entity data archives with cryptographic SHA-256 integrity checksums for audit and compliance fulfillment.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                className="field text-xs"
                value={exportTenantId}
                onChange={(e) => setExportTenantId(e.target.value)}
              >
                <option value="">Choose Tenant to Export…</option>
                {tenants.data?.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <button
                onClick={() => generateExport.mutate(undefined)}
                disabled={!exportTenantId}
                className="btn btn-primary btn-sm whitespace-nowrap"
              >
                + Generate Export Archive
              </button>
            </div>
          </div>

          <table className="fin-table">
            <thead>
              <tr>
                <th>Job ID</th>
                <th>Tenant</th>
                <th>Archive Size</th>
                <th>SHA-256 Checksum</th>
                <th>Generated Date</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {exports.data?.map((j) => (
                <tr key={j.id}>
                  <td className="font-mono text-xs font-semibold">{j.id?.slice(0, 8)}…</td>
                  <td className="font-medium text-ink">{j.tenant_name}</td>
                  <td className="tabular text-xs">{(Number(j.archive_size_bytes) / 1024).toFixed(1)} KB</td>
                  <td className="font-mono text-[11px] text-ink-2 max-w-xs truncate" title={j.checksum_sha256}>
                    {j.checksum_sha256}
                  </td>
                  <td className="tabular text-xs text-ink-3">{j.created_at?.slice(0, 19)}</td>
                  <td>
                    <span className="rounded bg-success-soft px-1.5 py-0.5 text-[11px] font-bold text-success">
                      {j.status}
                    </span>
                  </td>
                  <td>
                    <button onClick={() => viewManifest(j.id)} className="text-xs text-accent hover:underline">
                      View Manifest
                    </button>
                  </td>
                </tr>
              ))}
              {exports.data?.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center text-xs text-ink-3 py-4">No data export archives generated yet.</td>
                </tr>
              )}
            </tbody>
          </table>

          {selectedManifest && (
            <div className="rounded-card border border-accent bg-surface p-4 max-w-2xl space-y-3">
              <div className="flex justify-between items-center">
                <h3 className="text-sm font-semibold text-ink">Export Archive Manifest Details</h3>
                <button onClick={() => setSelectedManifest(null)} className="text-xs text-ink-3 hover:underline">Close</button>
              </div>
              <p className="text-xs text-ink-2">
                SHA-256 Integrity Verification: <span className="font-mono text-accent">{selectedManifest.checksum}</span>
              </p>
              <pre className="bg-subtle p-3 rounded text-[11px] font-mono h-64 overflow-y-auto border border-line">
                {JSON.stringify(selectedManifest.manifest, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* 2. DELETION REQUESTS & LEGAL HOLDS */}
      {subTab === 'deletions' && (
        <div className="p-4 space-y-4">
          <div className="flex justify-between items-center">
            <div>
              <p className="font-semibold text-ink">GDPR Right to Be Forgotten & Statutory Legal Retention Holds</p>
              <p className="text-xs text-ink-2">
                Automated workflow prevents accidental deletion of financial records subject to active statutory audit or regulatory legal holds.
              </p>
            </div>
            <button onClick={() => setShowDeleteModal(true)} className="btn btn-sm">
              + New Deletion Request
            </button>
          </div>

          <table className="fin-table">
            <thead>
              <tr>
                <th>Tenant</th>
                <th>Requested By</th>
                <th>Reason</th>
                <th>Legal Retention Hold</th>
                <th>Status</th>
                <th>Created</th>
                <th>Governance Action</th>
              </tr>
            </thead>
            <tbody>
              {deletions.data?.map((d) => (
                <tr key={d.id}>
                  <td className="font-medium text-ink">{d.tenant_name}</td>
                  <td className="text-xs font-mono text-ink-2">{d.requested_by}</td>
                  <td className="text-xs text-ink-2 max-w-xs truncate" title={d.reason}>{d.reason}</td>
                  <td>
                    {d.legal_hold ? (
                      <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-bold text-warning">
                        ⚖ LEGAL HOLD ACTIVE
                      </span>
                    ) : (
                      <span className="text-xs text-ink-3">No Hold</span>
                    )}
                  </td>
                  <td>
                    <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                      d.status === 'SUSPENDED' ? 'bg-negative-soft text-negative' :
                      d.status === 'APPROVED' ? 'bg-accent-soft text-accent' : 'bg-warning-soft text-warning'
                    }`}>
                      {d.status}
                    </span>
                  </td>
                  <td className="tabular text-xs text-ink-3">{d.created_at?.slice(0, 19)}</td>
                  <td>
                    {d.status === 'APPROVED' && (
                      <button
                        onClick={() => suspendForErasure.mutate(d.id)}
                        disabled={Boolean(d.legal_hold)}
                        className={`text-xs ${d.legal_hold ? 'text-ink-3 cursor-not-allowed' : 'text-negative hover:underline'}`}
                        title={d.legal_hold ? 'Blocked by an active legal hold' : 'Suspends the organisation; companies are erased with company deletion'}
                      >
                        {d.legal_hold ? 'Blocked by Hold' : 'Suspend for erasure'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {deletions.data?.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center text-xs text-ink-3 py-4">No deletion requests logged.</td>
                </tr>
              )}
            </tbody>
          </table>

          {showDeleteModal && (
            <div className="rounded-card border border-line bg-surface p-4 max-w-md space-y-3">
              <h3 className="text-sm font-semibold text-ink">Create Tenant Deletion Request</h3>
              <div>
                <label className="block text-[13px] font-medium text-ink">Target Tenant</label>
                <select
                  className="field mt-1 block w-full text-xs"
                  value={delForm.tenantId}
                  onChange={(e) => setDelForm({ ...delForm, tenantId: e.target.value })}
                >
                  <option value="">Select Tenant…</option>
                  {tenants.data?.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <Input
                label="Statutory Justification / GDPR Reason"
                value={delForm.reason}
                onChange={(e) => setDelForm({ ...delForm, reason: e.target.value })}
                placeholder="e.g. GDPR Article 17 Right to Erasure request"
              />
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="legalHold"
                  checked={delForm.legalHold}
                  onChange={(e) => setDelForm({ ...delForm, legalHold: e.target.checked })}
                />
                <label htmlFor="legalHold" className="text-xs font-medium text-ink">
                  Flag as Active Legal Hold (Blocks deletion until formal legal clearance)
                </label>
              </div>
              <Input
                label="Retention Notes"
                value={delForm.retentionNotes}
                onChange={(e) => setDelForm({ ...delForm, retentionNotes: e.target.value })}
                placeholder="e.g. Pending statutory tax audit for FY 2024-25"
              />
              <div className="flex gap-2">
                <button
                  onClick={() => createDeletionRequest.mutate(undefined)}
                  disabled={!delForm.tenantId || delForm.reason.length < 5}
                  className="btn btn-primary btn-sm"
                >
                  Submit Request
                </button>
                <button onClick={() => setShowDeleteModal(false)} className="btn btn-sm">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. COMPLIANCE AUDIT TRAIL */}
      {subTab === 'audit' && (
        <div className="p-4 space-y-4">
          <h3 className="text-sm font-semibold text-ink">Compliance & Governance Event Log</h3>
          <table className="fin-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Tenant</th>
                <th>Action</th>
                <th>Operator</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.data?.map((l) => (
                <tr key={l.id}>
                  <td className="tabular text-xs text-ink-3">{l.created_at?.slice(0, 19)}</td>
                  <td className="font-medium text-ink">{l.tenant_name || 'System'}</td>
                  <td><span className="font-mono text-xs font-semibold text-accent">{l.action}</span></td>
                  <td className="text-xs font-mono text-ink-2">{l.operator_id?.slice(0, 8)}</td>
                  <td className="text-xs text-ink-2 max-w-sm truncate">{l.details_json}</td>
                </tr>
              ))}
              {auditLogs.data?.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-center text-xs text-ink-3 py-4">No compliance events logged yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
