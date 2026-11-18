'use client';

import { RatioInsightsPanel } from '@/components/ratios/ratio-insights-panel';
import type { WorkingCapitalReportData } from './types';

interface IntelligenceProps {
  data: WorkingCapitalReportData;
}

/** Balances that belong to working capital, for choosing which of the engine's findings this page shows. */
const BALANCES = new Set(['working_capital', 'current_assets', 'current_liabilities', 'cash', 'receivables', 'inventory', 'payables']);

/**
 * Findings about working capital, from the calculation engine: a ratio outside its review limit, or a ratio or balance
 * that moved by more than its notable threshold (both held per ratio and measure in the database), each citing the
 * figures and periods. Nothing here is written by hand or judged against a number in the code.
 */
export function WorkingCapitalIntelligence({ data }: IntelligenceProps) {
  const ratioKeys = new Set((data.ratios ?? []).map((r: any) => r.ratio_key));
  const insights = ((data as any).insights ?? []).filter((x: any) => !x.subject || ratioKeys.has(x.subject) || BALANCES.has(x.subject));
  return <RatioInsightsPanel insights={insights} />;
}
