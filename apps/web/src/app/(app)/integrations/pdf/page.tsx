'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Card, ErrorState, Field, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { readFile } from '@/lib/files';

/**
 * PDF statements enter through the statement upload: the text is read here, then mapping, checks and approval
 * happen on the upload page exactly as for a spreadsheet.
 */
export default function PdfPage() {
  const { entity } = useWorkspace();
  const router = useRouter();
  const options = useQuery<any>({ queryKey: ['statement-options'], queryFn: () => api('/statement-imports/options') });
  const catalog = useQuery<any>({ queryKey: ['connector-catalog'], queryFn: () => api('/connections/catalog') });
  const note = catalog.data?.connectors.find((c: any) => c.code === 'PDF')?.availability_note;
  const [form, setForm] = useState({ title: '', kindCode: '', frequencyCode: '' });
  const [file, setFile] = useState<File | null>(null);
  const start = useMutation<any, Error>({
    mutationFn: async () => {
      const kinds = options.data.kinds;
      const created = await api('/statement-imports', { method: 'POST', body: { entityId: entity.id, title: form.title, frequencyCode: form.frequencyCode || options.data.frequencies?.[0]?.code } });
      await api(`/statement-imports/${created.id}/files`, { method: 'POST', body: { kindCode: form.kindCode || kinds[0].code, fileName: file!.name, ...(await readFile(file!)) } });
      return created;
    },
    onSuccess: (r) => router.push(`/accounts/upload?import=${r.id}`),
  });
  return (
    <>
      <PageHeader title="PDF documents" description={`Read an income statement, balance sheet or cash flow from a PDF into ${entity.name}. You then check the lines and periods before anything posts.`} />
      <Card title="Read a PDF statement">
        {options.error && <ErrorState error={options.error} onRetry={() => options.refetch()} />}
        {!options.data && !options.error && <Skeleton rows={3} />}
        {options.data && (
          <form className="grid gap-3 p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
            <Field label="Title"><input required className="field w-full" placeholder="FY2025 audited accounts" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Statement">
              <select className="field w-full" value={form.kindCode} onChange={(e) => setForm({ ...form, kindCode: e.target.value })}>
                {options.data.kinds.map((k: any) => <option key={k.code} value={k.code}>{k.label}</option>)}
              </select>
            </Field>
            {options.data.frequencies && (
              <Field label="Each column covers">
                <select className="field w-full" value={form.frequencyCode} onChange={(e) => setForm({ ...form, frequencyCode: e.target.value })}>
                  {options.data.frequencies.map((f: any) => <option key={f.code} value={f.code}>{f.label}</option>)}
                </select>
              </Field>
            )}
            <Field label="PDF file"><input required type="file" accept=".pdf,application/pdf" className="field w-full" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
            <div className="sm:col-span-2"><button className="btn btn-primary" disabled={!file || start.isPending}>{start.isPending ? 'Reading…' : 'Read and continue'}</button></div>
            <FormError error={start.error} />
          </form>
        )}
        {note && <p className="px-4 pb-4 text-[13px] text-ink-2">{note} Each page of the PDF is read; one statement per upload works best.</p>}
      </Card>
    </>
  );
}
