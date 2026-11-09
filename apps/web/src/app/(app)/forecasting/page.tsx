'use client';

import { LineChart } from 'lucide-react';
import { FORECAST_TABS } from '@/components/corporate/forecast-dashboard';
import { ForecastPage } from '@/components/corporate/forecast-page';

export default function FinancialForecastingPage() {
  return (
    <ForecastPage title="Financial Forecasting" icon={LineChart} tabs={FORECAST_TABS}
      description="Projected revenue, profit, cash flow and key metrics from the company's integrated forecast model."
      links={[{ href: '/finance/forecast-versions', label: 'Forecast versions' }]} />
  );
}
