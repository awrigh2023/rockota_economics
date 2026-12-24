// --- React libraries ---
import { useEffect, useMemo, useRef, useState } from 'react';

// --- shared contexts ---
import { useAuth } from '../context/AuthContext';

// --- helpers ---
import { getTable, getTablePage, listUtils, listTables } from '../lib/api';

// --- code editor ---
import CodeMirror from '@uiw/react-codemirror';
import { python } from '@codemirror/lang-python';
import { autocompletion, type CompletionContext } from '@codemirror/autocomplete';

// Minimal notebook spike: a typed cell that runs Python via Pyodide (CPython
// in WebAssembly). `kind` is here from day one so markdown/R/SQL slot in later.
const PYODIDE_VERSION = 'v0.26.4';

// After a cell runs, grab any matplotlib figures as base64 PNGs.
const FIG_CAPTURE = `
import matplotlib.pyplot as _plt, io as _io, base64 as _b64
_out = []
for _n in _plt.get_fignums():
    _buf = _io.BytesIO()
    _plt.figure(_n).savefig(_buf, format='png', bbox_inches='tight', dpi=100)
    _out.append(_b64.b64encode(_buf.getvalue()).decode())
_plt.close('all')
_out
`;

// Defines `rk` in Python: `df = await rk.load("util", "code")` pulls a dataset
// from the Data layer into a pandas DataFrame.
const RK_SETUP = `
import json
import pandas as pd
import _rkjs

class _RK:
    async def load(self, util, code):
        rows = json.loads(await _rkjs.fetchTable(util, code))
        return pd.DataFrame(rows)

rk = _RK()
`;

interface Cell { id: string; kind: 'python' | 'markdown'; source: string; output: string; images: string[]; running: boolean; }

export default function UtilsPage() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pyodideRef = useRef<any>(null);
  const { token } = useAuth();
  const tokenRef = useRef(token);
  useEffect(() => { tokenRef.current = token; }, [token]);
  const [ready, setReady] = useState(false);
  const [cells, setCells] = useState<Cell[]>([
    {
      id: 'c1', kind: 'python',
      source: 'import numpy as np\nimport matplotlib.pyplot as plt\nx = np.linspace(0, 10, 100)\nplt.plot(x, np.sin(x))\nplt.title("hello from Pyodide")',
      output: '', images: [], running: false,
    },
  ]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const w = window as any;
      if (!w.loadPyodide) {
        await new Promise<void>((resolve, reject) => {
          const s = document.createElement('script');
          s.src = `https://cdn.jsdelivr.net/pyodide/${PYODIDE_VERSION}/full/pyodide.js`;
          s.onload = () => resolve();
          s.onerror = () => reject(new Error('pyodide load failed'));
          document.head.appendChild(s);
        });
      }
      const py = await w.loadPyodide({ indexURL: `https://cdn.jsdelivr.net/pyodide/${PYODIDE_VERSION}/full/` });
            await py.loadPackage(['numpy', 'matplotlib', 'pandas']);
      await py.runPythonAsync("import matplotlib; matplotlib.use('AGG')");
      py.registerJsModule('_rkjs', {
        fetchTable: async (util: string, code: string) => {
          const tok = tokenRef.current;
          if (!tok) throw new Error('Not signed in');
          // Non-paged tables serve rows via /api/table; large paged tables via /api/table/page.
          let rows: Record<string, unknown>[] = [];
          try { rows = (await getTable(tok, util, code)).rows || []; } catch { /* try paged next */ }
          if (rows.length === 0) {
            try { rows = (await getTablePage(tok, util, code, 0, 500000)).rows || []; } catch { /* */ }
          }
          return JSON.stringify(rows);
        },
      });
      await py.runPythonAsync(RK_SETUP);
      if (!cancelled) { pyodideRef.current = py; setReady(true); }
    })();
    return () => { cancelled = true; };
  }, []);

  const runCell = async (id: string) => {
    const py = pyodideRef.current;
    const cell = cells.find((c) => c.id === id);
    if (!py || !cell) return;
    setCells((cs) => cs.map((c) => (c.id === id ? { ...c, running: true } : c)));
    let out = '';
    let imgs: string[] = [];
    try {
      py.setStdout({ batched: (s: string) => { out += s + '\n'; } });
      const res = await py.runPythonAsync(cell.source);
      if (res !== undefined) out += String(res);
      const figs = await py.runPythonAsync(FIG_CAPTURE);
      imgs = figs ? figs.toJs() : [];
    } catch (e) { out = String(e); }
    setCells((cs) => cs.map((c) => (c.id === id ? { ...c, output: out, images: imgs, running: false } : c)));
  };

  const newId = () => 'c' + Math.random().toString(36).slice(2, 9);
  const addCell = () =>
  setCells((cs) => [...cs, { id: newId(), kind: 'python', source: '', output: '', images: [], running: false }]);
  const deleteCell = (id: string) => setCells((cs) => cs.filter((c) => c.id !== id));

  // Dataset catalog for the "Load a dataset" suggestions.
  const [catalog, setCatalog] = useState<{ util: string; code: string; title: string }[]>([]);
  useEffect(() => {
    if (!token) return;
    (async () => {
      try {
        const utils = await listUtils(token);
        const res = await Promise.allSettled(utils.map((u) => listTables(token, u.id)));
        const cat: { util: string; code: string; title: string }[] = [];
        res.forEach((r, i) => { if (r.status === 'fulfilled') for (const t of r.value) cat.push({ util: utils[i].id, code: t.code, title: t.title || t.code }); });
        setCatalog(cat);
      } catch { /* no catalog */ }
    })();
  }, [token]);

    // Keep a live ref to the catalog so CodeMirror's completion source always sees the latest.
  const catalogRef = useRef<{ util: string; code: string; title: string }[]>([]);
  useEffect(() => { catalogRef.current = catalog; }, [catalog]);

  const updateSource = (id: string, value: string) =>
    setCells((cs) => cs.map((x) => (x.id === id ? { ...x, source: value } : x)));

  // CodeMirror: Python highlighting + rk.load dataset completion (fires inside "rk.load(").
  const cmExtensions = useMemo(() => {
    const rkSource = (ctx: CompletionContext) => {
      const before = ctx.state.sliceDoc(0, ctx.pos);
      const m = before.match(/rk\.load\(([^)]*)$/);
      if (!m) return null;
      const q = m[1].replace(/["'\s]/g, '').toLowerCase();
      const options = catalogRef.current
        .filter((d) => `${d.title} ${d.util} ${d.code}`.toLowerCase().includes(q))
        .slice(0, 50)
        .map((d) => ({ label: `"${d.util}", "${d.code}"`, detail: d.title, apply: `"${d.util}", "${d.code}"` }));
      return { from: ctx.pos - m[1].length, options, filter: false };
    };
    return [python(), autocompletion({ override: [rkSource] })];
  }, []);
  return (
    <div className="w-full min-h-[calc(100vh-73px)] bg-[#0C1118] text-[#E8EEF4]">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <h1 className="text-3xl font-bold mb-1">Utils</h1>
        <p className="text-[#9FB0C0] mb-8">{ready ? 'Python ready.' : 'Loading Python…'}</p>
                {cells.map((c) => (
          <div key={c.id} className="rounded-xl border border-[#223041] bg-[#101826] mb-4 overflow-hidden">
            
            <CodeMirror
              value={c.source}
              onChange={(v) => updateSource(c.id, v)}
              extensions={cmExtensions}
              theme="dark"
              basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false }}
              className="text-sm"
            />


            <div className="flex items-center justify-between border-t border-[#223041] px-4 py-2">
                <div className="flex items-center gap-3">
                <span className="text-xs text-[#6A7888]">{c.kind}</span>
                <button onClick={() => deleteCell(c.id)} className="text-xs text-[#6A7888] hover:text-[#E24B4A] transition-colors">Delete</button>
              </div>
              <button
                onClick={() => runCell(c.id)}
                disabled={!ready || c.running}
                className="text-xs px-3 py-1.5 rounded-md bg-[#008080] text-white hover:bg-[#006666] disabled:opacity-50"
              >
                {c.running ? 'Running…' : 'Run'}
              </button>
            </div>
            {c.output && (
              <pre className="text-sm font-mono text-[#9FB0C0] border-t border-[#223041] p-4 whitespace-pre-wrap">{c.output}</pre>
            )}
            {c.images.map((img, i) => (
              <img key={i} src={`data:image/png;base64,${img}`} alt="plot" className="block w-full border-t border-[#223041] bg-white" />
            ))}
          </div>
              ))}
        <button
          onClick={addCell}
          className="text-sm px-4 py-2 rounded-lg border border-[#223041] text-[#9FB0C0] hover:text-white hover:border-[#2DB9B9]/50 transition-colors"
        >
          + Add cell
        </button>
      </div>
    </div>
  );
}