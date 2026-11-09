'use client';

import { Calendar, ChevronDown, Filter, Layers, LineChart as LineIcon, SlidersHorizontal } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { Chart, type ChartSeries, SERIES_COLORS } from '@/components/chart';
import { Panel, Segmented, useMoney } from '@/components/finance';
import { useWorkspace } from '@/lib/context';

export interface TrendGrainItem {
  label: string;
  start: string;
  end: string;
  [key: string]: any;
}

interface RatioTrendChartsProps {
  trend: {
    monthly: TrendGrainItem[];
    quarterly: TrendGrainItem[];
    yearly: TrendGrainItem[];
  };
}

const SELECTABLE_SERIES = [
  { key: 'current_ratio', name: 'Current Ratio', unit: 'x', category: 'Liquidity', defaultChecked: true },
  { key: 'quick_ratio', name: 'Quick Ratio', unit: 'x', category: 'Liquidity', defaultChecked: true },
  { key: 'cash_ratio', name: 'Cash Ratio', unit: 'x', category: 'Liquidity', defaultChecked: true },
  { key: 'debt_to_equity', name: 'Debt-to-Equity', unit: 'x', category: 'Solvency', defaultChecked: false },
  { key: 'debt_to_assets', name: 'Debt-to-Assets', unit: 'x', category: 'Solvency', defaultChecked: false },
  { key: 'gross_margin', name: 'Gross Margin', unit: '%', category: 'Profitability', defaultChecked: false },
  { key: 'ebitda_margin', name: 'EBITDA Margin', unit: '%', category: 'Profitability', defaultChecked: false },
  { key: 'ebit_margin', name: 'Operating Margin', unit: '%', category: 'Profitability', defaultChecked: false },
  { key: 'net_margin', name: 'Net Margin', unit: '%', category: 'Profitability', defaultChecked: false },
  { key: 'return_on_assets', name: 'Return on Assets (ROA)', unit: '%', category: 'Returns', defaultChecked: false },
  { key: 'return_on_equity', name: 'Return on Equity (ROE)', unit: '%', category: 'Returns', defaultChecked: false },
  { key: 'asset_turnover', name: 'Asset Turnover', unit: 'x', category: 'Efficiency', defaultChecked: false },
];

export function RatioTrendCharts({ trend }: RatioTrendChartsProps) {
  const { entity } = useWorkspace();
  const money = useMoney();
  const [grain, setGrain] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [selectedSeriesKeys, setSelectedSeriesKeys] = useState<string[]>(
    SELECTABLE_SERIES.filter((s) => s.defaultChecked).map((s) => s.key),
  );
  const [showSeriesPicker, setShowSeriesPicker] = useState(false);

  const rawRows: TrendGrainItem[] =
    trend[grain]?.length > 0 ? trend[grain] : trend.monthly?.length > 0 ? trend.monthly : [];

  const toggleSeries = (key: string) => {
    setSelectedSeriesKeys((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((k) => k !== key) : prev;
      }
      return [...prev, key];
    });
  };

  const chartSeries: ChartSeries[] = useMemo(() => {
    return selectedSeriesKeys.map((key, i) => {
      const meta = SELECTABLE_SERIES.find((s) => s.key === key) || { name: key, unit: '' };
      const values = rawRows.map((r) => {
        const val = r[key];
        return val !== null && val !== undefined ? Number(val) : null;
      });
      return {
        name: meta.name,
        type: 'line' as const,
        color: SERIES_COLORS[i % SERIES_COLORS.length],
        values,
      };
    });
  }, [selectedSeriesKeys, rawRows]);

  if (!rawRows.length) {
    return (
      <Panel title="Historical Ratio Trajectory" icon={LineIcon}>
        <div className="py-8 text-center text-[13px] text-slate-400">
          No historical period records available for the current selection.
        </div>
      </Panel>
    );
  }

  return (
    <Panel
      title="Financial Ratio Historical Trends"
      icon={LineIcon}
      info="Deterministic ratios tracked across reporting periods from posted general ledger transactions."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {/* Grain Selector */}
          <Segmented
            label="Reporting Grain"
            value={grain}
            onChange={setGrain}
            options={[
              { id: 'monthly', label: 'Monthly' },
              { id: 'quarterly', label: 'Quarterly' },
              { id: 'yearly', label: 'Annual' },
            ]}
          />

          {/* Series toggle button */}
          <div className="relative">
            <button
              onClick={() => setShowSeriesPicker((v) => !v)}
              className="btn btn-sm inline-flex items-center gap-1.5 border border-slate-200 bg-white text-[12px] font-medium text-slate-700 hover:border-slate-300"
            >
              <SlidersHorizontal size={12} />
              <span>Series ({selectedSeriesKeys.length})</span>
              <ChevronDown size={12} />
            </button>

            {showSeriesPicker && (
              <div className="absolute end-0 top-full mt-1.5 z-40 w-64 rounded-xl border border-slate-200 bg-white p-2.5 shadow-xl">
                <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2 px-1">
                  Visible Metrics
                </div>
                <div className="space-y-1 max-h-56 overflow-y-auto">
                  {SELECTABLE_SERIES.map((s) => {
                    const checked = selectedSeriesKeys.includes(s.key);
                    return (
                      <label
                        key={s.key}
                        className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer text-[12px] text-slate-700 select-none"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSeries(s.key)}
                          className="rounded border-slate-300 text-indigo-600 focus:ring-0"
                        />
                        <span className="flex-1 truncate">{s.name}</span>
                        <span className="text-[10px] text-slate-400">{s.unit}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        {/* Active series legend badges */}
        <div className="flex flex-wrap items-center gap-1.5">
          {chartSeries.map((s, i) => {
            const meta = SELECTABLE_SERIES.find((m) => m.name === s.name);
            return (
              <button
                key={s.name}
                onClick={() => meta && toggleSeries(meta.key)}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium border border-slate-200 bg-slate-50 hover:bg-slate-100 transition"
              >
                <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} />
                <span>{s.name}</span>
                <span className="text-slate-400">×</span>
              </button>
            );
          })}
        </div>

        {/* ECharts visualization */}
        <div className="h-[280px] w-full">
          <Chart
            labels={rawRows.map((r) => r.label)}
            series={chartSeries}
            height={280}
            summary={`Trend of ${chartSeries.map((s) => s.name).join(', ')} across ${grain} periods.`}
            format={(val) => (val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(1))}
            tooltipValue={(sIdx, pointIdx) => {
              const val = chartSeries[sIdx]?.values[pointIdx];
              const meta = SELECTABLE_SERIES.find((m) => m.name === chartSeries[sIdx]?.name);
              if (val === null || val === undefined) return 'Unavailable';
              return `${val.toFixed(2)}${meta?.unit || ''}`;
            }}
          />
        </div>
      </div>
    </Panel>
  );
}
