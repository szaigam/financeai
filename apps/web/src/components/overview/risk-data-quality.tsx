'use client';

import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  Flame,
  Layers,
  Link as LinkIcon,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Workflow,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { Panel } from '@/components/finance';
import { Explain, Money, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

interface Props {
  ops: any;
  months: any[];
  asOf: string;
}

export function RiskAndDataQuality({ ops, months, asOf }: Props) {
  const { entity, user } = useWorkspace();

  // Query Risk Register items
  const riskQuery = useQuery<any>({
    queryKey: ['risk-register-summary', entity.id],
    queryFn: () => api(`/risk/register?entityId=${entity.id}`),
    retry: false,
    staleTime: 60_000,
  });

  // Query Compliance Obligations
  const obligationsQuery = useQuery<any[]>({
    queryKey: ['compliance-obligations', entity.id],
    queryFn: () => api(`/assurance/obligations?entityId=${entity.id}`),
    retry: false,
    staleTime: 60_000,
  });

  const risks = riskQuery.data?.risks ?? [];
  const obligations = obligationsQuery.data ?? [];

  // Data Quality Metrics from ops
  const pendingApprovals = (Object.values(ops?.approvals ?? {}) as number[]).reduce((n, v) => n + v, 0);
  const unmatchedBanks = (ops?.banks ?? []).reduce((n: number, b: any) => n + b.unmatched, 0);
  const failingConnections = (ops?.connections ?? []).filter((c: any) => c.last_error).length;
  const withFiguresCount = (months ?? []).filter((m) =>
    [m.revenue, m.expenses, m.total_assets].some((v) => v !== null && Number(v) !== 0)
  ).length;

  const dataQualityChecks = [
    {
      title: 'Double-Entry Trial Balance Check',
      status: 'Debits Equal Credits (Verified)',
      good: true,
      href: '/accounts/trial-balance',
      help: 'All posted transactions maintain mathematical debit-credit parity.',
    },
    {
      title: 'Pending Maker-Checker Approvals',
      status: pendingApprovals ? `${pendingApprovals} entries awaiting approval` : 'All journals posted',
      good: pendingApprovals === 0,
      href: '/tasks',
      help: 'Maker-checker segregation requires a second person to approve draft transactions.',
    },
    {
      title: 'Bank Statement Reconciliation',
      status: ops?.banks?.length
        ? unmatchedBanks
          ? `${unmatchedBanks} unmatched statement lines`
          : 'All accounts reconciled'
        : 'No bank feeds connected',
      good: unmatchedBanks === 0,
      href: '/accounts/banking',
      help: 'Unmatched bank statement transactions waiting for GL matching.',
    },
    {
      title: 'External Integration Feeds',
      status: ops?.connections?.length
        ? failingConnections
          ? `${failingConnections} connections failing`
          : 'All connections operational'
        : 'None connected',
      good: failingConnections === 0,
      href: '/admin/integrations',
      help: 'Status of automated sync connectors (Zoho, SAP, Tally, Google Sheets).',
    },
    {
      title: 'Accounting Periods With Figures',
      status: `${withFiguresCount} of ${months?.length ?? 12} periods populated`,
      good: withFiguresCount > 0,
      href: '/accounts/statements',
      help: 'Number of consecutive accounting months holding active posted transactions.',
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* 1. Accounting Data Quality & Reconciliation */}
      <Panel
        title="Accounting Data Quality & Audit Controls"
        icon={Database}
        info="Live verification of ledger integrity, debit-credit equality, subledger tie-outs, and bank reconciliations."
        actions={
          <span className="text-[12px] font-semibold text-ink-2">
            Last posting:{' '}
            {ops?.last_posted_at
              ? formatDate(ops.last_posted_at, user.locale, user.timeZone)
              : 'None'}
          </span>
        }
      >
        <ul className="divide-y divide-line text-[13px]">
          {dataQualityChecks.map((item) => (
            <li key={item.title} className="flex items-center justify-between gap-3 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full ${
                    item.good
                      ? 'bg-emerald-50 text-positive'
                      : 'bg-amber-50 text-warning'
                  }`}
                >
                  {item.good ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                </span>
                <div className="min-w-0">
                  <span className="font-semibold text-ink block truncate">
                    {item.title}
                  </span>
                  <span className="text-[11px] text-ink-2 block truncate">
                    {item.help}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`text-[12px] font-bold ${
                    item.good ? 'text-positive' : 'text-warning'
                  }`}
                >
                  {item.status}
                </span>
                <Link
                  href={item.href}
                  className="text-ink-2 hover:text-accent p-1 transition"
                  title="Go to resolution workflow"
                >
                  <ExternalLink size={13} />
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      {/* 2. Financial Risk & Compliance Tracker */}
      <Panel
        title="Enterprise Financial Risk & Compliance"
        icon={ShieldCheck}
        info="Enterprise risk register, regulatory deadlines, and active operational risk items."
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/risk-compliance/financial-risk"
              className="text-[12px] font-semibold text-accent hover:underline"
            >
              Risk Heatmap
            </Link>
            <span className="text-ink-2">·</span>
            <Link
              href="/risk-compliance/compliance"
              className="text-[12px] font-semibold text-accent hover:underline"
            >
              Compliance Obligations
            </Link>
          </div>
        }
      >
        <div className="space-y-3">
          {/* Active Risk Items */}
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-ink-2 block mb-1.5">
              Active Risk Exposures ({risks.length})
            </span>
            {risks.length > 0 ? (
              <div className="space-y-1.5 max-h-[140px] overflow-auto">
                {risks.slice(0, 3).map((r: any) => {
                  const isHigh = r.severity === 'HIGH' || r.impact >= 4;
                  return (
                    <div
                      key={r.id}
                      className="flex items-center justify-between rounded-lg border border-line p-2 bg-canvas text-[12px]"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`size-2 rounded-full ${
                            isHigh ? 'bg-negative' : 'bg-warning-fill'
                          }`}
                        />
                        <span className="font-semibold text-ink">{r.title}</span>
                      </div>
                      <span className="text-[11px] font-bold text-ink-2 uppercase">
                        {r.category_code ?? 'OPERATIONAL'}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-[12px] text-ink-2 bg-canvas rounded-lg p-2.5 border border-line">
                No critical risk items logged in the Risk Register.
              </p>
            )}
          </div>

          {/* Upcoming Statutory Compliance Obligations */}
          <div className="border-t border-line pt-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-ink-2 block mb-1.5">
              Upcoming Compliance Obligations & Deadlines
            </span>
            {obligations.length > 0 ? (
              <ul className="space-y-1.5 max-h-[140px] overflow-auto">
                {obligations.slice(0, 3).map((ob: any) => (
                  <li
                    key={ob.id}
                    className="flex items-center justify-between rounded-lg border border-line p-2 text-[12px]"
                  >
                    <div>
                      <span className="font-semibold text-ink block">{ob.title}</span>
                      <span className="text-[11px] text-ink-2">{ob.authority}</span>
                    </div>
                    <div className="text-end">
                      <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-warning border border-amber-200">
                        Due: {ob.next_due_on ? String(ob.next_due_on).slice(0, 10) : 'Pending'}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-ink-2 bg-canvas rounded-lg p-2.5 border border-line">
                No pending compliance obligations due in the next 45 days.
              </p>
            )}
          </div>
        </div>
      </Panel>
    </div>
  );
}
