import Link from 'next/link';
import { canonical } from '@/lib/routes';

const TABS: [string, string][] = [
  ['position', 'Cash position'], ['forecast', 'Cash forecast'], ['stress', 'Liquidity stress'], ['facilities', 'Debt facilities'],
  ['covenants', 'Covenants'], ['holdings', 'Investments'], ['exposure', 'FX and rates'],
];

export function TreasuryTabs({ current }: { current: string }) {
  return (
    <nav aria-label="Treasury" className="mb-4 flex flex-wrap gap-1">
      {TABS.map(([key, label]) => (
        <Link key={key} href={canonical(`/treasury/${key}`)} aria-current={current === key ? 'page' : undefined} className={`btn ${current === key ? 'btn-primary' : ''}`}>{label}</Link>
      ))}
    </nav>
  );
}
