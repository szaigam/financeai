import { redirect } from 'next/navigation';

/** Data imports became the Excel / CSV connector, with field mapping and a sync log. */
export default function ImportsPage() {
  redirect('/integrations/files');
}
