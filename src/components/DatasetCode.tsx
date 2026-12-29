import { useEffect, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { python } from '@codemirror/lang-python';
import { useAuth } from '../context/AuthContext';
import { API_URL } from '../lib/vault-api';

const extensions = [python()];

// The Python that fetches one dataset, read-only. Owner only (the backend
// enforces it). Groups that aren't split yet have one shared fetcher.py.
export default function DatasetCode({ utilId, code }: { utilId: string; code: string }) {
  const { token } = useAuth();
  const [file, setFile] = useState<{ path: string; content: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    const read = async (path: string) => {
      const res = await fetch(
        `${API_URL}/api/utils/${encodeURIComponent(utilId)}/source?path=${encodeURIComponent(path)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Could not load the code (${res.status})`);
      return (await res.json()) as { path: string; content: string };
    };
    (async () => {
      try {
        const found = (await read(`datasets/${code}.py`)) ?? (await read('fetcher.py'));
        if (stale) return;
        if (found) setFile(found);
        else setError('No code found for this dataset.');
      } catch (e) {
        if (!stale) setError(e instanceof Error ? e.message : 'Could not load the code');
      }
    })();
    return () => { stale = true; };
  }, [token, utilId, code]);

  if (error) return <p className="text-[#E24B4A]">{error}</p>;
  if (!file) return <p className="text-[#9FB0C0]">Loading…</p>;
  return (
    <>
      <p className="text-xs text-[#6A7888] mb-3">
        <span className="font-mono">{utilId}/{file.path}</span>
        {file.path === 'fetcher.py' && ' · shared by every dataset in this group'}
      </p>
      <div className="rounded-xl border border-[#223041] overflow-hidden text-sm">
        <CodeMirror value={file.content} extensions={extensions} theme="dark" maxHeight="70vh" editable={false} />
      </div>
    </>
  );
}