'use client';

import { use } from 'react';
import { SubledgerView } from '@/components/subledger-view';

export default function LedgerPage({ params }: { params: Promise<{ ledger: string }> }) {
  const { ledger: code } = use(params);
  return <SubledgerView ledgerCode={code} />;
}
