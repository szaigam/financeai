'use client';

import { useMutation } from '@tanstack/react-query';
import {
  Building2,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  PlusCircle,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { api } from '@/lib/api';
import { Card, Field, FormError } from './ui';

export interface EmptyWorkspaceOnboardingProps {
  data: {
    user: { name: string; email: string; locale: string };
    jurisdictions: { code: string; name: string }[];
    standards: { code: string; name: string }[];
    currencies: { code: string; name: string }[];
  };
  onCreated: () => void;
}

/** Month names in the person's saved language, January first. */
const monthNames = (locale: string) => Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(locale, { month: 'long' }).format(new Date(2000, i, 1)));

export function EmptyWorkspaceOnboarding({ data, onCreated }: EmptyWorkspaceOnboardingProps) {
  const [activeTab, setActiveTab] = useState<'upload' | 'manual'>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  // Manual Form State
  const [form, setForm] = useState({
    name: '',
    jurisdictionCode: '',
    standardCode: '',
    functionalCurrency: '',
    fiscalYearStartMonth: '',
  });

  const setFormField = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });

  // Manual Create Mutation
  const createEntity = useMutation({
    mutationFn: async () => {
      const res = await api<{ id: string }>('/entities', {
        method: 'POST',
        body: {
          ...form,
          fiscalYearStartMonth: Number(form.fiscalYearStartMonth),
        },
      });
      return res;
    },
    onSuccess: (res) => {
      if (res?.id) {
        window.localStorage.setItem('workspace.entity', res.id);
      }
      onCreated();
    },
  });

  // Workbook Onboard Mutation
  const onboardFromFile = useMutation({
    mutationFn: async (selectedFile: File) => {
      setUploadStatus('Reading workbook sheets...');
      const buffer = await selectedFile.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const base64 = btoa(binary);

      setUploadStatus('Reading the statements, matching lines to accounts and checking that they balance…');
      // The company's country, currency, standard and fiscal year: chosen here, else read from the workbook's
      // Company_Profile sheet. The server refuses a file that states none of them rather than assume one.
      const chosen = Object.fromEntries(Object.entries({
        jurisdictionCode: form.jurisdictionCode, standardCode: form.standardCode, functionalCurrency: form.functionalCurrency,
        fiscalYearStartMonth: form.fiscalYearStartMonth ? Number(form.fiscalYearStartMonth) : '',
      }).filter(([, v]) => v !== ''));
      return api<{ success: boolean; entityId: string; entityName: string; uploadId: string; needs_review?: number }>('/statement-imports/onboard', {
        method: 'POST',
        body: { fileName: selectedFile.name, content: base64, encoding: 'base64', ...chosen },
      });
    },
    onSuccess: (res) => {
      if (res?.entityId) {
        window.localStorage.setItem('workspace.entity', res.entityId);
      }
      // Some lines were matched by wording only: nothing is posted until a person confirms them on the upload page.
      if (res?.needs_review) {
        setUploadStatus(`${res.needs_review} line(s) need your confirmation before anything is posted. Opening the upload…`);
        window.location.assign(`/data/statements?import=${res.uploadId}`);
        return;
      }
      setUploadStatus('Posted. Opening the workspace…');
      setTimeout(() => {
        onCreated();
      }, 500);
    },
  });

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    createEntity.mutate();
  };

  const handleFileDrop = (selectedFile: File) => {
    setFile(selectedFile);
    onboardFromFile.mutate(selectedFile);
  };

  return (
    <div className="flex min-h-[85vh] flex-col items-center justify-center p-4">
      <div className="w-full max-w-3xl space-y-6">
        {/* Header */}
        <div className="text-center">
          <div className="inline-flex size-14 items-center justify-center rounded-2xl bg-accent text-white shadow-md shadow-accent/20">
            <Building2 size={28} />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Welcome to FinAI Suite
          </h1>
          <p className="mt-2 text-sm text-ink-2 max-w-lg mx-auto">
            Universal financial data ingestion, deterministic accounting, valuation intelligence, and automated compliance.
            To begin, onboard your first client company.
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="flex rounded-xl border border-line bg-subtle p-1 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab('upload')}
            className={`flex-1 rounded-lg py-2.5 text-xs font-semibold transition-all inline-flex items-center justify-center gap-2 ${
              activeTab === 'upload'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-2 hover:text-ink'
            }`}
          >
            <UploadCloud size={16} className={activeTab === 'upload' ? 'text-accent' : ''} />
            <span>Upload Financial Workbook (.xlsx)</span>
            <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-bold text-accent">
              Fastest
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('manual')}
            className={`flex-1 rounded-lg py-2.5 text-xs font-semibold transition-all inline-flex items-center justify-center gap-2 ${
              activeTab === 'manual'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-2 hover:text-ink'
            }`}
          >
            <PlusCircle size={16} className={activeTab === 'manual' ? 'text-accent' : ''} />
            <span>Manual Company Setup</span>
          </button>
        </div>

        {/* Tab 1: Workbook Upload */}
        {activeTab === 'upload' && (
          <Card>
            <div className="p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-line">
                <div>
                  <h3 className="font-semibold text-ink text-[15px]">Automated Workbook Ingestion</h3>
                  <p className="text-xs text-ink-2 mt-0.5">
                    Drop the company's workbook. Its sheets are read, lines are matched to accounts, and the figures are checked before posting. Lines matched only by wording wait for you to confirm them.
                  </p>
                </div>
                <a
                  href="/FinAI_CA_Complete_Financial_Upload_Template.xlsx"
                  download="FinAI_CA_Complete_Financial_Upload_Template.xlsx"
                  className="btn inline-flex items-center gap-1.5 text-xs font-medium"
                >
                  <Download size={14} />
                  <span>Download CA Master Template (.xlsx)</span>
                </a>
              </div>

              {/* The company's settings: optional where the workbook's Company_Profile sheet states them. */}
              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Country" hint="Blank: from the workbook">
                  <select className="field w-full" value={form.jurisdictionCode} onChange={setFormField('jurisdictionCode')}>
                    <option value="">From the workbook</option>
                    {data.jurisdictions.map((j) => <option key={j.code} value={j.code}>{j.name}</option>)}
                  </select>
                </Field>
                <Field label="Accounting standard" hint="Blank: from the workbook">
                  <select className="field w-full" value={form.standardCode} onChange={setFormField('standardCode')}>
                    <option value="">From the workbook</option>
                    {data.standards.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
                  </select>
                </Field>
                <Field label="Functional currency" hint="Blank: from the workbook">
                  <select className="field w-full" value={form.functionalCurrency} onChange={setFormField('functionalCurrency')}>
                    <option value="">From the workbook</option>
                    {data.currencies.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
                  </select>
                </Field>
                <Field label="Fiscal year starts" hint="Blank: from the workbook">
                  <select className="field w-full" value={form.fiscalYearStartMonth} onChange={setFormField('fiscalYearStartMonth')}>
                    <option value="">From the workbook</option>
                    {monthNames(data.user.locale).map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
                  </select>
                </Field>
              </div>

              {/* Upload Dropzone */}
              <div
                className={`mt-6 border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
                  onboardFromFile.isPending
                    ? 'border-accent bg-accent-soft/30'
                    : 'border-line hover:border-accent hover:bg-subtle/50'
                }`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const droppedFile = e.dataTransfer.files[0];
                  if (droppedFile) handleFileDrop(droppedFile);
                }}
              >
                {onboardFromFile.isPending ? (
                  <div className="flex flex-col items-center justify-center py-4">
                    <Loader2 size={36} className="animate-spin text-accent" />
                    <p className="mt-3 text-sm font-semibold text-ink">{uploadStatus}</p>
                    
                  </div>
                ) : (
                  <label className="cursor-pointer flex flex-col items-center justify-center">
                    <div className="size-12 rounded-full bg-accent/10 text-accent flex items-center justify-center mb-3">
                      <FileSpreadsheet size={24} />
                    </div>
                    <span className="text-sm font-semibold text-ink">
                      Click to choose or drag & drop financial workbook
                    </span>
                    <span className="mt-1 text-xs text-ink-2">
                      Supports .xlsx workbooks (up to 40 sheets) or standard CSV trial balances
                    </span>
                    <input
                      type="file"
                      accept=".xlsx,.csv"
                      className="hidden"
                      onChange={(e) => {
                        const selected = e.target.files?.[0];
                        if (selected) handleFileDrop(selected);
                        e.target.value = '';
                      }}
                    />
                    <span className="mt-4 btn btn-primary text-xs">
                      Select File
                    </span>
                  </label>
                )}
              </div>

              <FormError error={onboardFromFile.error} />

              {/* Features list */}
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-line pt-4 text-xs text-ink-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                  <span>Auto-detects Company Profile</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                  <span>Deterministic Double-Entry Posting</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                  <span>11 Valuation & Risk Models Built</span>
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* Tab 2: Manual Setup */}
        {activeTab === 'manual' && (
          <Card>
            <form onSubmit={handleManualSubmit} className="p-6 space-y-4">
              <div>
                <h3 className="font-semibold text-ink text-[15px]">Manual Entity Creation</h3>
                <p className="text-xs text-ink-2 mt-0.5">
                  Set up an empty legal entity. You can post journal entries manually or upload statements later.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="sm:col-span-2">
                  <Field label="Company Legal Name">
                    <input
                      required
                      placeholder="e.g. ABC Demo Private Limited"
                      className="field w-full"
                      value={form.name}
                      onChange={setFormField('name')}
                    />
                  </Field>
                </div>

                <Field label="Jurisdiction / Country">
                  <select
                    required
                    className="field w-full"
                    value={form.jurisdictionCode}
                    onChange={setFormField('jurisdictionCode')}
                  >
                    <option value="" disabled>Choose…</option>
                    {data.jurisdictions.map((j) => (
                      <option key={j.code} value={j.code}>
                        {j.name} ({j.code})
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Accounting Standard">
                  <select
                    required
                    className="field w-full"
                    value={form.standardCode}
                    onChange={setFormField('standardCode')}
                  >
                    <option value="" disabled>Choose…</option>
                    {data.standards.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Functional Currency">
                  <select
                    required
                    className="field w-full"
                    value={form.functionalCurrency}
                    onChange={setFormField('functionalCurrency')}
                  >
                    <option value="" disabled>Choose…</option>
                    {data.currencies.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Fiscal Year Starts In">
                  <select
                    required
                    className="field w-full"
                    value={form.fiscalYearStartMonth}
                    onChange={setFormField('fiscalYearStartMonth')}
                  >
                    <option value="" disabled>Choose…</option>
                    {monthNames(data.user.locale).map((m, i) => (
                      <option key={m} value={String(i + 1)}>{m}</option>
                    ))}
                  </select>
                </Field>
              </div>

              <FormError error={createEntity.error} />

              <div className="pt-3 border-t border-line flex justify-end">
                <button
                  type="submit"
                  disabled={createEntity.isPending || Object.values(form).some((v) => !v.trim())}
                  className="btn btn-primary inline-flex items-center gap-2"
                >
                  {createEntity.isPending && <Loader2 size={15} className="animate-spin" />}
                  <span>{createEntity.isPending ? 'Creating Company…' : 'Create Company & Open Workspace'}</span>
                </button>
              </div>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}
