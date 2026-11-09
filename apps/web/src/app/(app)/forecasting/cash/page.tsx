'use client';

import { TrendingUp } from 'lucide-react';
import { CASH_TABS } from '@/components/corporate/forecast-dashboard';
import { ForecastPage } from '@/components/corporate/forecast-page';

export default function CashFlowForecastingPage() {
  return (
    <ForecastPage title="Cash Flow Forecasting" icon={TrendingUp} tabs={CASH_TABS}
      description="Future cash inflows, outflows and balances by year from the forecast model, with scenarios."
      links={[{ href: '/finance/cash-forecast-13-weeks', label: '13-week cash forecast' }]} />
  );
}
