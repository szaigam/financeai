'use client';

import React, { useEffect, useRef } from 'react';
import { createChart, ColorType, AreaSeries, type IChartApi } from 'lightweight-charts';
import { FINAI_THEME } from './echart-base';
import { CHART_TOKENS } from '@/lib/chart-theme';

export interface MarketDataPoint {
  time: string; // 'YYYY-MM-DD'
  value: number;
}

interface LightweightMarketChartProps {
  data: MarketDataPoint[];
  title?: string;
  height?: number;
  className?: string;
}

export function LightweightMarketChart({
  data,
  title,
  height = 280,
  className = '',
}: LightweightMarketChartProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!chartContainerRef.current) return;

    const chart = createChart(chartContainerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: CHART_TOKENS.surface },
        textColor: FINAI_THEME.textMuted,
        fontFamily: FINAI_THEME.fontFamily,
        fontSize: 11,
      },
      width: chartContainerRef.current.clientWidth,
      height,
      grid: {
        vertLines: { color: FINAI_THEME.gridLine },
        horzLines: { color: FINAI_THEME.gridLine },
      },
      rightPriceScale: {
        borderColor: FINAI_THEME.border,
      },
      timeScale: {
        borderColor: FINAI_THEME.border,
      },
    });

    const newSeries = chart.addSeries(AreaSeries, {
      lineColor: FINAI_THEME.primaryBlue,
      topColor: 'rgba(37, 99, 235, 0.25)',
      bottomColor: 'rgba(37, 99, 235, 0.01)',
      lineWidth: 2,
    });

    if (data && data.length) {
      newSeries.setData(data as any);
      chart.timeScale().fitContent();
    }

    chartRef.current = chart;

    const handleResize = () => {
      if (chartContainerRef.current && chartRef.current) {
        chartRef.current.applyOptions({ width: chartContainerRef.current.clientWidth });
      }
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chart.remove();
    };
  }, [data, height]);

  return (
    <div className={`w-full ${className}`}>
      {title && (
        <div className="mb-2 text-[13px] font-bold text-ink">{title}</div>
      )}
      <div ref={chartContainerRef} className="w-full rounded-xl overflow-hidden border border-line" />
    </div>
  );
}
