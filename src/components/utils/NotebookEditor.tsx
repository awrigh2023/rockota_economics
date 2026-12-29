// --- react libraries ---
import { useEffect, useMemo, useRef, useState } from "react";

// --- helpers ---
import { listUtils, listTables } from "../../lib/api";
import { vaultRead, vaultWrite } from "../../lib/vault-api";
import {
  Cell,
  parseNotebook,
  serializeNotebook,
  emptyCell,
  notebookTitle,
} from "../../lib/notebook";
import { useRockwell } from "../../context/RockwellContext";

// --- code editor ---
import CodeMirror from "@uiw/react-codemirror";
import { python } from "@codemirror/lang-python";
import {
  autocompletion,
  type CompletionContext,
} from "@codemirror/autocomplete";

// --- markdown rendering ---
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";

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

interface NotebookEditorProps {
  path: string;
  token: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  py: any;
  ready: boolean;
  onSaved?: () => void;
  dirtyRef?: { current: boolean }; // tells the page about unsaved changes
}

// The editor currently on screen for each notebook path, so a Rockwell reply
// that finishes late can find it (or know that it's closed).
type PlaceCell = (cells: Cell[]) => Cell[];
const liveEditors = new Map<string, (place: PlaceCell) => void>();

export default function NotebookEditor({
  path,
  token,
  py,
  ready,
  onSaved,
  dirtyRef,
}: NotebookEditorProps) {
  const [cells, setCells] = useState<Cell[]>([]);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false); // hide all editors, show only output

  const { setOpenNotebook, setDatasets } = useRockwell();

  // Keep a live ref to cells so the registered getCode() always serializes the latest.
  const cellsRef = useRef<Cell[]>([]);
  useEffect(() => {
    cellsRef.current = cells;
  }, [cells]);

  // Register this notebook with the Rockwell dock while it's open.
  useEffect(() => {
    const insertHere = (place: PlaceCell) => {
      setCells(place);
      setDirty(true);
    };
    liveEditors.set(path, insertHere);

    // If this notebook is closed when the reply lands, add the cells to its file.
    const late: PlaceCell[] = [];
    const flushLate = async () => {
      await Promise.resolve(); // let every cell in the reply queue up first
      const batch = late.splice(0);
      try {
        if (!token) throw new Error("Not signed in");
        const doc = await vaultRead(path, token);
        const next = batch.reduce(
          (cs, place) => place(cs),
          parseNotebook(doc.content || ""),
        );
        await vaultWrite(path, serializeNotebook(next), token);
      } catch (e) {
        alert(`Could not add cells to "${notebookTitle(path)}": ${String(e)}`);
      }
    };

    setOpenNotebook({
      path,
      title: notebookTitle(path),
      getCode: () => serializeNotebook(cellsRef.current),
      insertCell: (kind, source, position = "end") => {
        const cell = { ...emptyCell(kind), source };
        const place: PlaceCell = (cs) => {
          if (position === "top") return [cell, ...cs];
          const i =
            position === "before-code"
              ? cs.findIndex((c) => c.kind === "python")
              : -1;
          return i >= 0
            ? [...cs.slice(0, i), cell, ...cs.slice(i)]
            : [...cs, cell];
        };
        const insertLive = liveEditors.get(path);
        if (insertLive) insertLive(place);
        else if (late.push(place) === 1) void flushLate();
      },
    });
    return () => {
      if (liveEditors.get(path) === insertHere) liveEditors.delete(path);
      setOpenNotebook(null);
    };
  }, [path, token, setOpenNotebook]);

  // Unsaved changes: tell the page, and warn before a refresh or tab close.
  useEffect(() => {
    if (!dirty) return;
    if (dirtyRef) dirtyRef.current = true;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      if (dirtyRef) dirtyRef.current = false;
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty, dirtyRef]);

  // Load + parse the notebook whenever the path changes.

  // Load + parse the notebook whenever the path changes.
  useEffect(() => {
    let abort = false;
    setLoading(true);
    setLoadError(null);
    setHidden({});
    vaultRead(path, token)
      .then((doc) => {
        if (abort) return;
        setCells(parseNotebook(doc.content || ""));
        setDirty(false);
      })
      .catch((e) => {
        if (!abort) setLoadError(String(e));
      })
      .finally(() => {
        if (!abort) setLoading(false);
      });
    return () => {
      abort = true;
    };
  }, [path, token]);

  // --- dataset catalog for rk.load(...) completion ---
  const [catalog, setCatalog] = useState<
    { util: string; code: string; title: string }[]
  >([]);
  useEffect(() => {
    if (!token) return;
    (async () => {
      try {
        const utils = await listUtils(token);
        const res = await Promise.allSettled(
          utils.map((u) => listTables(token, u.id)),
        );
        const cat: { util: string; code: string; title: string }[] = [];
        res.forEach((r, i) => {
          if (r.status === "fulfilled")
            for (const t of r.value)
              cat.push({
                util: utils[i].id,
                code: t.code,
                title: t.title || t.code,
              });
        });
        setCatalog(cat);
        setDatasets(cat);
      } catch {
        /* no catalog */
      }
    })();
  }, [token]);

  const catalogRef = useRef<{ util: string; code: string; title: string }[]>(
    [],
  );
  useEffect(() => {
    catalogRef.current = catalog;
  }, [catalog]);

  // --- cell mutations (all flag the notebook dirty) ---
  const updateSource = (id: string, value: string) => {
    setCells((cs) =>
      cs.map((x) => (x.id === id ? { ...x, source: value } : x)),
    );
    setDirty(true);
  };
  const setKind = (id: string, kind: "python" | "markdown") => {
    setCells((cs) => cs.map((c) => (c.id === id ? { ...c, kind } : c)));
    setDirty(true);
  };
  const addCell = (kind: "python" | "markdown" = "python") => {
    setCells((cs) => [...cs, emptyCell(kind)]);
    setDirty(true);
  };
  const deleteCell = (id: string) => {
    setCells((cs) => cs.filter((c) => c.id !== id));
    setDirty(true);
  };
  const moveCell = (id: string, dir: -1 | 1) => {
    setCells((cs) => {
      const i = cs.findIndex((c) => c.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= cs.length) return cs;
      const next = [...cs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    setDirty(true);
  };
  const toggleHidden = (id: string) =>
    setHidden((h) => ({ ...h, [id]: !h[id] }));

  // CodeMirror: Python highlighting + rk.load dataset completion.
  const cmExtensions = useMemo(() => {
    const rkSource = (ctx: CompletionContext) => {
      const before = ctx.state.sliceDoc(0, ctx.pos);
      const m = before.match(/rk\.load\(([^)]*)$/);
      if (!m) return null;
      const q = m[1].replace(/["'\s]/g, "").toLowerCase();
      const options = catalogRef.current
        .filter((d) =>
          `${d.title} ${d.util} ${d.code}`.toLowerCase().includes(q),
        )
        .slice(0, 50)
        .map((d) => ({
          label: `"${d.util}", "${d.code}"`,
          detail: d.title,
          apply: `"${d.util}", "${d.code}"`,
        }));
      return { from: ctx.pos - m[1].length, options, filter: false };
    };
    return [python(), autocompletion({ override: [rkSource] })];
  }, []);

  const runCell = async (id: string) => {
    const cell = cells.find((c) => c.id === id);
    if (!py || !cell) return;
    setCells((cs) =>
      cs.map((c) => (c.id === id ? { ...c, running: true } : c)),
    );
    let out = "";
    let imgs: string[] = [];
    try {
      py.setStdout({
        batched: (s: string) => {
          out += s + "\n";
        },
      });
      const res = await py.runPythonAsync(cell.source);
      if (res !== undefined) out += String(res);
      const figs = await py.runPythonAsync(FIG_CAPTURE);
      imgs = figs ? figs.toJs() : [];
    } catch (e) {
      out = String(e);
    }
    setCells((cs) =>
      cs.map((c) =>
        c.id === id ? { ...c, output: out, images: imgs, running: false } : c,
      ),
    );
  };

  const save = async () => {
    if (!token || saving) return;
    setSaving(true);
    try {
      await vaultWrite(path, serializeNotebook(cells), token);
      setDirty(false);
      onSaved?.();
    } catch (e) {
      alert("Save failed: " + String(e));
    } finally {
      setSaving(false);
    }
  };

  // Save as PDF: run every code cell for fresh output, then open the print
  // dialog. The print stylesheet hides editors/controls so only the markdown
  // and code outputs show. (Choose "Save as PDF" as the destination.)
  const [printing, setPrinting] = useState(false);
  const saveAsPdf = async () => {
    if (!ready || printing) return;
    setPrinting(true);
    try {
      for (const c of cellsRef.current) {
        if (c.kind === "python" && c.source.trim()) await runCell(c.id);
      }
      await new Promise((r) => setTimeout(r, 200)); // let fresh output paint
      window.print();
    } finally {
      setPrinting(false);
    }
  };

  // Cmd/Ctrl+S to save.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cells, token, saving]);

  if (loading)
    return <div className="p-8 text-[#9FB0C0]">Loading notebook…</div>;
  if (loadError)
    return (
      <div className="p-8 text-[#E24B4A]">Could not open: {loadError}</div>
    );

  return (
    <div className="w-full">
      <style>{`.util-md h1{font-size:1.3em;font-weight:700;margin:.4em 0}.util-md h2{font-size:1.15em;font-weight:700;margin:.4em 0}.util-md h3{font-weight:700;margin:.3em 0}.util-md p{margin:.4em 0}.util-md ul,.util-md ol{margin:.4em 0;padding-left:1.4em}.util-md ul{list-style:disc}.util-md ol{list-style:decimal}.util-md code{background:rgba(255,255,255,.08);padding:0 4px;border-radius:4px;font-size:.92em}.util-md a{color:#2DB9B9;text-decoration:underline}.util-md blockquote{border-left:3px solid #2DB9B9;padding-left:.8em;color:#9FB0C0;margin:.4em 0}`}</style>
      <style>{`@media print {
        header, footer, .nb-dock, .nb-tree, .nb-noprint, .nb-cellbar, .nb-addcell, .cm-editor { display: none !important; }
        body { background: #fff !important; }
        .nb-cell { border: none !important; background: #fff !important; margin: 0 0 14px !important; }
        .nb-cell, .nb-cell *, h1 { color: #000 !important; }
        .nb-cell pre { background: #f6f6f6 !important; color: #111 !important; border: 1px solid #ddd !important; }
        .util-md a { color: #0645ad !important; }
        img { max-width: 100% !important; break-inside: avoid; }
        .nb-printonly { display: flex !important; align-items: center; justify-content: space-between; border-bottom: 2px solid #008080; padding-bottom: 10px; margin-bottom: 18px; }
        .nb-printonly img { height: 40px !important; width: auto !important; }
        .nb-printonly .nb-date { color: #333 !important; font-size: 13px; }
      }`}</style>

      <div className="nb-printonly" style={{ display: "none" }}>
        <img src="/brand/rockota-logo.svg" alt="Rockota" />
        <span className="nb-date">
          {new Date().toLocaleDateString("en-US", {
            year: "numeric",
            month: "long",
            day: "numeric",
          })}
        </span>
      </div>
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">{notebookTitle(path)}</h1>
          <span className="text-xs text-[#6A7888] nb-noprint">
            {ready ? "Python ready" : "Loading Python…"}
          </span>{" "}
        </div>
        <div className="flex items-center gap-3 nb-noprint">
          {dirty && <span className="text-xs text-[#C9A227]">Unsaved</span>}
          <button
            onClick={() => setPreview((p) => !p)}
            className="text-xs px-3 py-1.5 rounded-md border border-[#223041] text-[#9FB0C0] hover:text-white hover:border-[#2DB9B9]/50 transition-colors"
          >
            {preview ? "Edit" : "Preview"}
          </button>
          <button
            onClick={saveAsPdf}
            disabled={!ready || printing}
            className="text-xs px-3 py-1.5 rounded-md border border-[#223041] text-[#9FB0C0] hover:text-white hover:border-[#2DB9B9]/50 disabled:opacity-40 transition-colors"
          >
            {printing ? "Preparing…" : "Save as PDF"}
          </button>
          <button
            onClick={save}
            disabled={!dirty || saving}
            className="text-xs px-3 py-1.5 rounded-md bg-[#008080] text-white hover:bg-[#006666] disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      {cells.map((c) => (
        <div
          key={c.id}
          className="nb-cell rounded-xl border border-[#223041] bg-[#101826] mb-4 overflow-hidden"
        >
          {" "}
          {!hidden[c.id] && !preview && (
            <CodeMirror
              value={c.source}
              onChange={(v) => updateSource(c.id, v)}
              extensions={c.kind === "python" ? cmExtensions : []}
              theme="dark"
              basicSetup={{
                lineNumbers: c.kind === "python",
                foldGutter: false,
                highlightActiveLine: false,
              }}
              className="text-sm"
            />
          )}
          {c.kind === "markdown" && c.source.trim() && (
            <div className="util-md border-t border-[#223041] px-4 py-3 text-sm text-[#C7D3DF]">
              <ReactMarkdown
                remarkPlugins={[remarkGfm, remarkMath]}
                rehypePlugins={[rehypeKatex]}
              >
                {c.source}
              </ReactMarkdown>
            </div>
          )}
          <div
            className={`nb-cellbar flex items-center justify-between border-t border-[#223041] px-4 py-2${preview ? " hidden" : ""}`}
          >
            {" "}
            <div className="flex items-center gap-3">
              <select
                value={c.kind}
                onChange={(e) =>
                  setKind(c.id, e.target.value as "python" | "markdown")
                }
                className="text-xs bg-[#101826] border border-[#223041] rounded px-1.5 py-1 text-[#9FB0C0] outline-none"
              >
                <option value="python">Code</option>
                <option value="markdown">Text</option>
              </select>
              <button
                onClick={() => toggleHidden(c.id)}
                className="text-xs text-[#6A7888] hover:text-white transition-colors"
              >
                {hidden[c.id] ? "Edit" : "Hide editor"}
              </button>
              <button
                onClick={() => moveCell(c.id, -1)}
                title="Move up"
                className="text-xs text-[#6A7888] hover:text-white transition-colors"
              >
                ↑
              </button>
              <button
                onClick={() => moveCell(c.id, 1)}
                title="Move down"
                className="text-xs text-[#6A7888] hover:text-white transition-colors"
              >
                ↓
              </button>
              <button
                onClick={() => deleteCell(c.id)}
                className="text-xs text-[#6A7888] hover:text-[#E24B4A] transition-colors"
              >
                Delete
              </button>
            </div>
            {c.kind === "python" && (
              <button
                onClick={() => runCell(c.id)}
                disabled={!ready || c.running}
                className="text-xs px-3 py-1.5 rounded-md bg-[#008080] text-white hover:bg-[#006666] disabled:opacity-50"
              >
                {c.running ? "Running…" : "Run"}
              </button>
            )}
          </div>
          {c.output && (
            <pre className="text-sm font-mono text-[#9FB0C0] border-t border-[#223041] p-4 whitespace-pre-wrap">
              {c.output}
            </pre>
          )}
          {c.images.map((img, i) => (
            <img
              key={i}
              src={`data:image/png;base64,${img}`}
              alt="plot"
              className="block w-full border-t border-[#223041] bg-white"
            />
          ))}
        </div>
      ))}

      <div className={`nb-addcell flex gap-3${preview ? " hidden" : ""}`}>
        {" "}
        <button
          onClick={() => addCell("python")}
          className="text-sm px-4 py-2 rounded-lg border border-[#223041] text-[#9FB0C0] hover:text-white hover:border-[#2DB9B9]/50 transition-colors"
        >
          + Code
        </button>
        <button
          onClick={() => addCell("markdown")}
          className="text-sm px-4 py-2 rounded-lg border border-[#223041] text-[#9FB0C0] hover:text-white hover:border-[#2DB9B9]/50 transition-colors"
        >
          + Text
        </button>
      </div>
    </div>
  );
}
