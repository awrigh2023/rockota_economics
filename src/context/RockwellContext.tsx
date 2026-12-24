// Shared context that lets the globally-mounted Rockwell dock see what the user
// is doing in the app — specifically, which notebook is open and which datasets
// are available. NotebookEditor registers itself here; RockwellDock reads it.

import { createContext, useContext, useState, ReactNode } from 'react';

export interface Dataset {
  util: string;
  code: string;
  title: string;
}

export interface OpenNotebook {
  path: string;
  title: string;
  getCode: () => string;              // current notebook, serialized to markdown
   insertCell: (kind: 'python' | 'markdown', source: string) => void; // append a cell
}

interface RockwellContextValue {
  openNotebook: OpenNotebook | null;
  setOpenNotebook: (n: OpenNotebook | null) => void;
  datasets: Dataset[];
  setDatasets: (d: Dataset[]) => void;
}

const RockwellContext = createContext<RockwellContextValue | null>(null);

export function RockwellProvider({ children }: { children: ReactNode }) {
  const [openNotebook, setOpenNotebook] = useState<OpenNotebook | null>(null);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  return (
    <RockwellContext.Provider value={{ openNotebook, setOpenNotebook, datasets, setDatasets }}>
      {children}
    </RockwellContext.Provider>
  );
}

// Safe outside a provider: returns inert values so a consumer never crashes.
export function useRockwell(): RockwellContextValue {
  const ctx = useContext(RockwellContext);
  if (!ctx) {
    return { openNotebook: null, setOpenNotebook: () => {}, datasets: [], setDatasets: () => {} };
  }
  return ctx;
}
