'use client';

import { AlertTriangle } from 'lucide-react';
import { CheckBadge } from '@/components/ui';
import { useFinancialFormat } from '@/lib/financial-format';

/**
 * Whether a register (assets, stock, a sub-ledger) agrees to the ledger. A register can only speak for the accounts it
 * posts to: when the ledger holds balances of the same kind elsewhere (uploaded statements, say), that is shown, not a
 * reassuring "agrees".
 */
export function RegisterAgreement({ reconciled, uncovered = [], good, bad, register }: {
  reconciled: boolean; uncovered?: { code: string; name: string; balance: string }[]; good: string; bad: string; register: string;
}) {
  const f = useFinancialFormat();
  if (!uncovered.length) return <CheckBadge ok={reconciled} good={good} bad={bad} />;
  // Each account's balance comes from the API as recorded; nothing is added up here.
  return (
    <span
      role="note"
      className="inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1 text-[12px] font-medium text-warning"
      title={uncovered.map((u) => `${u.code} ${u.name}: ${f.amount(u.balance)}`).join('\n')}
    >
      <AlertTriangle size={13} aria-hidden />
      The ledger holds balances in {uncovered.length} account{uncovered.length === 1 ? '' : 's'} the {register} does not cover
    </span>
  );
}
