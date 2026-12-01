'use client';

import { BarChart3, Download, FileImage, FileSpreadsheet, Maximize2, Minimize2, Printer, RotateCcw } from 'lucide-react';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { downloadBlob, fileName } from '@/lib/chart-format';
import { downloadCsv } from '@/lib/csv';
import { downloadXlsx } from '@/lib/xlsx-writer';

/** The parts of an ECharts instance the toolbar uses. */
export interface ChartHandle {
  getDataURL(opts: { type?: 'png' | 'svg'; pixelRatio?: number; backgroundColor?: string }): string;
  getWidth(): number;
  getHeight(): number;
  dispatchAction(action: Record<string, unknown>): void;
}

/** The chart as a PNG, whichever renderer drew it: an SVG drawing is painted onto a canvas first. */
async function toPng(chart: ChartHandle): Promise<Blob> {
  const url = chart.getDataURL({ pixelRatio: 2, backgroundColor: '#FFFFFF' });
  if (url.startsWith('data:image/png')) return (await fetch(url)).blob();
  const img = new Image();
  img.src = url;
  await img.decode();
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = chart.getWidth() * scale;
  canvas.height = chart.getHeight() * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The chart could not be saved.'))), 'image/png'));
}

/** Opens the chart alone on a page and the print dialog, where "Save as PDF" gives a PDF. */
async function printChart(chart: ChartHandle, title: string) {
  const png = await toPng(chart);
  const url = URL.createObjectURL(png);
  const w = window.open('', '_blank', 'width=1000,height=700');
  if (!w) return;
  w.document.title = title;
  const h = w.document.createElement('h1');
  h.textContent = title;
  h.style.cssText = 'font:600 16px system-ui,sans-serif;color:#172B4D;margin:0 0 12px';
  const img = w.document.createElement('img');
  img.src = url;
  img.style.cssText = 'max-width:100%';
  w.document.body.style.margin = '24px';
  w.document.body.append(h, img);
  img.onload = () => { w.focus(); w.print(); };
}

/**
 * Actions on a chart: save as PNG, print or save as PDF, download its figures for Excel, see it full screen, and undo a
 * zoom. Sits at the top right of the chart, shown on hover or focus, always on touch screens.
 */
export function ChartToolbar({ chart, frame, title, rows, zoomed, onResetZoom }: {
  chart: RefObject<ChartHandle | null>; frame: RefObject<HTMLElement | null>; title: string;
  /** The figures behind the chart, header row first, for the Excel download. */
  rows?: () => (string | number | null)[][];
  zoomed?: boolean; onResetZoom?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [frame]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const button = 'flex size-7 items-center justify-center rounded-md text-ink-3 hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent';
  const item = 'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-start text-[13px] text-ink hover:bg-subtle';
  return (
    <div className="absolute end-1 top-0 z-10 flex items-center gap-0.5 rounded-lg bg-surface/90 opacity-100 transition-opacity [@media(hover:hover)]:opacity-0 group-hover/chart:opacity-100 group-focus-within/chart:opacity-100 print:hidden">
      {zoomed && onResetZoom && <button type="button" className={button} title="Reset zoom" aria-label="Reset zoom" onClick={onResetZoom}><RotateCcw size={14} /></button>}
      <button type="button" className={button} title={full ? 'Leave full screen' : 'Full screen'} aria-label={full ? 'Leave full screen' : 'Full screen'}
        onClick={() => (full ? document.exitFullscreen() : frame.current?.requestFullscreen?.())}>
        {full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
      </button>
      <div className="relative" ref={menu}>
        <button type="button" className={button} title="Export" aria-label="Export chart" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}><Download size={14} /></button>
        {open && (
          <div role="menu" className="absolute end-0 top-8 w-52 rounded-[10px] border border-line bg-surface p-1 shadow-lg">
            <button role="menuitem" type="button" className={item} onClick={async () => { setOpen(false); if (chart.current) downloadBlob(await toPng(chart.current), `${fileName(title)}.png`); }}><FileImage size={14} /> Image (PNG)</button>
            <button role="menuitem" type="button" className={item} onClick={() => { setOpen(false); if (chart.current) void printChart(chart.current, title); }}><Printer size={14} /> Print or save as PDF</button>
            {rows && <button role="menuitem" type="button" className={item} onClick={() => { setOpen(false); downloadXlsx(title, rows(), title); }}><FileSpreadsheet size={14} /> Figures in Excel (.xlsx)</button>}
            {rows && <button role="menuitem" type="button" className={item} onClick={() => { setOpen(false); downloadCsv(`${fileName(title)}.csv`, rows()); }}><FileSpreadsheet size={14} /> Figures as CSV</button>}
          </div>
        )}
      </div>
    </div>
  );
}

/** What a chart shows when it has no figures: said plainly, never drawn as a flat line at zero. */
export function ChartEmptyState({ height, children }: { height: number; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line text-center" style={{ height: Math.max(120, Math.min(height, 260)) }}>
      <BarChart3 size={20} className="text-ink-3" aria-hidden />
      <p className="text-[13px] font-medium text-ink-2">{children ?? 'No figures for this period yet'}</p>
      <p className="max-w-xs text-[12px] text-ink-3">Post or upload figures for the selected company and period, and this chart fills in.</p>
    </div>
  );
}
