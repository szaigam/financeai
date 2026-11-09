'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export function useDimensions() {
  const { dimensionTypes } = useWorkspace();
  const query = useQuery<any[]>({ queryKey: ['dimensions'], queryFn: () => api('/dimensions') });
  const active = (query.data ?? []).filter((d) => d.is_active);
  return { active, types: dimensionTypes.filter((t) => active.some((d) => d.type_code === t.code)) };
}

/** One select per dimension type in use. A line holds at most one value of each type. */
export function DimensionSelects({ value, onChange, label }: { value: string[]; onChange: (ids: string[]) => void; label: string }) {
  const { active, types } = useDimensions();
  const typeOf = (id: string) => active.find((d) => d.id === id)?.type_code;
  return (
    <div className="flex flex-wrap gap-2">
      {types.map((type) => (
        <select
          key={type.code} className="field" aria-label={`${label} ${type.label}`}
          value={value.find((id) => typeOf(id) === type.code) ?? ''}
          onChange={(e) => {
            const others = value.filter((id) => typeOf(id) !== type.code);
            onChange(e.target.value ? [...others, e.target.value] : others);
          }}
        >
          <option value="">{type.label}</option>
          {active.filter((d) => d.type_code === type.code).map((d) => <option key={d.id} value={d.id}>{d.code} {d.name}</option>)}
        </select>
      ))}
    </div>
  );
}
