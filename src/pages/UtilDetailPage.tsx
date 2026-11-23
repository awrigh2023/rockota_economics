import { useEffect, useMemo, useState, useCallback, ReactNode } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeftIcon,
  RefreshCwIcon,
  DownloadIcon,
  DatabaseIcon,
  TableIcon,
  BarChart3Icon,
  SearchIcon,
  Trash2Icon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ViewHost from '../components/ViewHost';
import {
  getUtil,
  refreshUtil,
  refreshTable,
  getRefreshStatus,
  listTables,
  getTable,
  getTablePage,
  listSeries,
  deleteUtil,
  UtilManifest,
  DataTableMeta,
  DataTable,
  TableColumn,
} from '../lib/api';
import * as XLSX from 'xlsx';

// Only this account may hard-delete utils (mirrors the backend owner gate).
const OWNER_EMAIL = 'andrewwright2023@outlook.com';


// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
// Dispatcher: small tables render fully client-side; large (paged) tables
// fetch a page at a time from the server.
function DataTableView(props: { token: string; utilId: string; meta: DataTableMeta }) {
  return props.meta.paged
    ? <PagedTableView {...props} />
    : <WideTableView {...props} />;
}

const PAGE_SIZES = [50, 100, 250, 500];
const MAX_EXPORT = 100000; // cap client-side Excel export of very large tables

// Renders one large table with server-side pagination + substring filter.
function PagedTableView({ token, utilId, meta }: { token: string; utilId: string; meta: DataTableMeta }) {
  const [cols, setCols] = useState<TableColumn[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(100);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // columns come from the table metadata endpoint (rows are empty for paged)
  useEffect(() => {
    if (!token) return;
    getTable(token, utilId, meta.code)
      .then((t) => setCols(t.columns ?? []))
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load table'));
  }, [token, utilId, meta.code]);

  // debounce the search box
  useEffect(() => {
    const h = setTimeout(() => { setQuery(queryInput.trim()); setPage(0); }, 350);
    return () => clearTimeout(h);
  }, [queryInput]);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    getTablePage(token, utilId, meta.code, page * pageSize, pageSize, query || undefined)
      .then((r) => { setRows(r.rows); setTotal(r.total); setLoading(false); })
      .catch((e) => { setErr(e instanceof Error ? e.message : 'Failed to load rows'); setLoading(false); });
  }, [token, utilId, meta.code, page, pageSize, query]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  async function exportXlsx() {
    if (!token) return;
    setExporting(true);
    try {
      const cap = Math.min(total, MAX_EXPORT);
      const all: Record<string, unknown>[] = [];
      for (let off = 0; off < cap; off += 1000) {
        const r = await getTablePage(token, utilId, meta.code, off, 1000, query || undefined);
        all.push(...r.rows);
        if (r.rows.length === 0) break;
      }
      const keys = cols.map((c) => c.key);
      const header = cols.map((c) => c.label ?? c.key);
      const aoa = [header, ...all.map((row) => keys.map((k) => (row[k] == null ? '' : row[k])))];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, (meta.code || 'table').slice(0, 31));
      XLSX.writeFile(wb, `${utilId}_${meta.code}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-100 mb-6">
      <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-[#243975]">{meta.title || meta.code}</h3>
          <p className="text-xs text-gray-500">
            {total.toLocaleString()} rows · {cols.length} columns
            {query && ' (filtered)'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <SearchIcon size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={queryInput} onChange={(e) => setQueryInput(e.target.value)} placeholder="Filter rows…"
              className="pl-8 pr-3 py-1.5 text-sm border border-gray-300 rounded-md w-44 focus:outline-none focus:ring-1 focus:ring-[#008080]" />
          </div>
          <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }}
            className="text-sm border border-gray-300 rounded-md px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#008080]">
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n} / page</option>)}
          </select>
          <button onClick={exportXlsx} disabled={exporting || total === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#008080] px-3 py-1.5 text-sm font-medium text-[#008080] hover:bg-[#008080]/10 disabled:opacity-50">
            <DownloadIcon size={14} />
            <span>{exporting ? 'Exporting…' : 'Export to Excel'}</span>
          </button>
        </div>
      </div>
      {err ? (
        <p className="p-4 text-sm text-red-600">{err}</p>
      ) : (
        <>
          <div className="overflow-x-auto max-h-[70vh]">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 sticky top-0">
                <tr>
                  {cols.map((c) => (
                    <th key={c.key} className="px-3 py-2 text-left font-medium text-gray-600 whitespace-nowrap">{c.label ?? c.key}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={cols.length || 1} className="px-3 py-10 text-center text-gray-400 text-xs">Loading…</td></tr>
                ) : rows.length === 0 ? (
                  <tr><td colSpan={cols.length || 1} className="px-3 py-10 text-center text-gray-400 text-xs">No rows match.</td></tr>
                ) : rows.map((row, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    {cols.map((c) => (
                      <td key={c.key} className="px-3 py-1.5 whitespace-nowrap text-gray-800">{row[c.key] == null ? '' : String(row[c.key])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between gap-2 px-4 py-2 border-t border-gray-100 text-xs text-gray-500">
            <span>Page {page + 1} of {totalPages.toLocaleString()}</span>
            <div className="flex items-center gap-1">
              <button onClick={() => setPage(0)} disabled={page === 0}
                className="px-2 py-1 rounded hover:bg-gray-100 disabled:opacity-30">« First</button>
              <button onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0}
                className="px-2 py-1 rounded hover:bg-gray-100 disabled:opacity-30">‹ Prev</button>
              <button onClick={() => setPage((p) => (p + 1 < totalPages ? p + 1 : p))} disabled={page + 1 >= totalPages}
                className="px-2 py-1 rounded hover:bg-gray-100 disabled:opacity-30">Next ›</button>
              <button onClick={() => setPage(totalPages - 1)} disabled={page + 1 >= totalPages}
                className="px-2 py-1 rounded hover:bg-gray-100 disabled:opacity-30">Last »</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// Renders one wide/multi-column table (columns + rows) as a scrollable grid.
function WideTableView({ token, utilId, meta }: { token: string; utilId: string; meta: DataTableMeta }) {
  const [table, setTable] = useState<DataTable | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!token) return;
    getTable(token, utilId, meta.code)
      .then(setTable)
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load table'));
  }, [token, utilId, meta.code]);

  const cols = table?.columns ?? [];
  const hasYear = cols.some((c) => c.key === 'year');

  const filtered = useMemo(() => {
    let rows = table?.rows ?? [];
    const q = query.trim().toLowerCase();
    if (q) rows = rows.filter((r) => cols.some((c) => String(r[c.key] ?? '').toLowerCase().includes(q)));
    if (hasYear && (yearFrom || yearTo)) {
      const yf = yearFrom ? Number(yearFrom) : null;
      const yt = yearTo ? Number(yearTo) : null;
      rows = rows.filter((r) => {
        const y = Number(r['year']);
        if (Number.isNaN(y)) return false;
        if (yf != null && y < yf) return false;
        if (yt != null && y > yt) return false;
        return true;
      });
    }
    if (sortKey) {
      const dir = sortDir === 'asc' ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        const av = a[sortKey], bv = b[sortKey];
        const an = typeof av === 'number' ? av : Number(av);
        const bn = typeof bv === 'number' ? bv : Number(bv);
        if (!Number.isNaN(an) && !Number.isNaN(bn) && av !== '' && bv !== '') return (an - bn) * dir;
        return String(av ?? '').localeCompare(String(bv ?? '')) * dir;
      });
    }
    return rows;
  }, [table, query, yearFrom, yearTo, sortKey, sortDir, cols, hasYear]);

  function toggleSort(key: string) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir('asc'); }
  }

  function exportXlsx() {
    if (!table) return;
    setExporting(true);
    try {
      const keys = cols.map((c) => c.key);
      const header = cols.map((c) => c.label ?? c.key);
      const aoa = [header, ...filtered.map((r) => keys.map((k) => (r[k] == null ? '' : r[k])))];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, (meta.code || 'table').slice(0, 31));
      XLSX.writeFile(wb, `${utilId}_${meta.code}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } finally {
      setExporting(false);
    }
  }

  const total = table?.rows.length ?? 0;

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-100 mb-6">
      <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-[#243975]">{meta.title || meta.code}</h3>
          <p className="text-xs text-gray-500">
            {filtered.length === total ? `${total} rows` : `${filtered.length} of ${total} rows`} · {meta.n_columns} columns
          </p>
        </div>
        {table && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <SearchIcon size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter rows…"
                className="pl-8 pr-3 py-1.5 text-sm border border-gray-300 rounded-md w-44 focus:outline-none focus:ring-1 focus:ring-[#008080]"
              />
            </div>
            {hasYear && (
              <div className="flex items-center gap-1 text-sm text-gray-500">
                <input value={yearFrom} onChange={(e) => setYearFrom(e.target.value)} placeholder="From" inputMode="numeric"
                  className="w-16 px-2 py-1.5 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-[#008080]" />
                <span>–</span>
                <input value={yearTo} onChange={(e) => setYearTo(e.target.value)} placeholder="To" inputMode="numeric"
                  className="w-16 px-2 py-1.5 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-[#008080]" />
              </div>
            )}
            <button onClick={exportXlsx} disabled={exporting || filtered.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#008080] px-3 py-1.5 text-sm font-medium text-[#008080] hover:bg-[#008080]/10 disabled:opacity-50">
              <DownloadIcon size={14} />
              <span>{exporting ? 'Exporting…' : 'Export to Excel'}</span>
            </button>
          </div>
        )}
      </div>
      {err ? (
        <p className="p-4 text-sm text-red-600">{err}</p>
      ) : !table ? (
        <p className="p-4 text-sm text-gray-400">Loading…</p>
      ) : (
        <div className="overflow-x-auto max-h-[70vh]">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 sticky top-0">
              <tr>
                {cols.map((c) => (
                  <th key={c.key}
                    onClick={() => toggleSort(c.key)}
                    className="px-3 py-2 text-left font-medium text-gray-600 whitespace-nowrap cursor-pointer select-none hover:text-[#243975]">
                    {c.label ?? c.key}
                    {sortKey === c.key && <span className="ml-1 text-[#008080]">{sortDir === 'asc' ? '▲' : '▼'}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row, i) => (
                <tr key={i} className="border-t border-gray-100">
                  {cols.map((c) => (
                    <td key={c.key} className="px-3 py-1.5 whitespace-nowrap text-gray-800">{row[c.key] == null ? '' : String(row[c.key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const UtilDetailInner = ({ id }: { id: string }) => {
  const { token, user } = useAuth();
  const navigate = useNavigate();
  const isOwner = (user?.email ?? '').toLowerCase() === OWNER_EMAIL;

  const [manifest, setManifest] = useState<UtilManifest | null>(null);
  const [tables, setTables] = useState<DataTableMeta[]>([]);
  const [seriesCount, setSeriesCount] = useState(0);

  // Hard-delete (owner only): type-to-confirm, then permanent.
  const [showDelete, setShowDelete] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Single consolidated data tab (grouped spreadsheets) or a view id
  const [activeTab, setActiveTab] = useState<string>('tables');
  const [activeGroup, setActiveGroup] = useState<string | null>(null);
  const [activeTableCode, setActiveTableCode] = useState<string | null>(null);
  const [refreshingTable, setRefreshingTable] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const views = useMemo(() => manifest?.views ?? [], [manifest]);

  // Tables grouped into named sections (from manifest.table_groups). Any table
  // not named in a group falls into a trailing catch-all section.
  const tableGroups = useMemo(() => {
    const defs = manifest?.table_groups ?? [];
    const byCode = new Map(tables.map((t) => [t.code, t]));
    const used = new Set<string>();
    const out: { name: string; tables: DataTableMeta[] }[] = [];
    for (const g of defs) {
      const ts = (g.codes ?? []).map((c) => byCode.get(c)).filter(Boolean) as DataTableMeta[];
      ts.forEach((t) => used.add(t.code));
      if (ts.length) out.push({ name: g.name, tables: ts });
    }
    const rest = tables.filter((t) => !used.has(t.code));
    if (rest.length) out.push({ name: defs.length ? 'Other Spreadsheets' : 'Spreadsheets', tables: rest });
    return out;
  }, [manifest, tables]);

  // The currently selected group section (sub-tab under the Data tab).
  const currentGroup = useMemo(
    () => tableGroups.find((g) => g.name === activeGroup) ?? tableGroups[0] ?? null,
    [tableGroups, activeGroup],
  );

  // Default the active group + selected table once tables load / group changes.
  useEffect(() => {
    if (!tableGroups.length) return;
    const g = tableGroups.find((x) => x.name === activeGroup) ?? tableGroups[0];
    if (activeGroup !== g.name) setActiveGroup(g.name);
    const inGroup = g.tables.some((t) => t.code === activeTableCode);
    if (!inGroup) setActiveTableCode(g.tables[0]?.code ?? null);
  }, [tableGroups, activeGroup, activeTableCode]);

  const activeTable = useMemo(
    () => tables.find((t) => t.code === activeTableCode) ?? null,
    [tables, activeTableCode],
  );

  const loadMeta = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [m, t, s] = await Promise.all([
        getUtil(token, id),
        listTables(token, id).catch(() => [] as DataTableMeta[]),
        listSeries(token, id).catch(() => []),
      ]);
      setManifest(m);
      setTables(t);
      setSeriesCount(Array.isArray(s) ? s.length : 0);
      setActiveTableCode((prev) => prev ?? t[0]?.code ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load util');
    } finally {
      setLoading(false);
    }
  }, [token, id]);

  useEffect(() => { loadMeta(); }, [loadMeta]);

  async function handleRefresh() {
    if (!token) return;
    setRefreshing(true);
    setError(null);
    setNotice(null);
    try {
      await refreshUtil(token, id);
      const deadline = Date.now() + 10 * 60 * 1000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 3000));
        const job = await getRefreshStatus(token, id);
        if (job.status === 'done') {
          setNotice('Data refreshed.');
          await loadMeta();
          return;
        }
        if (job.status === 'error') throw new Error(job.error ?? 'Refresh failed');
      }
      throw new Error('Refresh timed out after 10 minutes.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Refresh failed');
    } finally {
      setRefreshing(false);
    }
  }

  async function handleRefreshTable(code: string) {
    if (!token) return;
    setRefreshingTable(code);
    setError(null);
    setNotice(null);
    try {
      await refreshTable(token, id, code);
      const deadline = Date.now() + 5 * 60 * 1000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 2000));
        const job = await getRefreshStatus(token, id);
        if (job.status === 'done') {
          setNotice('Table refreshed.');
          await loadMeta();
          return;
        }
        if (job.status === 'error') throw new Error(job.error ?? 'Refresh failed');
      }
      throw new Error('Refresh timed out.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Refresh failed');
    } finally {
      setRefreshingTable(null);
    }
  }

  async function handleDelete() {
    if (!token || confirmText !== id) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteUtil(token, id);
      navigate('/utils', { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed');
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="w-full min-h-[60vh] flex items-center justify-center text-gray-500">Loading…</div>
    );
  }

  return (
    <div className="w-full min-h-[70vh] bg-gray-50 px-4 py-10">
      <div className="max-w-7xl mx-auto">
        <Link to="/utils" className="inline-flex items-center text-sm text-gray-500 hover:text-[#243975] mb-4">
          <ArrowLeftIcon size={16} className="mr-1" /> Back to Utils
        </Link>

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h1 className="text-3xl font-bold text-[#243975]">{manifest?.name ?? id}</h1>
            {manifest?.sources && manifest.sources.length > 0 ? (
              <p className="text-sm text-gray-500 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                {manifest.sources.map((s, i) => (
                  <a key={i} href={s.url} target="_blank" rel="noreferrer"
                    className="hover:text-[#243975] underline underline-offset-2">{s.name}</a>
                ))}
              </p>
            ) : manifest?.source && (
              <p className="text-sm text-gray-500 mt-1">Source · {manifest.source}</p>
            )}
            {manifest?.description && <p className="text-sm text-gray-400 mt-0.5 max-w-2xl">{manifest.description}</p>}
          </div>
          <div className="flex items-center gap-3">
            {activeTab === 'tables' && (
              <button onClick={handleRefresh} disabled={refreshing}
                className="inline-flex items-center space-x-2 rounded-md bg-[#243975] px-4 py-2 text-sm font-medium text-white hover:bg-[#1c2e5e] disabled:opacity-60">
                <RefreshCwIcon size={16} className={refreshing ? 'animate-spin' : ''} />
                <span>{refreshing ? 'Refreshing…' : 'Refresh all'}</span>
              </button>
            )}
            {isOwner && (
              <button onClick={() => { setConfirmText(''); setShowDelete(true); }}
                title="Delete this util"
                className="inline-flex items-center space-x-2 rounded-md border border-red-300 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50">
                <Trash2Icon size={16} />
                <span>Delete</span>
              </button>
            )}
          </div>
        </div>

        {/* Top-level tabs */}
        <div className="flex items-center gap-1 border-b border-gray-200 mb-6">
          <TabButton active={activeTab === 'tables'} onClick={() => setActiveTab('tables')} icon={<TableIcon size={16} />} label="Data" />
          {views.map((v) => (
            <TabButton key={v.id} active={activeTab === v.id} onClick={() => setActiveTab(v.id)} icon={<BarChart3Icon size={16} />} label={v.name} />
          ))}
        </div>

        {error && <div className="mb-4 rounded-md bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">{error}</div>}
        {notice && activeTab === 'tables' && <div className="mb-4 rounded-md bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-700">{notice}</div>}

        {/* Data tab: grouped, navigable spreadsheets */}
        {activeTab === 'tables' && (
          tables.length === 0 ? (
            seriesCount > 0 ? (
              <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-10 text-center">
                <DatabaseIcon size={40} className="text-[#008080]/40 mx-auto mb-4" />
                <p className="text-gray-700 mb-1">This util stores <span className="font-medium">time-series data</span> — {seriesCount.toLocaleString()} series.</p>
                <p className="text-sm text-gray-500 mb-4">
                  Time-series isn’t shown as a spreadsheet here.{' '}
                  {views.length > 0 ? 'Open a chart view to explore it.' : 'Explore it in the data explorer.'}
                </p>
                {views.length > 0 && (
                  <button onClick={() => setActiveTab(views[0].id)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#008080] px-4 py-2 text-sm font-medium text-white hover:bg-[#006666]">
                    <BarChart3Icon size={16} /> Open {views[0].name}
                  </button>
                )}
              </div>
            ) : (
              <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-10 text-center">
                <DatabaseIcon size={40} className="text-gray-300 mx-auto mb-4" />
                <p className="text-gray-600 mb-1">No data stored yet.</p>
                <p className="text-sm text-gray-400">Click <span className="font-medium">Refresh all</span> to pull the latest.</p>
              </div>
            )
          ) : (
            <div>
              {/* Group sub-tabs (State & Regional / County / …) */}
              {tableGroups.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5 mb-4">
                  {tableGroups.map((g) => (
                    <button key={g.name}
                      onClick={() => { setActiveGroup(g.name); setActiveTableCode(g.tables[0]?.code ?? null); }}
                      className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                        (currentGroup?.name === g.name)
                          ? 'bg-[#008080] text-white'
                          : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                      }`}>
                      {g.name} <span className="opacity-60">({g.tables.length})</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-col md:flex-row gap-4">
                <aside className="md:w-72 shrink-0">
                  <div className="border border-gray-200 rounded-lg bg-white overflow-hidden max-h-[75vh] overflow-y-auto">
                    {(currentGroup?.tables ?? []).map((t) => {
                      const active = activeTableCode === t.code;
                      return (
                        <button key={t.code} onClick={() => setActiveTableCode(t.code)}
                          className={`w-full text-left px-3 py-2.5 border-l-[3px] transition-colors ${active ? 'border-l-[#008080] bg-[#008080]/8' : 'border-l-transparent hover:bg-gray-50'}`}>
                          <div className={`text-sm leading-snug ${active ? 'text-[#008080] font-medium' : 'text-gray-700'}`}>{t.title ?? t.code}</div>
                          <div className="text-[11px] text-gray-400 mt-0.5">{t.n_rows} rows · {t.n_columns} cols</div>
                        </button>
                      );
                    })}
                  </div>
                </aside>
                <div className="flex-1 min-w-0">
                  {activeTable ? (
                    <>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <h3 className="text-base font-semibold text-[#243975] truncate">{activeTable.title ?? activeTable.code}</h3>
                        <button onClick={() => handleRefreshTable(activeTable.code)} disabled={refreshingTable === activeTable.code}
                          className="shrink-0 inline-flex items-center gap-1.5 rounded-md border border-[#008080] px-3 py-1.5 text-xs font-medium text-[#008080] hover:bg-[#008080]/10 disabled:opacity-50">
                          <RefreshCwIcon size={14} className={refreshingTable === activeTable.code ? 'animate-spin' : ''} />
                          {refreshingTable === activeTable.code ? 'Refreshing…' : 'Refresh this table'}
                        </button>
                      </div>
                      <DataTableView key={activeTable.code} token={token ?? ''} utilId={id} meta={activeTable} />
                    </>
                  ) : (
                    <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-10 text-center text-gray-400 text-sm">Select a spreadsheet to view.</div>
                  )}
                </div>
              </div>
            </div>
          )
        )}

        {/* View tab */}
        {activeTab !== 'data' && activeTab !== 'tables' && (
          <ViewHost token={token ?? ''} utilId={id} viewId={activeTab} reports={manifest?.reports ?? []} />
        )}

      </div>

      {/* Hard-delete confirm (owner only) */}
      {isOwner && showDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
          onClick={() => { if (!deleting) setShowDelete(false); }}>
          <div className="bg-white rounded-xl shadow-xl border border-gray-200 w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-3 text-red-600">
              <Trash2Icon size={20} />
              <h2 className="text-lg font-semibold">Delete this util</h2>
            </div>
            <p className="text-sm text-gray-600 mb-2">
              This permanently deletes <span className="font-mono font-medium text-gray-900">{id}</span> — its
              code bundle and <span className="font-medium">all</span> of its data (series, observations, and tables).
              This cannot be undone.
            </p>
            <p className="text-sm text-gray-600 mb-3">
              Type <span className="font-mono font-medium text-gray-900">{id}</span> to confirm:
            </p>
            <input autoFocus value={confirmText} onChange={(e) => setConfirmText(e.target.value)}
              placeholder={id} disabled={deleting}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md mb-4 focus:outline-none focus:ring-1 focus:ring-red-500 font-mono" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowDelete(false)} disabled={deleting}
                className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50">
                Cancel
              </button>
              <button onClick={handleDelete} disabled={deleting || confirmText !== id}
                className="inline-flex items-center gap-2 rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-40">
                <Trash2Icon size={16} />
                {deleting ? 'Deleting…' : 'Delete permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function TabButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: ReactNode; label: string }) {
  return (
    <button onClick={onClick}
      className={`inline-flex items-center space-x-2 px-4 py-2 text-sm font-medium border-b-2 -mb-px ${
        active ? 'border-[#243975] text-[#243975]' : 'border-transparent text-gray-500 hover:text-gray-700'
      }`}>
      {icon}
      <span>{label}</span>
    </button>
  );
}

const UtilDetailPage = () => {
  const { id = '' } = useParams();
  return <UtilDetailInner key={id} id={id} />;
};

export default UtilDetailPage;
