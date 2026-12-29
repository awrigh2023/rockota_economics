// --- React libraries ---
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeftIcon,
  DownloadIcon,
  ExternalLinkIcon,
  SearchIcon,
} from "lucide-react";
import * as XLSX from "xlsx";

// --- shared contexts ---
import { useAuth } from "../context/AuthContext";

// --- shared components ---
import DatasetRefresh from "../components/DatasetRefresh";
import DatasetCode from "../components/DatasetCode";
import { isOwner } from "../lib/console";
import {
  getTable,
  getTablePage,
  getUtil,
  DataTable,
  UtilManifest,
  UtilSource,
} from "../lib/api";

type Row = Record<string, unknown>;
// Optional per-table links in a manifest; otherwise the util's sources are used.
type Manifest = UtilManifest & { table_sources?: Record<string, UtilSource[]> };

const PAGE_SIZE = 100;
const MAX_EXPORT = 100000;

// One dataset = one table: /data/:utilId/:code
export default function DatasetPage() {
  const { utilId = "", code = "" } = useParams();
  return <Dataset key={`${utilId}:${code}`} utilId={utilId} code={code} />;
}

function Dataset({ utilId, code }: { utilId: string; code: string }) {
  const { token, user } = useAuth();
  const [view, setView] = useState<"data" | "code">("data");
  const [table, setTable] = useState<DataTable | null>(null);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [remote, setRemote] = useState<{ rows: Row[]; total: number } | null>(
    null,
  );
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!token) return;
    getTable(token, utilId, code)
      .then(setTable)
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Failed to load dataset"),
      );
    getUtil(token, utilId)
      .then(setManifest)
      .catch(() => {
        /* table still works without it */
      });
  }, [token, utilId, code]);

  // Wait for a pause in typing before filtering.
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(input.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [input]);

  // Large tables stay on the server and arrive one page at a time.
  const paged = !!table?.paged;
  useEffect(() => {
    if (!token || !paged) return;
    let stale = false;
    getTablePage(
      token,
      utilId,
      code,
      page * PAGE_SIZE,
      PAGE_SIZE,
      query || undefined,
    )
      .then((r) => {
        if (!stale) setRemote(r);
      })
      .catch((e) => {
        if (!stale)
          setError(e instanceof Error ? e.message : "Failed to load rows");
      });
    return () => {
      stale = true;
    };
  }, [token, paged, utilId, code, page, query]);

  // Small tables are filtered and sorted here.
  const local = useMemo(() => {
    let rows = table?.rows ?? [];
    const q = query.toLowerCase();
    if (q)
      rows = rows.filter((r) =>
        Object.values(r).some((v) =>
          String(v ?? "")
            .toLowerCase()
            .includes(q),
        ),
      );
    if (sort) {
      rows = [...rows].sort((a, b) => {
        const x = a[sort.key],
          y = b[sort.key];
        if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1; // blanks last
        return (
          sort.dir *
          (typeof x === "number" && typeof y === "number"
            ? x - y
            : String(x).localeCompare(String(y)))
        );
      });
    }
    return rows;
  }, [table, query, sort]);

  const cols = table?.columns ?? [];
  const total = paged ? (remote?.total ?? 0) : local.length;
  const rows = paged
    ? (remote?.rows ?? [])
    : local.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const loading = !table || (paged && !remote);
  const sources = manifest?.table_sources?.[code] ?? manifest?.sources ?? [];

  const toggleSort = (key: string) => {
    setSort((s) =>
      s?.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 },
    );
    setPage(0);
  };

  const exportXlsx = async () => {
    if (!token) return;
    setExporting(true);
    try {
      let all: Row[] = local;
      if (paged) {
        all = [];
        while (all.length < total) {
          const r = await getTablePage(
            token,
            utilId,
            code,
            all.length,
            1000,
            query || undefined,
          );
          if (!r.rows.length) break;
          all.push(...r.rows);
        }
      }
      const ws = XLSX.utils.aoa_to_sheet([
        cols.map((c) => c.label ?? c.key),
        ...all.map((r) => cols.map((c) => r[c.key] ?? "")),
      ]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Data");
      XLSX.writeFile(wb, `${code}.xlsx`);
    } catch (e) {
      alert("Export failed: " + String(e));
    } finally {
      setExporting(false);
    }
  };

  const button =
    "inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#223041] text-xs text-[#9FB0C0] hover:text-white hover:border-[#2DB9B9]/50 disabled:opacity-40 disabled:pointer-events-none transition-colors";

  return (
    <div className="w-full min-h-[calc(100vh-73px)] bg-[#0C1118] text-[#E8EEF4]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <Link
          to="/data"
          className="inline-flex items-center gap-1.5 text-sm text-[#9FB0C0] hover:text-white mb-4"
        >
          <ArrowLeftIcon size={15} /> All datasets
        </Link>
        <h1 className="text-2xl font-bold mb-2">{table?.title ?? code}</h1>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[#6A7888] mb-6">
          <span>Source:</span>
          {sources.map((s) => (
            <a
              key={s.url}
              href={s.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[#2DB9B9] hover:underline"
            >
              {s.name} <ExternalLinkIcon size={13} />
            </a>
          ))}
          {!sources.length && <span>{manifest?.source ?? "Not listed"}</span>}
          <DatasetRefresh
            utilId={utilId}
            code={code}
            updatedAt={
              (table as (DataTable & { updated_at?: string }) | null)
                ?.updated_at
            }
            onRefreshed={() => {
              setTable(null); // reload from scratch, including large tables
              setRemote(null);
              getTable(token!, utilId, code)
                .then(setTable)
                .catch((e) => setError(String(e)));
            }}
          />
        </div>

        {isOwner(user) && (
          <div className="flex gap-5 mb-5 border-b border-[#223041] text-sm">
            {(["data", "code"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`pb-2 -mb-px border-b-2 capitalize transition-colors ${view === v ? "border-[#2DB9B9] text-white" : "border-transparent text-[#9FB0C0] hover:text-white"}`}
              >
                {v}
              </button>
            ))}
          </div>
        )}

        {view === "code" ? (
          <DatasetCode utilId={utilId} code={code} />
        ) : error ? (
          <p className="text-[#E24B4A]">{error}</p>
        ) : loading ? (
          <p className="text-[#9FB0C0]">Loading…</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <div className="relative">
                <SearchIcon
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6A7888]"
                />
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Filter rows…"
                  className="bg-[#101826] border border-[#223041] rounded-lg pl-9 pr-3 py-2 text-sm placeholder-[#6A7888] focus:outline-none focus:ring-1 focus:ring-[#2DB9B9]"
                />
              </div>
              <span className="text-xs text-[#6A7888]">
                {total.toLocaleString()} rows
              </span>
              <button
                onClick={exportXlsx}
                disabled={exporting || !total || total > MAX_EXPORT}
                className={`${button} ml-auto`}
              >
                <DownloadIcon size={14} />
                {exporting
                  ? "Exporting…"
                  : total > MAX_EXPORT
                    ? "Filter below 100,000 rows to export"
                    : "Excel"}
              </button>
            </div>

            <div className="overflow-auto max-h-[70vh] rounded-xl border border-[#223041] bg-[#101826]">
              <table className="min-w-full text-sm">
                <thead className="sticky top-0 bg-[#19232F]">
                  <tr>
                    {cols.map((c) => (
                      <th
                        key={c.key}
                        onClick={paged ? undefined : () => toggleSort(c.key)}
                        className={`px-3 py-2.5 text-left font-medium text-[#9FB0C0] whitespace-nowrap ${paged ? "" : "cursor-pointer select-none hover:text-white"}`}
                      >
                        {c.label ?? c.key}
                        {sort?.key === c.key && (sort.dir === 1 ? " ▲" : " ▼")}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className="border-t border-[#223041]">
                      {cols.map((c) => (
                        <td
                          key={c.key}
                          className="px-3 py-1.5 whitespace-nowrap"
                        >
                          {String(r[c.key] ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td
                        colSpan={cols.length || 1}
                        className="px-3 py-10 text-center text-[#6A7888]"
                      >
                        {query
                          ? "No rows match."
                          : "No data loaded for this dataset yet."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {pages > 1 && (
              <div className="flex items-center justify-end gap-3 mt-3 text-xs text-[#6A7888]">
                <button
                  onClick={() => setPage(page - 1)}
                  disabled={page === 0}
                  className={button}
                >
                  Prev
                </button>
                Page {(page + 1).toLocaleString()} of {pages.toLocaleString()}
                <button
                  onClick={() => setPage(page + 1)}
                  disabled={page + 1 >= pages}
                  className={button}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
