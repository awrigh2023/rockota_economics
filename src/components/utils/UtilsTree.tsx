// --- React libraries ---
import { useEffect, useMemo, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  FileText,
  Folder,
  FolderPlus,
  FilePlus,
  Trash2,
  RefreshCw,
} from "lucide-react";
import {
  vaultList,
  vaultRead,
  vaultWrite,
  vaultDelete,
  VaultFile,
} from "../../lib/vault-api";
const FOLDER_MARKER = "_index.md";

interface UtilsTreeProps {
  token: string | null;
  utilsRoot: string; // e.g. notes/users/andrew/utils/
  selectedPath: string | null;
  onSelect: (path: string) => void;
  refreshKey: number;
  onRequestRefresh: () => void;
  onDeleted: (path: string) => void;
}

type Node = { name: string; path: string; files: VaultFile[]; folders: Node[] };

function buildTree(files: VaultFile[], root: string): Node {
  const tree: Node = { name: "", path: root, files: [], folders: [] };
  for (const f of files) {
    if (!f.path.startsWith(root)) continue;
    const rel = f.path.slice(root.length);
    if (!rel) continue;
    const segments = rel.split("/");
    const fileName = segments.pop()!;
    let node = tree;
    let acc = root;
    for (const seg of segments) {
      if (!seg) continue;
      acc += seg + "/";
      let child = node.folders.find((c) => c.name === seg);
      if (!child) {
        child = { name: seg, path: acc, files: [], folders: [] };
        node.folders.push(child);
      }
      node = child;
    }
    // _index.md is just a folder-existence marker; don't show it as a notebook.
    if (fileName !== FOLDER_MARKER) node.files.push(f);
  }
  const sort = (n: Node) => {
    n.folders.sort((a, b) => a.name.localeCompare(b.name));
    n.files.sort((a, b) => a.path.localeCompare(b.path));
    n.folders.forEach(sort);
  };
  sort(tree);
  return tree;
}

function title(path: string): string {
  return (path.split("/").pop() || path).replace(/\.md$/i, "");
}

export default function UtilsTree({
  token,
  utilsRoot,
  selectedPath,
  onSelect,
  refreshKey,
  onRequestRefresh,
  onDeleted,
}: UtilsTreeProps) {
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set([utilsRoot]));

  useEffect(() => {
    let abort = false;
    setLoading(true);
    setError(null);
    vaultList(token)
      .then((j) => {
        if (!abort)
          setFiles((j.files || []).filter((f) => f.path.startsWith(utilsRoot)));
      })
      .catch((e) => {
        if (!abort) setError(String(e));
      })
      .finally(() => {
        if (!abort) setLoading(false);
      });
    return () => {
      abort = true;
    };
  }, [token, utilsRoot, refreshKey]);

  const tree = useMemo(() => buildTree(files, utilsRoot), [files, utilsRoot]);

  const toggle = (p: string) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(p) ? n.delete(p) : n.add(p);
      return n;
    });

  const createNotebook = async (folderPath: string) => {
    if (!token) return;
    const raw = window.prompt("Notebook name");
    if (!raw) return;
    const name = raw.trim().replace(/[\\/]/g, "").replace(/\.md$/i, "");
    if (!name) return;
    const path = `${folderPath}${name}.md`;
    const starter = `# ${name}\n\n` + "```python\n\n```\n";
    try {
      await vaultWrite(path, starter, token, false);
      setOpen((s) => new Set(s).add(folderPath));
      onRequestRefresh();
      onSelect(path);
    } catch (e) {
      alert("Could not create notebook: " + String(e));
    }
  };

  const createFolder = async (parentPath: string) => {
    if (!token) return;
    const raw = window.prompt("Folder name");
    if (!raw) return;
    const name = raw.trim().replace(/[\\/]/g, "");
    if (!name) return;
    const folderPath = `${parentPath}${name}/`;
    try {
      await vaultWrite(
        `${folderPath}${FOLDER_MARKER}`,
        `# ${name}\n\nFolder.\n`,
        token,
        false,
      );
      setOpen((s) => {
        const n = new Set(s).add(parentPath);
        n.add(folderPath);
        return n;
      });
      onRequestRefresh();
    } catch (e) {
      alert("Could not create folder: " + String(e));
    }
  };

  const deleteNotebook = async (path: string) => {
    if (!token) return;
    if (
      !window.confirm(
        `Delete notebook "${title(path)}"? This cannot be undone.`,
      )
    )
      return;
    try {
      await vaultDelete(path, token);
      onDeleted(path);
      onRequestRefresh();
    } catch (e) {
      alert("Could not delete: " + String(e));
    }
  };

  const deleteFolder = async (folderPath: string) => {
    if (!token) return;
    const descendants = files.filter((f) => f.path.startsWith(folderPath));
    const notebooks = descendants.filter(
      (f) => !f.path.endsWith(FOLDER_MARKER),
    );
    const msg = notebooks.length
      ? `Delete folder "${title(folderPath.replace(/\/$/, ""))}" and its ${notebooks.length} notebook(s)? This cannot be undone.`
      : `Delete empty folder "${title(folderPath.replace(/\/$/, ""))}"?`;
    if (!window.confirm(msg)) return;
    try {
      for (const f of descendants) {
        await vaultDelete(f.path, token);
        if (f.path === selectedPath) onDeleted(f.path);
      }
      onRequestRefresh();
    } catch (e) {
      alert("Could not delete folder: " + String(e));
    }
  };

  // --- drag & drop: moves are client-side (read → write → delete) ---
  const [dragItem, setDragItem] = useState<{
    kind: "file" | "folder";
    path: string;
  } | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);

  const moveNotebook = async (fromPath: string, toFolder: string) => {
    if (!token) return;
    const to = `${toFolder}${fromPath.split("/").pop()!}`;
    if (to === fromPath) return;
    try {
      const doc = await vaultRead(fromPath, token);
      await vaultWrite(to, doc.content || "", token, false);
      await vaultDelete(fromPath, token);
      if (fromPath === selectedPath) onSelect(to);
      onRequestRefresh();
    } catch (e) {
      alert("Could not move: " + String(e));
    }
  };

  const moveFolder = async (fromFolder: string, toParent: string) => {
    if (!token) return;
    const folderName = fromFolder.replace(/\/$/, "").split("/").pop()!;
    const to = `${toParent}${folderName}/`;
    if (to === fromFolder) return;
    if (to.startsWith(fromFolder)) {
      alert("Can't move a folder into itself.");
      return;
    }
    const descendants = files.filter((f) => f.path.startsWith(fromFolder));
    try {
      for (const f of descendants) {
        const np = `${to}${f.path.slice(fromFolder.length)}`;
        const doc = await vaultRead(f.path, token);
        await vaultWrite(np, doc.content || "", token, false);
        await vaultDelete(f.path, token);
        if (f.path === selectedPath) onSelect(np);
      }
      setOpen((s) => {
        const n = new Set(s);
        n.add(toParent);
        n.add(to);
        return n;
      });
      onRequestRefresh();
    } catch (e) {
      alert("Could not move folder: " + String(e));
    }
  };

  const handleDrop = (targetFolder: string) => {
    const item = dragItem;
    setDragItem(null);
    setDragOver(null);
    if (!item) return;
    if (item.kind === "file") moveNotebook(item.path, targetFolder);
    else moveFolder(item.path, targetFolder);
  };

  const renderFolder = (node: Node, depth: number) => {
    const isOpen = open.has(node.path);
    return (
      <div
        key={node.path}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragOver(node.path);
        }}
        onDragLeave={(e) => {
          e.stopPropagation();
          setDragOver((d) => (d === node.path ? null : d));
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          handleDrop(node.path);
        }}
      >
        <div
          draggable
          onDragStart={(e) => {
            e.stopPropagation();
            setDragItem({ kind: "folder", path: node.path });
          }}
          className={`group flex items-center gap-1 px-2 py-1 rounded cursor-pointer ${dragOver === node.path ? "bg-[#1d3a3a] ring-1 ring-[#2DB9B9]/50" : "hover:bg-[#19232F]"}`}
          style={{ paddingLeft: depth * 12 + 6 }}
          onClick={() => toggle(node.path)}
        >
          {isOpen ? (
            <ChevronDown size={13} className="text-[#6A7888]" />
          ) : (
            <ChevronRight size={13} className="text-[#6A7888]" />
          )}
          <Folder size={13} className="text-[#2DB9B9]" />
          <span className="text-sm text-[#C7D3DF] truncate flex-1">
            {node.name}
          </span>
          <span className="hidden group-hover:flex items-center gap-1.5">
            <FilePlus
              size={13}
              className="text-[#6A7888] hover:text-white"
              onClick={(e) => {
                e.stopPropagation();
                createNotebook(node.path);
              }}
            />
            <FolderPlus
              size={13}
              className="text-[#6A7888] hover:text-white"
              onClick={(e) => {
                e.stopPropagation();
                createFolder(node.path);
              }}
            />
            <Trash2
              size={13}
              className="text-[#6A7888] hover:text-[#E24B4A]"
              onClick={(e) => {
                e.stopPropagation();
                deleteFolder(node.path);
              }}
            />
          </span>
        </div>
        {isOpen && (
          <div>
            {node.folders.map((f) => renderFolder(f, depth + 1))}
            {node.files.map((f) => renderFile(f, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const renderFile = (f: VaultFile, depth: number) => {
    const active = f.path === selectedPath;
    return (
      <div
        key={f.path}
        draggable
        onDragStart={(e) => {
          e.stopPropagation();
          setDragItem({ kind: "file", path: f.path });
        }}
        className={`group flex items-center gap-1 px-2 py-1 rounded cursor-pointer ${active ? "bg-[#19232F]" : "hover:bg-[#19232F]"}`}
        style={{ paddingLeft: depth * 12 + 20 }}
        onClick={() => onSelect(f.path)}
      >
        <FileText
          size={13}
          className={active ? "text-[#2DB9B9]" : "text-[#6A7888]"}
        />
        <span
          className={`text-sm truncate flex-1 ${active ? "text-white" : "text-[#C7D3DF]"}`}
        >
          {title(f.path)}
        </span>
        <Trash2
          size={13}
          className="hidden group-hover:block text-[#6A7888] hover:text-[#E24B4A]"
          onClick={(e) => {
            e.stopPropagation();
            deleteNotebook(f.path);
          }}
        />
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col bg-[#0C1118] border-r border-[#223041]">
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#223041]">
        <span className="text-xs font-semibold uppercase tracking-wide text-[#6A7888]">
          Utils
        </span>
        <div className="flex items-center gap-2">
          <span
            title="New notebook"
            className="flex cursor-pointer"
            onClick={() => createNotebook(utilsRoot)}
          >
            <FilePlus size={14} className="text-[#6A7888] hover:text-white" />
          </span>
          <span
            title="New folder"
            className="flex cursor-pointer"
            onClick={() => createFolder(utilsRoot)}
          >
            <FolderPlus size={14} className="text-[#6A7888] hover:text-white" />
          </span>
          <span
            title="Refresh"
            className="flex cursor-pointer"
            onClick={onRequestRefresh}
          >
            <RefreshCw size={13} className="text-[#6A7888] hover:text-white" />
          </span>
        </div>
      </div>
      <div
        className={`flex-1 overflow-y-auto py-1.5 ${dragOver === utilsRoot ? "bg-[#141d28]" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(utilsRoot);
        }}
        onDragLeave={() => setDragOver((d) => (d === utilsRoot ? null : d))}
        onDrop={(e) => {
          e.preventDefault();
          handleDrop(utilsRoot);
        }}
      >
        {loading && (
          <div className="px-3 py-2 text-xs text-[#6A7888]">Loading…</div>
        )}
        {error && (
          <div className="px-3 py-2 text-xs text-[#E24B4A]">{error}</div>
        )}
        {!loading &&
          !error &&
          tree.folders.length === 0 &&
          tree.files.length === 0 && (
            <div className="px-3 py-2 text-xs text-[#6A7888]">
              No notebooks yet. Use + to create one.
            </div>
          )}
        {tree.folders.map((f) => renderFolder(f, 0))}
        {tree.files.map((f) => renderFile(f, 0))}
      </div>
    </div>
  );
}
