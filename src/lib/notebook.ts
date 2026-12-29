// Notebook <-> Markdown serialization.
//
// A notebook is stored in the vault as a plain .md file (the backend only
// accepts .md). Code cells round-trip as ```python fenced blocks; everything
// else is a markdown (text) cell. This keeps notebooks human-readable and
// readable/writable by Rockwell.

export type CellKind = "python" | "markdown";

export interface Cell {
  id: string;
  kind: CellKind;
  source: string;
  output: string;
  images: string[];
  running: boolean;
}

export function newId(): string {
  return "c" + Math.random().toString(36).slice(2, 9);
}

export function emptyCell(kind: CellKind = "python"): Cell {
  return {
    id: newId(),
    kind,
    source: "",
    output: "",
    images: [],
    running: false,
  };
}
// Invisible per-cell delimiter written between cells so markdown cells (which
// have no fence) keep their boundaries across save/reload. It renders to
// nothing in markdown.
const CELL_SEP = "<!-- rockota:cell -->";

// Parse a markdown notebook into cells. New notebooks use CELL_SEP between
// cells; a ```python / ```py fenced chunk is a code cell, anything else is a
// markdown cell. Notebooks saved before cell markers existed fall back to the
// legacy fence-only split.
export function parseNotebook(md: string): Cell[] {
  if (md.includes(CELL_SEP)) {
    const cells: Cell[] = [];
    for (const raw of md.split(CELL_SEP)) {
      const text = raw.trim();
      if (!text) continue;
      const m = text.match(/^```(?:python|py)\r?\n([\s\S]*?)\n?```$/);
      if (m) cells.push({ ...emptyCell("python"), source: m[1] });
      else cells.push({ ...emptyCell("markdown"), source: text });
    }
    if (cells.length === 0) cells.push(emptyCell("python"));
    return cells;
  }

  // Legacy (no cell markers): only ```python fences break cells apart.
  const cells: Cell[] = [];
  const lines = md.split("\n");
  let i = 0;
  let buf: string[] = [];
  const flushMarkdown = () => {
    const text = buf.join("\n").trim();
    buf = [];
    if (text) cells.push({ ...emptyCell("markdown"), source: text });
  };
  while (i < lines.length) {
    const fence = lines[i].match(/^```(\w+)?\s*$/);
    if (fence && (fence[1] === "python" || fence[1] === "py")) {
      flushMarkdown();
      i++;
      const code: string[] = [];
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        code.push(lines[i]);
        i++;
      }
      i++;
      cells.push({ ...emptyCell("python"), source: code.join("\n") });
    } else {
      buf.push(lines[i]);
      i++;
    }
  }
  flushMarkdown();
  if (cells.length === 0) cells.push(emptyCell("python"));
  return cells;
}

// Serialize cells back to a markdown notebook, with a cell delimiter so every
// cell (including adjacent markdown cells) round-trips.
export function serializeNotebook(cells: Cell[]): string {
  const body = cells
    .map((c) =>
      c.kind === "python" ? "```python\n" + c.source + "\n```" : c.source,
    )
    .join(`\n\n${CELL_SEP}\n\n`);
  return body.trim() + "\n";
}

// Display title from a blob path: last segment without the .md extension.
export function notebookTitle(path: string): string {
  return (path.split("/").pop() || path).replace(/\.md$/i, "");
}
