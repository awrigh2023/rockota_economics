// --- React libraries ---
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { getTable, getTablePage } from "../lib/api";
import { vaultList } from "../lib/vault-api";
import UtilsTree from "../components/utils/UtilsTree";
import NotebookEditor from "../components/utils/NotebookEditor";

const PYODIDE_VERSION = "v0.26.4";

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

export default function UtilsPage() {
  const { token } = useAuth();
  const tokenRef = useRef(token);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const [ready, setReady] = useState(false);
  const [py, setPy] = useState<unknown>(null);

  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const dirtyRef = useRef(false); // set by NotebookEditor while there are unsaved changes
  const openNotebook = (path: string) => {
    if (
      path !== selectedPath &&
      dirtyRef.current &&
      !window.confirm(
        "This notebook has unsaved changes. Leave without saving?",
      )
    )
      return;
    setSelectedPath(path);
  };
  const [refreshKey, setRefreshKey] = useState(0);
  const [utilsRoot, setUtilsRoot] = useState<string | null>(null);

  // Resolve the user's utils/ root from their private vault paths. Falls back
  // to the single-user default that mirrors the backend (ROCKOTA_VAULT_USER_KEY).
  useEffect(() => {
    if (!token) return;
    vaultList(token)
      .then((j) => {
        const priv = (j.files || [])
          .map((f) => f.path)
          .find((p) => /^notes\/users\/[^/]+\//.test(p));
        const m = priv?.match(/^(notes\/users\/[^/]+\/)/);
        setUtilsRoot((m ? m[1] : "notes/users/andrew/") + "utils/");
      })
      .catch(() => setUtilsRoot("notes/users/andrew/utils/"));
  }, [token]);

  // Bootstrap Pyodide once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const w = window as any;
      if (!w.loadPyodide) {
        await new Promise<void>((resolve, reject) => {
          const s = document.createElement("script");
          s.src = `https://cdn.jsdelivr.net/pyodide/${PYODIDE_VERSION}/full/pyodide.js`;
          s.onload = () => resolve();
          s.onerror = () => reject(new Error("pyodide load failed"));
          document.head.appendChild(s);
        });
      }
      const pyodide = await w.loadPyodide({
        indexURL: `https://cdn.jsdelivr.net/pyodide/${PYODIDE_VERSION}/full/`,
      });
      await pyodide.loadPackage(["numpy", "matplotlib", "pandas"]);
      await pyodide.runPythonAsync("import matplotlib; matplotlib.use('AGG')");
      pyodide.registerJsModule("_rkjs", {
        fetchTable: async (util: string, code: string) => {
          const tok = tokenRef.current;
          if (!tok) throw new Error("Not signed in");
          // Small tables arrive whole. An unknown name throws here.
          const table = await getTable(tok, util, code);
          if (!table.paged) return JSON.stringify(table.rows);

          // Large tables: the server sends at most 1,000 rows per request, so
          // fetch every page, a few at a time, keeping them in order.
          const SIZE = 1000;
          const first = await getTablePage(tok, util, code, 0, SIZE);
          const rows = [...first.rows];
          for (let start = SIZE; start < first.total; start += SIZE * 6) {
            const batch = [];
            for (let i = 0; i < 6 && start + i * SIZE < first.total; i++)
              batch.push(getTablePage(tok, util, code, start + i * SIZE, SIZE));
            for (const page of await Promise.all(batch))
              rows.push(...page.rows);
          }
          return JSON.stringify(rows);
        },
      });
      await pyodide.runPythonAsync(RK_SETUP);
      if (!cancelled) {
        setPy(pyodide);
        setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="w-full min-h-[calc(100vh-73px)] bg-[#0C1118] text-[#E8EEF4] flex">
      <div className="w-64 shrink-0 nb-tree">
        {utilsRoot && (
          <UtilsTree
            token={token}
            utilsRoot={utilsRoot}
            selectedPath={selectedPath}
            onSelect={openNotebook}
            refreshKey={refreshKey}
            onRequestRefresh={() => setRefreshKey((k) => k + 1)}
            onDeleted={(p) => {
              if (p === selectedPath) setSelectedPath(null);
            }}
          />
        )}
      </div>
      <div className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-4xl mx-auto px-6 lg:px-8 py-10">
          {selectedPath ? (
            <NotebookEditor
              key={selectedPath}
              dirtyRef={dirtyRef}
              path={selectedPath}
              token={token}
              py={py}
              ready={ready}
              onSaved={() => setRefreshKey((k) => k + 1)}
            />
          ) : (
            <div className="text-[#6A7888] mt-20 text-center">
              <p className="text-lg mb-1">No notebook open</p>
              <p className="text-sm">
                Pick one from the tree, or create a new notebook with +.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
