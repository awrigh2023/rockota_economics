// Notebook <-> Markdown serialization.
//
// A notebook is stored in the vault as a plain .md file (the backend only
// accepts .md). Code cells round-trip as ```python fenced blocks; everything
// else is a markdown (text) cell. This keeps notebooks human-readable and
// readable/writable by Rockwell.

export type CellKind = 'python' | 'markdown';

export interface Cell {
  id: string;
  kind: CellKind;
  source: string;
  output: string;
  images: string[];
  running: boolean;
}

export function newId(): string {
  return 'c' + Math.random().toString(36).slice(2, 9);
}

export function emptyCell(kind: CellKind = 'python'): Cell {
  return { id: newId(), kind, source: '', output: '', images: [], running: false };
}

// Parse a markdown notebook into cells. Only ```python / ```py fences become
// code cells; any other content (including other fenced languages) stays as
// markdown text cells.
export function parseNotebook(md: string): Cell[] {
  const cells: Cell[] = [];
  const lines = md.split('\n');
  let i = 0;
  let buf: string[] = [];

  const flushMarkdown = () => {
    const text = buf.join('\n').trim();
    buf = [];
    if (text) cells.push({ ...emptyCell('markdown'), source: text });
  };

  while (i < lines.length) {
    const fence = lines[i].match(/^```(\w+)?\s*$/);
    if (fence && (fence[1] === 'python' || fence[1] === 'py')) {
      flushMarkdown();
      i++; // skip opening fence
      const code: string[] = [];
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        code.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      cells.push({ ...emptyCell('python'), source: code.join('\n') });
    } else {
      buf.push(lines[i]);
      i++;
    }
  }
  flushMarkdown();

  if (cells.length === 0) cells.push(emptyCell('python'));
  return cells;
}

// Serialize cells back to a markdown notebook.
export function serializeNotebook(cells: Cell[]): string {
  const body = cells
    .map((c) => (c.kind === 'python' ? '```python\n' + c.source + '\n```' : c.source))
    .join('\n\n');
  return body.trim() + '\n';
}

// Display title from a blob path: last segment without the .md extension.
export function notebookTitle(path: string): string {
  return (path.split('/').pop() || path).replace(/\.md$/i, '');
}
