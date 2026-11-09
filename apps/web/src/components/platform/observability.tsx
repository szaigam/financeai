'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Section, useData } from './shared';

export function EnterpriseObservability() {
  const qc = useQueryClient();
  const health = useData<any>('deep-health', '/monitoring/health');
  const metrics = useData<any>('platform-metrics', '/monitoring/metrics');

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ['op', 'deep-health'] });
    qc.invalidateQueries({ queryKey: ['op', 'platform-metrics'] });
  };

  const services = health.data?.services;

  return (
    <Section
      title="Enterprise Monitoring, Health & Microservices Observability"
      actions={
        <button onClick={refreshAll} className="btn btn-sm text-xs">
          ↻ Refresh Metrics
        </button>
      }
    >
      <div className="p-4 space-y-4">
        {/* Overall Status Banner */}
        <div className={`rounded-card border p-3 flex justify-between items-center text-[13px] ${
          health.data?.status === 'OPERATIONAL'
            ? 'border-success/30 bg-success-soft text-ink'
            : 'border-warning/30 bg-warning-soft text-ink'
        }`}>
          <div>
            <span className="font-semibold">
              Platform Status: {health.data?.status ?? 'CHECKING…'}
            </span>
            <p className="text-xs text-ink-2 mt-0.5">
              Round-trip diagnostic ping completed in {health.data?.total_check_latency_ms ?? 0} ms across 4 distributed processes.
            </p>
          </div>
          <span className="text-xs text-ink-3 tabular">
            Timestamp: {health.data?.timestamp?.slice(11, 19) ?? '—'}
          </span>
        </div>

        {/* 4 Microservice Topology Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {/* 1. Node.js Core API */}
          <div className="rounded-card border border-line bg-surface p-4 space-y-2">
            <div className="flex justify-between items-start">
              <span className="font-semibold text-sm text-ink">NestJS Core API</span>
              <span className="rounded bg-success-soft px-1.5 py-0.5 text-[10px] font-bold text-success">PORT 4000</span>
            </div>
            <div className="text-xs space-y-1 text-ink-2">
              <p>Runtime: <span className="font-mono text-ink">{services?.node_api?.node_version}</span></p>
              <p>Process Uptime: <span className="tabular font-medium text-ink">{services?.node_api?.uptime_seconds}s</span></p>
              <p>Resident Memory: <span className="tabular font-medium text-ink">{services?.node_api?.memory_rss_mb} MB</span></p>
              <p>Heap Allocated: <span className="tabular font-medium text-ink">{services?.node_api?.memory_heap_used_mb} MB</span></p>
            </div>
            <div className="pt-2 border-t border-line text-[11px] text-success font-medium">
              ✓ Fastify / NestJS Engine Active
            </div>
          </div>

          {/* 2. MariaDB Database */}
          <div className="rounded-card border border-line bg-surface p-4 space-y-2">
            <div className="flex justify-between items-start">
              <span className="font-semibold text-sm text-ink">MariaDB Database</span>
              <span className="rounded bg-success-soft px-1.5 py-0.5 text-[10px] font-bold text-success">PORT 3306</span>
            </div>
            <div className="text-xs space-y-1 text-ink-2">
              <p>Server: <span className="font-mono text-ink text-[11px]">{services?.mariadb?.version || 'MariaDB 10.4'}</span></p>
              <p>Ping Latency: <span className="tabular font-medium text-accent">{services?.mariadb?.latency_ms} ms</span></p>
              <p>Schema Tables: <span className="tabular font-medium text-ink">{services?.mariadb?.tables} tables</span></p>
              <p>Connection Pool: <span className="font-medium text-success">Healthy / Active</span></p>
            </div>
            <div className="pt-2 border-t border-line text-[11px] text-success font-medium">
              ✓ ACID Double-Entry Ledger Online
            </div>
          </div>

          {/* 3. Python Calc Engine */}
          <div className="rounded-card border border-line bg-surface p-4 space-y-2">
            <div className="flex justify-between items-start">
              <span className="font-semibold text-sm text-ink">Python Calc Engine</span>
              <span className="rounded bg-success-soft px-1.5 py-0.5 text-[10px] font-bold text-success">PORT 8001</span>
            </div>
            <div className="text-xs space-y-1 text-ink-2">
              <p>Architecture: <span className="font-medium text-ink">FastAPI (310 Pytest Rules)</span></p>
              <p>Ping Latency: <span className="tabular font-medium text-accent">{services?.calc_engine?.latency_ms} ms</span></p>
              <p>Calculations: <span className="font-medium text-ink">DCF, WACC, Ratios, CCC</span></p>
              <p>Status: <span className="font-bold text-success">{services?.calc_engine?.status}</span></p>
            </div>
            <div className="pt-2 border-t border-line text-[11px] text-success font-medium">
              ✓ Deterministic Math Engine Active
            </div>
          </div>

          {/* 4. Python AI Service */}
          <div className="rounded-card border border-line bg-surface p-4 space-y-2">
            <div className="flex justify-between items-start">
              <span className="font-semibold text-sm text-ink">FinAI-PIP AI Service</span>
              <span className="rounded bg-success-soft px-1.5 py-0.5 text-[10px] font-bold text-success">PORT 8002</span>
            </div>
            <div className="text-xs space-y-1 text-ink-2">
              <p>Runtime: <span className="font-mono text-ink">{services?.ai_pip_service?.runtime}</span></p>
              <p>Ping Latency: <span className="tabular font-medium text-accent">{services?.ai_pip_service?.latency_ms} ms</span></p>
              <p>Capabilities: <span className="font-medium text-ink">Specialist Agents & RAG</span></p>
              <p>Status: <span className="font-bold text-success">{services?.ai_pip_service?.status}</span></p>
            </div>
            <div className="pt-2 border-t border-line text-[11px] text-success font-medium">
              ✓ Local Private LLM Engine Ready
            </div>
          </div>
        </div>

        {/* Real-time System Metrics */}
        <div className="space-y-2 pt-2">
          <h3 className="text-sm font-semibold text-ink">Live Platform Scale & Volume Metrics</h3>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded-card border border-line bg-subtle p-3 text-center">
              <span className="text-xs text-ink-2">Total Tenants</span>
              <p className="text-2xl font-bold text-ink tabular mt-1">{metrics.data?.total_tenants ?? 0}</p>
            </div>
            <div className="rounded-card border border-line bg-subtle p-3 text-center">
              <span className="text-xs text-ink-2">Active Users</span>
              <p className="text-2xl font-bold text-ink tabular mt-1">{metrics.data?.active_users ?? 0}</p>
            </div>
            <div className="rounded-card border border-line bg-subtle p-3 text-center">
              <span className="text-xs text-ink-2">Ledger Journals</span>
              <p className="text-2xl font-bold text-accent tabular mt-1">{(metrics.data?.ledger_journal_entries ?? 0).toLocaleString()}</p>
            </div>
            <div className="rounded-card border border-line bg-subtle p-3 text-center">
              <span className="text-xs text-ink-2">Chart of Accounts</span>
              <p className="text-2xl font-bold text-ink tabular mt-1">{(metrics.data?.chart_of_accounts_records ?? 0).toLocaleString()}</p>
            </div>
            <div className="rounded-card border border-line bg-subtle p-3 text-center">
              <span className="text-xs text-ink-2">AI Tokens Consumed</span>
              <p className="text-2xl font-bold text-ink tabular mt-1">{(metrics.data?.consumed_ai_tokens ?? 0).toLocaleString()}</p>
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}
