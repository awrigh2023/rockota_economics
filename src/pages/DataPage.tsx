// --- React libraries ---
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { DatabaseIcon, SearchIcon } from "lucide-react";

// --- shared contexts ---
import { useAuth } from "../context/AuthContext";

// --- helpers ---
import { listUtils, listTables, DataTableMeta } from "../lib/api";

// A dataset is a single table, carrying the display name of the Source it
// came from (its util). One card = one table.
interface Dataset extends DataTableMeta {
  source: string;
}

function Chip({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
        active
          ? "bg-[rgba(0,128,128,0.16)] border-[#2DB9B9]/50 text-[#2DB9B9]"
          : "border-[#223041] text-[#9FB0C0] hover:text-white"
      }`}
    >
      {label}
    </button>
  );
}

export default function DataPage() {
  const { token } = useAuth();
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    let abort = false;
    (async () => {
      try {
        const utils = await listUtils(token);
        const results = await Promise.allSettled(
          utils.map((u) =>
            listTables(token, u.id).then((tables) => ({ u, tables })),
          ),
        );
        if (abort) return;
        const all: Dataset[] = [];
        const srcSet = new Set<string>();
        for (const r of results) {
          if (r.status !== "fulfilled") continue;
          for (const t of r.value.tables) {
            all.push({ ...t, source: r.value.u.name });
            srcSet.add(r.value.u.name);
          }
        }
        setDatasets(all);
        setSources(Array.from(srcSet).sort());
      } catch {
        /* ignore */
      } finally {
        if (!abort) setLoading(false);
      }
    })();
    return () => {
      abort = true;
    };
  }, [token]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return datasets.filter((d) => {
      if (sourceFilter && d.source !== sourceFilter) return false;
      if (!s) return true;
      return `${d.title ?? d.code} ${d.source}`.toLowerCase().includes(s);
    });
  }, [datasets, q, sourceFilter]);

  return (
    <div className="w-full min-h-[calc(100vh-73px)] bg-[#0C1118] text-[#E8EEF4]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <h1 className="text-3xl font-bold mb-1">Data</h1>
        <p className="text-[#9FB0C0] mb-8">
          One catalog. Every dataset, current and sourced.
        </p>

        <div className="relative mb-5 max-w-md">
          <SearchIcon
            size={18}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6A7888]"
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search datasets…"
            className="w-full bg-[#101826] border border-[#223041] rounded-lg pl-10 pr-4 py-2.5 text-sm text-[#E8EEF4] placeholder-[#6A7888] focus:outline-none focus:ring-1 focus:ring-[#2DB9B9]"
          />
        </div>

        {sources.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-8">
            <Chip
              active={!sourceFilter}
              onClick={() => setSourceFilter(null)}
              label="All"
            />
            {sources.map((s) => (
              <Chip
                key={s}
                active={sourceFilter === s}
                onClick={() => setSourceFilter(s)}
                label={s}
              />
            ))}
          </div>
        )}

        {loading ? (
          <div className="text-[#9FB0C0]">Loading datasets…</div>
        ) : filtered.length === 0 ? (
          <div className="text-[#9FB0C0]">
            {datasets.length === 0
              ? "No datasets yet."
              : "No datasets match your filters."}
          </div>
        ) : (
          <>
            <div className="text-xs text-[#6A7888] mb-4">
              {filtered.length} datasets
            </div>
            <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((d) => (
                <Link
                  key={`${d.util_id}:${d.code}`}
                  to={`/data/${d.util_id}/${d.code}`}
                  className="group rounded-xl border border-[#223041] bg-[#101826] p-5 hover:border-[#2DB9B9]/50 transition-colors flex flex-col"
                >
                  <div className="flex items-start gap-3 mb-3">
                    <span className="w-10 h-10 rounded-lg bg-[rgba(0,128,128,0.16)] flex items-center justify-center shrink-0">
                      <DatabaseIcon size={20} className="text-[#2DB9B9]" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-medium leading-snug group-hover:text-[#2DB9B9] transition-colors">
                        {d.title ?? d.code}
                      </div>
                      <div className="text-xs text-[#6A7888] mt-0.5 truncate">
                        {d.source}
                      </div>
                    </div>
                  </div>
                  <div className="text-xs text-[#6A7888] mt-auto pt-2">
                    {d.n_rows.toLocaleString()} rows · {d.n_columns} cols
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
