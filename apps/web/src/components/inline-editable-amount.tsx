'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, Pencil, Settings, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Money } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export interface InlineEditableAmountProps {
  entityId: string;
  periodId: string;
  accountId?: string | null;
  accountCode?: string | null;
  accountName?: string | null;
  currentAmount: string | number | null | undefined;
  signed?: boolean;
  isCumulative?: boolean;
  scope?: 'period' | 'closing' | 'opening';
  className?: string;
  disabled?: boolean;
  onSuccess?: (result: any) => void;
}

export function InlineEditableAmount({
  entityId,
  periodId,
  accountId,
  accountCode,
  accountName,
  currentAmount,
  signed = true,
  isCumulative = false,
  scope = 'period',
  className = '',
  disabled = false,
  onSuccess,
}: InlineEditableAmountProps) {
  const { can } = useWorkspace();
  const queryClient = useQueryClient();
  const [isEditing, setIsEditing] = useState(false);
  const [value, setValue] = useState('');
  const [balancingAccountId, setBalancingAccountId] = useState('');
  const [mode, setMode] = useState<'adjusting_journal' | 'direct_rebalance'>('adjusting_journal');
  const [reason, setReason] = useState('');
  const [showOptions, setShowOptions] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [optimisticAmount, setOptimisticAmount] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Sync optimistic amount when actual server amount arrives
  useEffect(() => {
    setOptimisticAmount(null);
  }, [currentAmount]);

  // Check user permission
  const canEdit = !disabled && Boolean(accountId) && (can('journal.create') || can('accounts.manage') || can('ledger.read'));

  // Pre-fetch available accounts for the balancing dropdown when editing
  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api<any[]>('/accounts'),
    enabled: isEditing,
    staleTime: 60_000,
  });

  const startEditing = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canEdit) return;
    const rawNum = currentAmount !== null && currentAmount !== undefined ? String(currentAmount).replace(/,/g, '') : '0';
    setValue(rawNum);
    setErrorMsg(null);
    setShowOptions(false);
    setIsEditing(true);
  };

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  // Click outside to cancel if not pending
  useEffect(() => {
    if (!isEditing) return;
    const handleClickOutside = (ev: MouseEvent) => {
      if (isPending) return;
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setIsEditing(false);
        setErrorMsg(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isEditing, isPending]);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!accountId || isPending) return;

    const clean = value.replace(/,/g, '').trim();
    if (clean === '' || isNaN(Number(clean))) {
      setErrorMsg('Please enter a valid number');
      return;
    }

    setIsPending(true);
    setErrorMsg(null);

    try {
      const res: any = await api('/ledger/adjust-balance', {
        method: 'POST',
        body: {
          entityId,
          periodId,
          accountId,
          targetAmount: clean,
          balancingAccountId: balancingAccountId || null,
          mode,
          reason: reason.trim() || undefined,
          isCumulative,
          scope,
        },
      });

      setIsEditing(false);
      if (res?.status === 'PENDING_APPROVAL') {
        // Nothing is posted yet, so the figure on screen stays as the ledger has it.
        setNotice(res.message ?? 'Submitted for approval.');
        setTimeout(() => setNotice(null), 8000);
      } else {
        setOptimisticAmount(clean);
        setJustSaved(true);
        setTimeout(() => setJustSaved(false), 3000);
      }

      // Invalidate all downstream accounting, reports, and overview queries
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['statement'] }),
        queryClient.invalidateQueries({ queryKey: ['statements'] }),
        queryClient.invalidateQueries({ queryKey: ['trial-balance'] }),
        queryClient.invalidateQueries({ queryKey: ['ledger'] }),
        queryClient.invalidateQueries({ queryKey: ['journals'] }),
        queryClient.invalidateQueries({ queryKey: ['overview'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['financial-analytics'] }),
        queryClient.invalidateQueries({ queryKey: ['finance-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['analysis'] }),
        queryClient.invalidateQueries({ queryKey: ['analysis-ratios'] }),
        queryClient.invalidateQueries({ queryKey: ['reports-overview-ratios'] }),
        queryClient.invalidateQueries({ queryKey: ['analysis-working-capital'] }),
        queryClient.invalidateQueries({ queryKey: ['reports'] }),
      ]);
      await queryClient.refetchQueries({ queryKey: ['statement'] });
      await queryClient.refetchQueries({ queryKey: ['trial-balance'] });

      onSuccess?.(res);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update balance');
    } finally {
      setIsPending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSave();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsEditing(false);
      setErrorMsg(null);
    }
  };

  const displayValue = optimisticAmount ?? (currentAmount !== null && currentAmount !== undefined ? String(currentAmount) : null);

  if (!canEdit || !accountId) {
    return <Money value={displayValue} signed={signed} />;
  }

  if (isEditing) {
    return (
      <div ref={containerRef} className="relative inline-flex flex-col items-end z-30">
        <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-indigo-400 shadow-md ring-2 ring-indigo-500/20">
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            value={value}
            disabled={isPending}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={handleKeyDown}
            className="h-7 w-32 px-2 py-0 text-end font-mono text-[13px] font-semibold text-slate-900 bg-transparent outline-none focus:ring-0"
            placeholder="0.00"
          />
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => handleSave()}
            disabled={isPending}
            className="flex size-6 items-center justify-center rounded-md bg-emerald-600 text-white hover:bg-emerald-700 transition disabled:opacity-50"
            title="Save adjustment (Enter)"
          >
            {isPending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => setShowOptions((v) => !v)}
            disabled={isPending}
            className={`flex size-6 items-center justify-center rounded-md border transition ${
              showOptions ? 'bg-indigo-50 border-indigo-300 text-indigo-700' : 'border-slate-200 text-slate-500 hover:bg-slate-100'
            }`}
            title="Adjustment options (Balancing account, method)"
          >
            <Settings size={12} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => {
              setIsEditing(false);
              setErrorMsg(null);
            }}
            disabled={isPending}
            className="flex size-6 items-center justify-center rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100 transition"
            title="Cancel (Esc)"
          >
            <X size={13} />
          </button>
        </div>

        {errorMsg && (
          <div className="absolute top-full mt-1 right-0 w-64 rounded-md bg-rose-50 border border-rose-200 p-2 text-[11px] font-medium text-rose-800 shadow-lg z-50">
            {errorMsg}
          </div>
        )}

        {showOptions && (
          <div className="absolute top-full mt-1.5 right-0 w-80 rounded-xl bg-white border border-slate-200 p-3.5 shadow-xl text-[12px] text-slate-700 z-50 space-y-3">
            <div className="font-semibold text-slate-900 border-b border-slate-100 pb-1.5 flex items-center justify-between">
              <span>Adjustment Settings</span>
              <span className="text-[11px] font-normal text-slate-500">{accountCode ? `${accountCode} ` : ''}{accountName ?? ''}</span>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Offset / Balancing Account
              </label>
              <select
                value={balancingAccountId}
                onChange={(e) => setBalancingAccountId(e.target.value)}
                className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-slate-50 text-[12px] text-slate-800 outline-none focus:border-indigo-500"
              >
                <option value="">(Auto Smart Default)</option>
                {accountsQuery.data?.map((acc) => (
                  <option key={acc.id} value={acc.id} disabled={acc.id === accountId}>
                    {acc.code} - {acc.name} ({acc.subtype_label || acc.subtype})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[10px] text-slate-400">
                Default auto-balances against Trade Receivables/Payables, Cash, or Retained Earnings.
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Method
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setMode('adjusting_journal')}
                  className={`px-2 py-1.5 rounded-lg border text-start text-[11px] font-medium transition ${
                    mode === 'adjusting_journal'
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  <div className="font-semibold">Adjusting Journal</div>
                  <div className="text-[10px] text-slate-400">Audit-safe entry</div>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('direct_rebalance')}
                  className={`px-2 py-1.5 rounded-lg border text-start text-[11px] font-medium transition ${
                    mode === 'direct_rebalance'
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  <div className="font-semibold">Direct Rebalance</div>
                  <div className="text-[10px] text-slate-400">Update import line</div>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Reason / Narration (optional)
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Verified against audited statement"
                className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-slate-50 text-[12px] text-slate-800 outline-none focus:border-indigo-500"
              />
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowOptions(false)}
                className="px-2.5 py-1 text-[11px] text-slate-500 hover:text-slate-800 font-medium"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => handleSave()}
                disabled={isPending}
                className="px-3 py-1 rounded-lg bg-indigo-600 text-white font-semibold text-[11px] hover:bg-indigo-700 transition"
              >
                Submit for approval
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`group relative inline-flex items-center justify-end gap-1.5 cursor-pointer rounded px-1.5 py-0.5 -mr-1.5 transition-colors hover:bg-indigo-50/70 ${
        justSaved ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-300' : ''
      } ${className}`}
      onClick={startEditing}
      title="Click to propose a new value; it is posted once a second person approves it"
    >
      <Money value={displayValue} signed={signed} />
      {notice && <span role="status" className="absolute end-0 top-full z-10 mt-1 w-64 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-start text-[11px] font-normal text-amber-900 shadow-sm">{notice}</span>}
      <button
        type="button"
        onClick={startEditing}
        className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 text-slate-400 hover:text-indigo-600 rounded"
        title="Edit value"
        aria-label="Edit value"
      >
        <Pencil size={12} aria-hidden />
      </button>
    </div>
  );
}
