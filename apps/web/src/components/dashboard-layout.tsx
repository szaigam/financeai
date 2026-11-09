'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Eye, EyeOff, LayoutDashboard, Printer, RotateCcw } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { FormError } from '@/components/ui';
import { api } from '@/lib/api';

export type LayoutItem = { code: string; size: number };
interface Widget { code: string; label: string; description: string; default_size: number }
interface LayoutData { widgets: Widget[]; layout: LayoutItem[]; organisation_layout: LayoutItem[]; source: 'PERSONAL' | 'ORGANISATION' | 'DEFAULT'; can_set_organisation: boolean }

const SPAN: Record<number, string> = { 1: 'xl:col-span-1', 2: 'xl:col-span-2', 3: 'xl:col-span-3' };
const SIZES: [number, string][] = [[1, 'One third'], [2, 'Two thirds'], [3, 'Full width']];
const SOURCE: Record<string, string> = { PERSONAL: 'Your own layout', ORGANISATION: 'Your organisation’s layout', DEFAULT: 'The standard layout' };

/** A dashboard's saved arrangement: the person's own, else the organisation's, else the standard one. */
export function useDashboardLayout(dashboard: string) {
  return useQuery<LayoutData>({ queryKey: ['dashboard-layout', dashboard], queryFn: () => api(`/workspace/dashboard-layout?dashboard=${dashboard}`) });
}

/** Lays the panels out in the saved order and widths, three columns wide on large screens. Panels not given are skipped. */
export function DashboardGrid({ layout, panels }: { layout: LayoutItem[]; panels: Record<string, ReactNode> }) {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      {layout.filter((i) => panels[i.code] !== undefined && panels[i.code] !== null).map((i) => (
        <div key={i.code} className={`min-w-0 [&>section]:h-full ${SPAN[i.size] ?? SPAN[1]}`}>{panels[i.code]}</div>
      ))}
    </div>
  );
}

/** Edit mode: show or hide each panel, move it, set its width, then save for yourself or, with permission, for everyone. */
export function DashboardCustomiser({ dashboard, data, onClose }: { dashboard: string; data: LayoutData; onClose: () => void }) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<LayoutItem[]>(data.layout);
  const refresh = () => client.invalidateQueries({ queryKey: ['dashboard-layout', dashboard] });
  const save = useMutation({ mutationFn: (scope: string) => api('/workspace/dashboard-layout', { method: 'PUT', body: { dashboard, scope, layout: draft } }), onSuccess: () => { refresh(); onClose(); } });
  const reset = useMutation({ mutationFn: (scope: string) => api(`/workspace/dashboard-layout?dashboard=${dashboard}&scope=${scope}`, { method: 'DELETE' }), onSuccess: () => { refresh(); onClose(); } });
  const shown = new Set(draft.map((i) => i.code));
  // Shown panels in their order, then hidden ones in catalogue order, so a hidden panel is easy to bring back.
  const rows = [...draft.map((i) => ({ item: i, widget: data.widgets.find((w) => w.code === i.code)! })).filter((r) => r.widget),
    ...data.widgets.filter((w) => !shown.has(w.code)).map((w) => ({ item: null, widget: w }))];
  const move = (code: string, by: number) => {
    const at = draft.findIndex((i) => i.code === code);
    const to = at + by;
    if (to < 0 || to >= draft.length) return;
    const next = [...draft];
    [next[at], next[to]] = [next[to], next[at]];
    setDraft(next);
  };
  return (
    <section aria-label="Customise dashboard" className="mb-4 rounded-[14px] border border-accent/40 bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold"><LayoutDashboard size={17} aria-hidden />Customise this dashboard</h2>
        <span className="text-[12px] text-ink-2">Now showing: {SOURCE[data.source]}</span>
      </div>
      <ul className="mt-3 divide-y divide-line text-[13px]">
        {rows.map(({ item, widget }, index) => (
          <li key={widget.code} className={`flex flex-wrap items-center gap-3 py-2 ${item ? '' : 'text-ink-3'}`}>
            <button type="button" className="text-ink-2 hover:text-accent" aria-label={item ? `Hide ${widget.label}` : `Show ${widget.label}`}
              onClick={() => setDraft(item ? draft.filter((i) => i.code !== widget.code) : [...draft, { code: widget.code, size: widget.default_size }])}>
              {item ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}
            </button>
            <span className="min-w-48 flex-1"><span className="font-medium">{widget.label}</span><span className="block text-[12px] text-ink-2">{widget.description}</span></span>
            {item && (
              <>
                <select aria-label={`Width of ${widget.label}`} className="field py-1 text-[12px]" value={item.size}
                  onChange={(e) => setDraft(draft.map((i) => (i.code === widget.code ? { ...i, size: Number(e.target.value) } : i)))}>
                  {SIZES.map(([size, label]) => <option key={size} value={size}>{label}</option>)}
                </select>
                <button type="button" className="btn px-2 py-1" aria-label={`Move ${widget.label} up`} disabled={index === 0} onClick={() => move(widget.code, -1)}><ArrowUp size={14} aria-hidden /></button>
                <button type="button" className="btn px-2 py-1" aria-label={`Move ${widget.label} down`} disabled={index === draft.length - 1} onClick={() => move(widget.code, 1)}><ArrowDown size={14} aria-hidden /></button>
              </>
            )}
          </li>
        ))}
      </ul>
      <FormError error={save.error ?? reset.error} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate('PERSONAL')}>Save for me</button>
        {data.can_set_organisation && <button className="btn" disabled={save.isPending} onClick={() => save.mutate('ORGANISATION')}>Save as the organisation’s layout</button>}
        <button className="btn" onClick={() => setDraft(data.organisation_layout)}><RotateCcw size={14} aria-hidden />Start from the organisation’s layout</button>
        {data.source === 'PERSONAL' && <button className="btn" disabled={reset.isPending} onClick={() => reset.mutate('PERSONAL')}>Remove my layout</button>}
        {data.can_set_organisation && <button className="btn" disabled={reset.isPending} onClick={() => reset.mutate('ORGANISATION')}>Reset the organisation’s layout</button>}
        <button className="btn ms-auto" onClick={onClose}>Cancel</button>
      </div>
    </section>
  );
}

/** Customise and print buttons for a dashboard's header. */
export function DashboardActions({ editing, onEdit }: { editing: boolean; onEdit: () => void }) {
  return (
    <span className="flex gap-2 print:hidden">
      <button className="btn" onClick={() => window.print()}><Printer size={15} aria-hidden />Print or PDF</button>
      <button className="btn" aria-pressed={editing} onClick={onEdit}><LayoutDashboard size={15} aria-hidden />Customise</button>
    </span>
  );
}
