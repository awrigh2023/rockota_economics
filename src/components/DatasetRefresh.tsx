import { useEffect, useRef, useState } from 'react';
import { RefreshCwIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { isOwner } from '../lib/console';
import { getRefreshStatus, refreshTable } from '../lib/api';

const TIMEOUT = 10 * 60 * 1000;

// Postgres sends "2026-12-29 18:26:51.2+00"; make it a date browsers accept.
function formatDate(stamp: string): string {
  const d = new Date(stamp.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

// "Updated Dec 29, 2026", plus a Refresh button that only the owner sees.
export default function DatasetRefresh({ utilId, code, updatedAt, onRefreshed }: {
  utilId: string; code: string; updatedAt?: string; onRefreshed: () => void;
}) {
  const { user, token } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = useRef(true);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);

  const refresh = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await refreshTable(token, utilId, code);
      const deadline = Date.now() + TIMEOUT;
      for (;;) {
        await new Promise((r) => setTimeout(r, 2000));
        if (!open.current) return; // left the page; the refresh carries on
        const job = await getRefreshStatus(token, utilId);
        if (job.status === 'error') throw new Error(job.error ?? 'Refresh failed');
        if (job.status === 'done') break;
        if (Date.now() > deadline) throw new Error('Still running after 10 minutes. Check back later.');
      }
      onRefreshed();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Refresh failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {updatedAt && <span>Updated {formatDate(updatedAt)}</span>}
      {isOwner(user) && (
        <button onClick={refresh} disabled={busy}
          className="inline-flex items-center gap-1 text-[#2DB9B9] hover:underline disabled:opacity-60 disabled:no-underline">
          <RefreshCwIcon size={13} className={busy ? 'animate-spin' : ''} />
          {busy ? 'Refreshing…' : 'Refresh'}
        </button>
      )}
      {error && <span className="basis-full text-[#E24B4A]">{error}</span>}
    </>
  );
}