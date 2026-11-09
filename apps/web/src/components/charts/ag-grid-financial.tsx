'use client';

import React, { useMemo } from 'react';
import { AgGridReact } from 'ag-grid-react';
import { AllCommunityModule, ModuleRegistry, type ColDef } from 'ag-grid-community';

// Register AG Grid Community modules
ModuleRegistry.registerModules([AllCommunityModule]);

interface AgGridFinancialProps {
  rowData: any[];
  columnDefs: ColDef[];
  height?: number | string;
  className?: string;
  title?: string;
}

export function AgGridFinancial({
  rowData,
  columnDefs,
  height = 320,
  className = '',
  title,
}: AgGridFinancialProps) {
  const defaultColDef = useMemo<ColDef>(() => ({
    sortable: true,
    filter: true,
    resizable: true,
    flex: 1,
    minWidth: 100,
  }), []);

  return (
    <div className={`w-full ${className}`}>
      {title && (
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-[13px] font-bold text-[#172B4D]">{title}</h3>
          <span className="text-[11px] text-[#64748B]">{rowData.length} records</span>
        </div>
      )}
      <div
        className="w-full overflow-hidden rounded-xl border border-[#E2E8F0] shadow-2xs"
        style={{ height }}
      >
        <AgGridReact
          rowData={rowData}
          columnDefs={columnDefs}
          defaultColDef={defaultColDef}
          animateRows={false}
          headerHeight={34}
          rowHeight={32}
        />
      </div>
    </div>
  );
}
