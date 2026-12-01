'use client';

import { useCallback } from 'react';
import { compactAmount } from './chart-format';
import { useWorkspace } from './context';

/**
 * The short amount for chart axes and labels in the selected company's currency: ₹4.2L and ₹2.5Cr for rupees, $3.4M
 * elsewhere. Every chart uses this one formatter, so changing the company changes every axis.
 */
export function useChartAmount() {
  const { entity, user } = useWorkspace();
  return useCallback(
    (v: number | null | undefined) => compactAmount(v, { currency: entity.functional_currency, locale: user.locale, digits: 1 }),
    [entity.functional_currency, user.locale],
  );
}
