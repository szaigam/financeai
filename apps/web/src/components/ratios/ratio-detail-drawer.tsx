'use client';

import { CalculationTraceDrawer } from '@/components/financial/calculation-trace-drawer';

interface RatioDetailDrawerProps {
  ratioKey: string | null;
  ratios: any[];
  /** Kept for callers; the drawer reads what it needs from the ratio row. */
  measures?: Record<string, any>;
  currentLabel?: string;
  comparativeLabel?: string;
  onClose: () => void;
}

/** A ratio's calculation trace: the engine's result and inputs, and its formula-registry entry. */
export function RatioDetailDrawer({ ratioKey, ratios, currentLabel = 'Current', comparativeLabel = 'Comparative', onClose }: RatioDetailDrawerProps) {
  const ratio = ratioKey ? ratios.find((r) => r.ratio_key === ratioKey) : null;
  if (!ratio) return null;
  return <CalculationTraceDrawer ratio={ratio} currentLabel={currentLabel} comparativeLabel={comparativeLabel} onClose={onClose} />;
}
