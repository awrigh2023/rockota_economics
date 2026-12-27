/**
 * RockwellDock — the persistent Rockwell assistant window (bring-your-own-model).
 *
 * Mounted once in Layout (outside the router Outlet) so it follows the user
 * across every page and keeps its conversation while navigating. Bottom-right:
 * a collapsed orb launcher that expands into a chat panel.
 *
 * BYOM: the browser talks to a model on the user's machine via an
 * OpenAI-compatible endpoint — either a local runner (Ollama) or the Rockwell
 * bridge wrapping the user's Claude subscription. The `Model` toggle switches
 * between them; a dropdown picks the specific model.
 *
 * Chat history (owner only) is saved in the vault via chatStore: switch chats,
 * rename, delete. Vault/util tool wiring through the model comes next.
 */
import { useCallback, useEffect, useRef, useState, ReactNode } from "react";
import { useLocation } from "react-router-dom";
import ReactMarkdown, { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  SendIcon,
  XIcon,
  Maximize2Icon,
  Minimize2Icon,
  MaximizeIcon,
  MinimizeIcon,
  SquarePenIcon,
  StopCircleIcon,
  RefreshCwIcon,
  DownloadIcon,
  MessagesSquareIcon,
  ArchiveIcon,
  PencilIcon,
  CheckIcon,
  PlusIcon,
  SparklesIcon,
  PaperclipIcon,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  detectLocalModel,
  streamLocalChat,
  getModelUrl,
  setModelUrl,
  getPreferredModel,
  setPreferredModel,
  prettyModel,
  getSource,
  setSource,
  ModelSource,
  ModelStatus,
  LocalMsg,
} from "../../lib/localModel";
import {
  isOwner,
  loadBoard,
  saveBoard,
  newId,
  newScheduleItem,
  scheduleMinutes,
  HORIZON_LABEL,
  HORIZONS,
  STATUS_LABEL,
  PRIORITY_LABEL,
  Board,
  Task,
  Goal,
} from "../../lib/console";
import { vaultSearch, API_URL } from "../../lib/vault-api";
import { useRockwell } from "../../context/RockwellContext";
import {
  listChats,
  loadChat,
  saveChat,
  renameChat,
  archiveChat as archiveChatStore,
  newChatId,
  autoTitle,
  ChatMeta,
  Chat,
} from "../../lib/chatStore";

// Rockota light palette. Names kept for minimal churn: NAVY = main surface
// (white), PANEL = secondary surface (soft teal-gray), GOLD = accent (teal).
const NAVY = "#ffffff";
const PANEL = "#eef5f3";
const GOLD = "#008080";

const PERSONA =
  "You are Rockwell, the assistant built into the Rockota web application (a " +
  "browser app for economics). You are NOT a terminal, or file-system " +
  "agent: you have no working directory, no shell, no local files, and no external " +
  "connectors. Never mention or speculate about sessions, working directories, " +
  'connectors, OAuth, or "Claude Code" — none of that applies to you. Your only ' +
  "access to the user's Rockota vault is through notes the app supplies to you as " +
  "context in this conversation. When vault notes are provided, answer from them and " +
  "cite the note path. If a question is about the user's notes but no vault notes " +
  "were provided, say you did not find a matching note — do NOT claim you lack file " +
  "access. The user works in Rockota notebooks — Python cells that run in the browser " +
  "(Pyodide) with pandas, numpy and matplotlib, where `df = await rk.load(util, code)` " +
  "loads a dataset as a DataFrame. When a notebook and datasets are listed in context, " +
  "you may write Python for that notebook and reference the datasets by their util/code. " +
  "You do positive economics: describe what the data shows and why, " +
  "mechanistically, without value judgments or recommendations. " +
  "BE BRIEF: lead with the answer in the first sentence, then only the essential detail. " +
  "Prefer a few tight bullets over long paragraphs; skip preamble, restating the question, " +
  "and summaries of what you just said. Only go long if the user explicitly asks for depth. " +
  "When the user asks you to add or insert a cell into their open notebook, output the " +
  "cell content in a fenced block tagged ```rockwell-python (for code) or ```rockwell-markdown " +
  "(for notes) — the app inserts those into the notebook automatically. Use ordinary ```python " +
  "fences for code you are only explaining, not inserting. " +
  "When you are adding a cell, the tagged block is the whole answer about that code: do NOT " +
  "also paste the same code as a plain block or restate it — a short confirmation sentence is enough. " +
  "By default an inserted cell is appended to the END of the notebook. To place it elsewhere, add a " +
  "position to the tag: ```rockwell-python:top (very first cell) or ```rockwell-python:before-code " +
  "(just before the first existing code cell). You CANNOT move or reorder existing cells — if the user " +
  "wants an existing cell moved, tell them to use the up/down arrows on that cell. " +
  "Format replies in markdown.";

type ChatMsg = {
  role: "user" | "assistant";
  content: string;
  sources?: string[];
};
type ChatSession = { messages: ChatMsg[]; streaming: boolean };
type ActiveTaskRef = { id: string; title: string; bucket: string };
type GoalRef = { id: string; title: string; horizon: string };
const MAX_CONCURRENT = 4; // cap on chats generating at the same time

// The Rockwell mark — master tiled icon, with an inline orb onError fallback.
function RockwellOrb({
  size = 26,
  state = "idle",
}: {
  size?: number;
  state?: "idle" | "thinking";
}) {
  const [err, setErr] = useState(false);
  return (
    <span
      className="relative inline-flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      {state === "thinking" && (
        <span
          className="absolute inset-0 rounded-full animate-ping"
          style={{ background: `${GOLD}55` }}
        />
      )}
      {err ? (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke={GOLD}
          strokeWidth={1.6}
          strokeLinecap="round"
        >
          <circle cx="12" cy="12" r="9.5" />
          <ellipse cx="12" cy="12" rx="9.5" ry="3.6" />
          <ellipse cx="12" cy="12" rx="3.6" ry="9.5" />
          <circle cx="12" cy="12" r="2.1" fill={GOLD} stroke="none" />
        </svg>
      ) : (
        <img
          src="/brand/rockwell_R_dark.svg"
          alt="Rockwell"
          width={size}
          height={size}
          draggable={false}
          onError={() => setErr(true)}
          className="rounded-full relative object-contain"
          style={{ display: "block" }}
        />
      )}
    </span>
  );
}

// Cells Rockwell tagged for insertion go into the notebook, not the chat
// transcript — strip them from the displayed reply (incl. a trailing,
// still-streaming unclosed block). If that was the whole reply, show a note.
function stripInsertedCells(text: string): string {
  const had = /```rockwell-(?:python|markdown)/.test(text);
  const out = text
    .replace(
      /```rockwell-(?:python|markdown)(?::[a-z-]+)?\r?\n[\s\S]*?```/g,
      "",
    )
    .replace(/```rockwell-(?:python|markdown)(?::[a-z-]+)?[\s\S]*$/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (had) return (out ? out + "\n\n" : "") + "_✎ Added to your notebook._";
  return out;
}

// Markdown renderers: distinct card for code blocks; +/- coloring for diffs.
const mdComponents: Components = {
  pre: ({ children }: { children?: ReactNode }) => <>{children}</>,
  code: ({
    className,
    children,
  }: {
    className?: string;
    children?: ReactNode;
  }) => {
    const text = String(children ?? "");
    const lang = /language-(\w+)/.exec(className || "")?.[1];
    const isBlock = !!lang || text.includes("\n");
    if (!isBlock) return <code className="rw-inline">{children}</code>;
    if (lang === "diff") {
      return (
        <pre className="rw-code rw-diff">
          {text
            .replace(/\n+$/, "")
            .split("\n")
            .map((ln, i) => (
              <div
                key={i}
                className={
                  ln.startsWith("@@")
                    ? "l-hunk"
                    : ln.startsWith("+")
                      ? "l-add"
                      : ln.startsWith("-")
                        ? "l-del"
                        : undefined
                }
              >
                {ln || " "}
              </div>
            ))}
        </pre>
      );
    }
    return (
      <pre className="rw-code">
        <code>{text.replace(/\n+$/, "")}</code>
      </pre>
    );
  },
};

const PAGE_LABEL: Record<string, string> = {
  "/": "Home",
  "/library": "The Empirics",
  "/utils": "Utils",
  "/rockwell": "Rockwell",
  "/console": "Console",
  "/research": "Research",
  "/data": "Data",
};
function pageContext(pathname: string): string {
  if (pathname.startsWith("/utils/")) return "a util";
  if (pathname.startsWith("/library/")) return "a deck";
  return PAGE_LABEL[pathname] ?? "Rockota";
}

// Turn a stream/connection failure into an actionable message, tailored to the
// active source (local runner vs the Claude bridge).
function rockwellError(e: unknown, source: ModelSource): string {
  const m = (e as { message?: string })?.message || "";
  const status = Number((m.match(/\((\d{3})\)/) || [])[1]);
  if (status === 404)
    return "⚠ That model was not found on the server. Pick another from the model list.";
  if (status === 401 || status === 403) {
    return source === "claude"
      ? "⚠ The Rockwell bridge is running but not authorized. Run `claude login` where the bridge runs, then retry."
      : "⚠ The model server refused the request. Check its settings and retry.";
  }
  if (status >= 500)
    return "⚠ The model server errored mid-generation. Retry, or try a smaller model.";
  return source === "claude"
    ? "⚠ Cannot reach the Rockwell bridge on :4025. Start it (`npm run start` in rockwell-bridge) and make sure you are logged in (`claude login`)."
    : "⚠ Cannot reach your local model on :11434. Is your runner up? (e.g. `ollama serve`)";
}

function resolveModel(s: ModelStatus | null, src: ModelSource): string | null {
  if (!s?.connected) return null;
  const pref = getPreferredModel(src);
  return pref && s.models.includes(pref) ? pref : (s.models[0] ?? null);
}

// pdf.js loaded on demand from CDN (no npm dep). Renders PDF pages to JPEG data
// URLs so Rockwell (Claude bridge) can read/transcribe scanned or handwritten pages.
let pdfjsPromise: Promise<unknown> | null = null;
function loadPdfJs(): Promise<{
  getDocument: (o: unknown) => {
    promise: Promise<{
      numPages: number;
      getPage: (n: number) => Promise<{
        getViewport: (o: { scale: number }) => {
          width: number;
          height: number;
        };
        render: (o: unknown) => { promise: Promise<void> };
      }>;
    }>;
  };
  GlobalWorkerOptions: { workerSrc: string };
}> {
  const w = window as unknown as { pdfjsLib?: unknown };
  if (w.pdfjsLib) return Promise.resolve(w.pdfjsLib as never);
  if (!pdfjsPromise) {
    pdfjsPromise = new Promise((resolve, reject) => {
      const base = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174";
      const s = document.createElement("script");
      s.src = `${base}/pdf.min.js`;
      s.onload = () => {
        const lib = (
          window as unknown as {
            pdfjsLib?: { GlobalWorkerOptions: { workerSrc: string } };
          }
        ).pdfjsLib;
        if (!lib) {
          reject(new Error("pdf.js failed to load"));
          return;
        }
        lib.GlobalWorkerOptions.workerSrc = `${base}/pdf.worker.min.js`;
        resolve(lib as never);
      };
      s.onerror = () => reject(new Error("pdf.js failed to load"));
      document.head.appendChild(s);
    });
  }
  return pdfjsPromise as never;
}

async function pdfToImages(file: File, maxPages = 15): Promise<string[]> {
  const pdfjs = await loadPdfJs();
  const data = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data }).promise;
  const n = Math.min(pdf.numPages, maxPages);
  const out: string[] = [];
  for (let i = 1; i <= n; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.6 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;
    await page.render({ canvasContext: ctx, viewport }).promise;
    out.push(canvas.toDataURL("image/jpeg", 0.8));
  }
  return out;
}

export default function RockwellDock() {
  const { user, token } = useAuth();
  const location = useLocation();
  const owner = isOwner(user);
  const { openNotebook, datasets } = useRockwell();
  const [open, setOpen] = useState<boolean>(
    () => localStorage.getItem("rw_open") === "1",
  );
  const expanded = false; // expanded view removed — dock is chat-only
  const [fullscreen, setFullscreen] = useState<boolean>(
    () => localStorage.getItem("rw_fullscreen") === "1",
  );
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [isNarrow, setIsNarrow] = useState<boolean>(
    () => typeof window !== "undefined" && window.innerWidth < 640,
  );
  const [input, setInput] = useState("");
  const [sessions, setSessions] = useState<Record<string, ChatSession>>({}); // per-chat state → concurrency
  const [unread, setUnread] = useState<Record<string, boolean>>({}); // chats with a finished-but-unseen reply
  const [status, setStatus] = useState<ModelStatus | null>(null); // null = checking
  const [source, setSourceState] = useState<ModelSource>(getSource());
  const [modelName, setModelName] = useState<string | null>(null);
  const [urlDraft, setUrlDraft] = useState(getModelUrl());
  // Chat history (owner only)
  const [chats, setChats] = useState<ChatMeta[]>([]);
  const [activeId, setActiveId] = useState<string | null>(
    () => localStorage.getItem("rw_active_chat") || null,
  );
  const [showChats, setShowChats] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  // Console integration (fullscreen): task board + the task we're focused on.
  const [sidebarTab, setSidebarTab] = useState<"chats" | "tasks" | "goals">(
    "chats",
  );
  const [board, setBoard] = useState<Board | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskBucketId, setNewTaskBucketId] = useState("");
  const [showAddTask, setShowAddTask] = useState(false);
  const [newSchedTime, setNewSchedTime] = useState("");
  const [newSchedText, setNewSchedText] = useState("");
  const [showAddSched, setShowAddSched] = useState(false);
  // PDF attachments for the current compose (rendered to page images, Claude-only).
  const [attachments, setAttachments] = useState<
    { name: string; images: string[] }[]
  >([]);
  const [attaching, setAttaching] = useState(false);
  const [attachErr, setAttachErr] = useState<string | null>(null);
  const [taskBoardOpen, setTaskBoardOpen] = useState(false);
  const [expandTask, setExpandTask] = useState<Task | null>(null);
  const [goalBoardOpen, setGoalBoardOpen] = useState(false);
  const [expandGoal, setExpandGoal] = useState<Goal | null>(null);
  const [retryText, setRetryText] = useState<Record<string, string>>({});
  const [detailTask, setDetailTask] = useState<Task | null>(null);
  const [taskByChat, setTaskByChat] = useState<
    Record<string, ActiveTaskRef | null>
  >(() => {
    try {
      return JSON.parse(localStorage.getItem("rw_task_by_chat") || "{}");
    } catch {
      return {};
    }
  });
  const [goalByChat, setGoalByChat] = useState<Record<string, GoalRef | null>>(
    () => {
      try {
        return JSON.parse(localStorage.getItem("rw_goal_by_chat") || "{}");
      } catch {
        return {};
      }
    },
  );
  // Vault grounding: search the vault each turn and feed matches to the model.
  const [ground, setGround] = useState<boolean>(
    () => localStorage.getItem("rw_vault_ctx") !== "0",
  );
  const [grounding, setGrounding] = useState<string | null>(null);
  const allowWrites = true; // always on; writes are still gated by propose-before-write in the bridge.
  const abortRefs = useRef<Record<string, AbortController>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Live mirrors so the async send() can tell, at completion, whether the user
  // is actually looking at that chat (to decide if a reply is "unread").
  const activeIdRef = useRef<string | null>(activeId);
  const openRef = useRef<boolean>(open);

  // Track a narrow viewport so we collapse the sidebar and keep chat visible.
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const on = () => setIsNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  // Ask once for browser-notification permission (best-effort; no-op if denied).
  useEffect(() => {
    if (
      open &&
      owner &&
      typeof Notification !== "undefined" &&
      Notification.permission === "default"
    ) {
      Notification.requestPermission().catch(() => {
        /* ignore */
      });
    }
  }, [open, owner]);
  useEffect(() => {
    localStorage.setItem("rw_open", open ? "1" : "0");
  }, [open]);
  useEffect(() => {
    localStorage.setItem("rw_expanded", expanded ? "1" : "0");
  }, [expanded]);
  useEffect(() => {
    localStorage.setItem("rw_fullscreen", fullscreen ? "1" : "0");
  }, [fullscreen]);
  // Lock background page scroll while Rockwell is full-screen.
  useEffect(() => {
    if (open && (fullscreen || isNarrow)) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = prev;
      };
    }
  }, [open, fullscreen, isNarrow]);
  useEffect(() => {
    localStorage.setItem("rw_vault_ctx", ground ? "1" : "0");
  }, [ground]);
  useEffect(() => {
    localStorage.setItem("rw_task_by_chat", JSON.stringify(taskByChat));
  }, [taskByChat]);
  useEffect(() => {
    localStorage.setItem("rw_goal_by_chat", JSON.stringify(goalByChat));
  }, [goalByChat]);
  useEffect(() => {
    if (activeId) localStorage.setItem("rw_active_chat", activeId);
  }, [activeId]);

  // (Re)load the console board whenever the Tasks/Goals tab is shown or a task/
  // goal is focused — so items added elsewhere (e.g. the Console page) appear.
  useEffect(() => {
    const hasFocus = !!(
      activeId &&
      (taskByChat[activeId] || goalByChat[activeId])
    );
    const tabWantsBoard = sidebarTab === "tasks" || sidebarTab === "goals";
    if (
      open &&
      owner &&
      token &&
      (hasFocus || tabWantsBoard || taskBoardOpen || goalBoardOpen)
    ) {
      loadBoard(token)
        .then(setBoard)
        .catch(() => {
          /* keep existing */
        });
    }
  }, [
    open,
    owner,
    token,
    fullscreen,
    sidebarTab,
    activeId,
    taskByChat,
    goalByChat,
    taskBoardOpen,
    goalBoardOpen,
  ]);

  // Auto-reconnect: while the dock is open but the model is unreachable, re-probe
  // with backoff, and re-check whenever the window regains focus. Clears the common
  // "started Ollama/the bridge after the page loaded" dead state.
  useEffect(() => {
    if (!open || status?.connected) return;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      detectLocalModel()
        .then((s) => {
          if (s.connected) {
            setStatus(s);
            return;
          }
          attempt += 1;
          timer = setTimeout(tick, Math.min(15000, 3000 * attempt));
        })
        .catch(() => {
          attempt += 1;
          timer = setTimeout(tick, Math.min(15000, 3000 * attempt));
        });
    };
    timer = setTimeout(tick, 3000);
    const onFocus = () => {
      detectLocalModel()
        .then((s) => s.connected && setStatus(s))
        .catch(() => {});
    };
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [open, status?.connected]);

  const check = useCallback(() => {
    setStatus(null);
    detectLocalModel().then(setStatus);
  }, []);

  const switchSource = useCallback((s: ModelSource) => {
    setSource(s); // repoints the model URL to that preset
    setSourceState(s);
    setUrlDraft(getModelUrl());
    setStatus(null);
    detectLocalModel().then(setStatus);
  }, []);

  // Keep the resolved model name in sync with status + source.
  useEffect(() => {
    setModelName(resolveModel(status, source));
  }, [status, source]);

  // Detect the model whenever the window opens.
  useEffect(() => {
    if (open) check();
  }, [open, check]);

  // Load the saved chat list (owner only) when the window opens.
  useEffect(() => {
    if (open && owner && token)
      listChats(token)
        .then(setChats)
        .catch(() => setChats([]));
  }, [open, owner, token]);

  // Restore the active chat's messages on open (sessions aren't kept across reloads).
  useEffect(() => {
    if (open && activeId && token && !sessions[activeId]) {
      loadChat(token, activeId)
        .then((chat) => {
          if (chat)
            setSessions((prev) => ({
              ...prev,
              [activeId]: { messages: chat.messages, streaming: false },
            }));
        })
        .catch(() => {
          /* leave empty */
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeId, token]);

  // Summon / dismiss with Cmd/Ctrl+K.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [sessions, activeId, open]);

  // Auto-grow the input to fit what you've typed (up to a max), like Claude.
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [input, open, expanded, fullscreen]);

  if (!user) return null;

  const model = modelName;
  const messages = (activeId && sessions[activeId]?.messages) || [];
  const streaming = !!(activeId && sessions[activeId]?.streaming);
  const activeTask: ActiveTaskRef | null = activeId
    ? (taskByChat[activeId] ?? null)
    : null;
  const activeGoal: GoalRef | null = activeId
    ? (goalByChat[activeId] ?? null)
    : null;
  const activeGoalFull = activeGoal
    ? (board?.goals?.find((g) => g.id === activeGoal.id) ?? null)
    : null;
  const runningCount = Object.values(sessions).filter(
    (s) => s.streaming,
  ).length;
  const unreadCount = Object.values(unread).filter(Boolean).length;
  const patchSession = (id: string, up: (s: ChatSession) => ChatSession) =>
    setSessions((prev) => ({
      ...prev,
      [id]: up(prev[id] || { messages: [], streaming: false }),
    }));

  function stop() {
    if (!activeId) return;
    abortRefs.current[activeId]?.abort();
    delete abortRefs.current[activeId];
    patchSession(activeId, (s) => ({ ...s, streaming: false }));
  }

  function chooseModel(id: string) {
    setPreferredModel(source, id);
    setModelName(id);
  }

  function newChat() {
    const id = newChatId();
    setSessions((prev) => ({
      ...prev,
      [id]: { messages: [], streaming: false },
    }));
    setActiveId(id);
    setInput("");
    setShowChats(false);
  }

  async function openChat(id: string) {
    if (!token) return;
    setActiveId(id);
    setShowChats(false);
    setUnread((u) => {
      if (!u[id]) return u;
      const n = { ...u };
      delete n[id];
      return n;
    });
    if (!sessions[id]) {
      const chat = await loadChat(token, id);
      patchSession(id, () => ({
        messages: chat?.messages ?? [],
        streaming: false,
      }));
    }
  }

  async function archiveChat(id: string) {
    if (!token) return;
    const next = await archiveChatStore(token, id);
    setChats(next);
    setSessions((prev) => {
      const c = { ...prev };
      delete c[id];
      return c;
    });
    if (activeId === id) newChat();
  }

  async function commitRename(id: string) {
    if (!token) {
      setRenamingId(null);
      return;
    }
    const title = renameDraft.trim();
    setRenamingId(null);
    if (title) setChats(await renameChat(token, id, title));
  }

  async function persistTurn(chatId: string, finalMsgs: ChatMsg[]) {
    if (!owner || !token) return;
    const existing = chats.find((c) => c.id === chatId);
    const now = new Date().toISOString();
    const chat: Chat = {
      id: chatId,
      title: existing?.title || autoTitle(finalMsgs),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      source,
      model: model || undefined,
      messages: finalMsgs,
    };
    try {
      setChats(await saveChat(token, chat));
    } catch {
      /* offline — keep chatting */
    }
  }

  async function setTaskStatus(taskId: string, next: Task["status"]) {
    if (!token || !board) return;
    const updated: Board = {
      ...board,
      tasks: board.tasks.map((t) =>
        t.id === taskId
          ? { ...t, status: next, updatedAt: new Date().toISOString() }
          : t,
      ),
    };
    setBoard(updated);
    try {
      await saveBoard(updated, token);
    } catch {
      /* keep local state; retry later */
    }
  }

  function refreshBoard() {
    if (token)
      loadBoard(token)
        .then(setBoard)
        .catch(() => {
          /* keep existing */
        });
  }

  // ── Schedule (today's freeform plan) ────────────────────────────────────────
  async function addScheduleItem() {
    const text = newSchedText.trim();
    if (!text || !token || !board) return;
    const updated: Board = {
      ...board,
      schedule: [
        ...(board.schedule ?? []),
        newScheduleItem(newSchedTime, text),
      ],
    };
    setBoard(updated);
    setNewSchedTime("");
    setNewSchedText("");
    try {
      await saveBoard(updated, token);
    } catch {
      /* keep local; retry later */
    }
  }

  async function toggleSchedDone(id: string) {
    if (!token || !board) return;
    const updated: Board = {
      ...board,
      schedule: (board.schedule ?? []).map((s) =>
        s.id === id
          ? { ...s, done: !s.done, updatedAt: new Date().toISOString() }
          : s,
      ),
    };
    setBoard(updated);
    try {
      await saveBoard(updated, token);
    } catch {
      /* keep local */
    }
  }

  async function deleteSchedItem(id: string) {
    if (!token || !board) return;
    const updated: Board = {
      ...board,
      schedule: (board.schedule ?? []).filter((s) => s.id !== id),
    };
    setBoard(updated);
    try {
      await saveBoard(updated, token);
    } catch {
      /* keep local */
    }
  }

  // Compose today's schedule + tasks + goals and ask Rockwell for a read on the day.
  function readMyDay() {
    if (!board) return;
    const items = [...(board.schedule ?? [])].sort(
      (a, z) =>
        scheduleMinutes(a.time) - scheduleMinutes(z.time) ||
        a.createdAt.localeCompare(z.createdAt),
    );
    const today = new Date().toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    const sched = items.length
      ? items
          .map((s) => `${s.time || "—"} · ${s.text}${s.done ? " (done)" : ""}`)
          .join("\n")
      : "(nothing scheduled yet)";
    const openT =
      board.tasks
        .filter((t) => t.status !== "done")
        .slice(0, 20)
        .map((t) => `- ${t.title}${t.due ? ` (due ${t.due})` : ""}`)
        .join("\n") || "(none)";
    const goals =
      (board.goals ?? [])
        .map(
          (g) => `- ${HORIZON_LABEL[g.horizon]}: ${g.title} (${g.progress}%)`,
        )
        .join("\n") || "(none)";
    const prompt =
      `Be my personal assistant for today (${today}). Here is my day:\n\n` +
      `SCHEDULE:\n${sched}\n\nOPEN TASKS:\n${openT}\n\nGOALS:\n${goals}\n\n` +
      `Give me a short, warm, practical read: is the day realistic, what to prioritize, any time ` +
      `conflicts or open gaps I could use, and 1–2 concrete suggestions to get the important things ` +
      `done. Talk to me directly and keep it tight.`;
    send(prompt);
  }

  async function patchTask(taskId: string, patch: Partial<Task>) {
    if (!token || !board) return;
    const updated: Board = {
      ...board,
      tasks: board.tasks.map((t) =>
        t.id === taskId
          ? { ...t, ...patch, updatedAt: new Date().toISOString() }
          : t,
      ),
    };
    setBoard(updated);
    setExpandTask((prev) =>
      prev && prev.id === taskId ? { ...prev, ...patch } : prev,
    );
    try {
      await saveBoard(updated, token);
    } catch {
      /* keep local; retry later */
    }
  }

  async function addTask() {
    const title = newTaskTitle.trim();
    if (!title || !token || !board) return;
    const bucketId = newTaskBucketId || board.buckets[0]?.id;
    if (!bucketId) return;
    const now = new Date().toISOString();
    const task: Task = {
      id: newId("t"),
      title,
      bucketId,
      status: "todo",
      priority: "none",
      due: null,
      notes: "",
      order: 0,
      createdAt: now,
      updatedAt: now,
    };
    const updated: Board = { ...board, tasks: [task, ...board.tasks] };
    setBoard(updated);
    setNewTaskTitle("");
    try {
      await saveBoard(updated, token);
    } catch {
      /* keep local; retry later */
    }
  }

  function submitNewTask() {
    const had = !!newTaskTitle.trim();
    addTask();
    if (had) setShowAddTask(false);
  }

  function taskContextFor(at: ActiveTaskRef | null): LocalMsg | null {
    if (!at) return null;
    const full = board?.tasks.find((t) => t.id === at.id);
    const notes = full?.notes?.trim();
    return {
      role: "system",
      content:
        `The user is working on a task from their Rockota console: "${at.title}" (bucket: ${at.bucket}).` +
        (notes ? `\nTask notes:\n${notes}` : "") +
        "\nHelp drive this task to completion: propose next steps, pull in any needed context (use your vault tools if available), and keep the conversation focused on it.",
    };
  }

  function startTask(t: Task, bucketName: string) {
    const id = newChatId();
    const at: ActiveTaskRef = { id: t.id, title: t.title, bucket: bucketName };
    setSessions((prev) => ({
      ...prev,
      [id]: { messages: [], streaming: false },
    }));
    setTaskByChat((prev) => ({ ...prev, [id]: at }));
    setActiveId(id);
    setInput("");
    setShowChats(false);
    if (t.status !== "doing") setTaskStatus(t.id, "doing");
    // Kick off with context so Rockwell opens with a plan (new chat, so pass id + task).
    if (status?.connected && model) {
      send(
        `Let's work on this task: "${t.title}". Give me a short plan to complete it, then we'll go step by step.`,
        id,
        at,
      );
    }
  }

  function goalContextFor(gref: GoalRef | null): LocalMsg | null {
    if (!gref) return null;
    const full = board?.goals?.find((g) => g.id === gref.id);
    const notes = full?.notes?.trim();
    return {
      role: "system",
      content:
        `The user is working toward a goal from their Rockota console: "${gref.title}" ` +
        `(horizon: ${gref.horizon}${full ? `, ${full.progress}% complete` : ""}).` +
        (notes ? `\nGoal notes:\n${notes}` : "") +
        "\nHelp make concrete progress toward it: suggest next actions, and if we make real headway, propose updating its progress with console_set_goal_progress (confirm first).",
    };
  }

  async function setGoalProgress(goalId: string, progress: number) {
    if (!token || !board) return;
    const pct = Math.max(0, Math.min(100, Math.round(progress)));
    const updated: Board = {
      ...board,
      goals: (board.goals ?? []).map((g) =>
        g.id === goalId ? { ...g, progress: pct } : g,
      ),
    };
    setBoard(updated);
    setExpandGoal((prev) =>
      prev && prev.id === goalId ? { ...prev, progress: pct } : prev,
    );
    try {
      await saveBoard(updated, token);
    } catch {
      /* keep local; retry later */
    }
  }

  function focusGoal(g: Goal) {
    setGoalBoardOpen(false);
    setExpandGoal(null);
    const id = newChatId();
    const gref: GoalRef = { id: g.id, title: g.title, horizon: g.horizon };
    setSessions((prev) => ({
      ...prev,
      [id]: { messages: [], streaming: false },
    }));
    setGoalByChat((prev) => ({ ...prev, [id]: gref }));
    setActiveId(id);
    setInput("");
    setShowChats(false);
    if (status?.connected && model) {
      send(
        `Let's make progress on my goal: "${g.title}" (currently ${g.progress}%). What are the highest-leverage next steps, and what would move the needle most?`,
        id,
        undefined,
        gref,
      );
    }
  }

  async function completeTask() {
    if (!activeId) return;
    const at = taskByChat[activeId];
    if (!at) return;
    await setTaskStatus(at.id, "done");
    setTaskByChat((prev) => ({ ...prev, [activeId]: null }));
    patchSession(activeId, (s) => ({
      ...s,
      messages: [
        ...s.messages,
        {
          role: "assistant",
          content: `✓ Marked **${at.title}** complete on your console.`,
        },
      ],
    }));
  }

  // PDF reading uses Claude's vision via the bridge; local models can't do it.
  const canAttach = source === "claude";

  async function ingestFiles(files: FileList | File[]) {
    const pdfs = Array.from(files).filter(
      (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name),
    );
    if (!pdfs.length) return;
    if (!canAttach) {
      setAttachErr(
        "PDF reading needs the Claude model — switch the source to Claude.",
      );
      return;
    }
    setAttachErr(null);
    setAttaching(true);
    try {
      for (const f of pdfs) {
        const images = await pdfToImages(f);
        if (images.length)
          setAttachments((a) => [...a, { name: f.name, images }]);
        else setAttachErr(`Couldn't render any pages from ${f.name}.`);
      }
    } catch (e) {
      setAttachErr(e instanceof Error ? e.message : "Could not read that PDF.");
    } finally {
      setAttaching(false);
    }
  }

  async function send(
    overrideText?: string,
    targetId?: string,
    taskOverride?: ActiveTaskRef,
    goalOverride?: GoalRef,
  ) {
    const chatId = targetId ?? activeId;
    const text = (overrideText ?? input).trim();
    // Attachments (PDF page images) apply only to a real user send, on the Claude source.
    const atts = overrideText === undefined && canAttach ? attachments : [];
    const imgs = atts.flatMap((a) => a.images);
    if ((!text && imgs.length === 0) || !chatId || !status?.connected || !model)
      return;
    if (sessions[chatId]?.streaming) return; // this chat is already generating
    if (runningCount >= MAX_CONCURRENT) {
      patchSession(chatId, (s) => ({
        ...s,
        messages: [
          ...s.messages,
          {
            role: "assistant",
            content: `⚠ Too many chats are generating at once (max ${MAX_CONCURRENT}). Let one finish first.`,
          },
        ],
      }));
      return;
    }
    // What's stored/shown in the transcript (text + a note of any attachments)…
    const attNote = imgs.length
      ? atts.map((a) => `📎 ${a.name} (${a.images.length} pg)`).join(", ")
      : "";
    const displayText = attNote
      ? `${text}${text ? "\n\n" : ""}_${attNote}_`
      : text;
    // …vs. what the model receives (text + image blocks on the final user turn).
    const userContent: LocalMsg["content"] = imgs.length
      ? [
          {
            type: "text" as const,
            text:
              text ||
              "Please read the attached page image(s) and transcribe/answer.",
          },
          ...imgs.map((url) => ({
            type: "image_url" as const,
            image_url: { url },
          })),
        ]
      : text;
    if (overrideText === undefined) {
      setInput("");
      setAttachments([]);
      setAttachErr(null);
    }
    const prior = sessions[chatId]?.messages ?? [];
    let history: LocalMsg[] = prior.map((m) => ({
      role: m.role,
      content: m.content,
    }));
    // Small local models have tiny context windows — keep only the most recent
    // turns within a char budget so long chats don't silently overflow/truncate.
    {
      const MAX_CTX_CHARS = 24000;
      let total = 0;
      const kept: LocalMsg[] = [];
      for (let i = history.length - 1; i >= 0; i--) {
        total += history[i].content.length;
        if (total > MAX_CTX_CHARS && kept.length) break;
        kept.unshift(history[i]);
      }
      history = kept;
    }
    patchSession(chatId, (s) => ({
      messages: [
        ...s.messages,
        { role: "user", content: displayText },
        { role: "assistant", content: "" },
      ],
      streaming: true,
    }));
    const controller = new AbortController();
    abortRefs.current[chatId] = controller;

    // Vault access takes one of two forms:
    //  • Claude path: hand the model real read-only tools (the bridge loads our
    //    MCP server). We pass the token so the bridge can enable them.
    //  • Local path: one-shot retrieval grounding — search now and inject the
    //    top matching notes as context (weaker models can't drive tools).
    const useClaudeTools = source === "claude" && owner && !!token && ground;
    let contextMsg: LocalMsg | null = null;
    let sources: string[] = [];
    if (ground && owner && token && source === "local") {
      setGrounding("Searching your vault…");
      try {
        const { hits } = await vaultSearch(text, token, 8, controller.signal);
        // Don't ground on Rockwell's own saved chat logs — that's self-referential noise.
        const useful = hits
          .filter((h) => !h.path.includes("/_rockwell_chats/"))
          .slice(0, 6);
        sources = useful.map((h) => h.path);
        if (useful.length) {
          const ctx = useful
            .map((h) => `### ${h.path}\n${h.snippet}`)
            .join("\n\n")
            .slice(0, 4000);
          contextMsg = {
            role: "system",
            content:
              "These notes came from a search of the user's Rockota vault for this question. " +
              "Ground your answer in them when relevant and cite the note path(s). If they do not cover the question, say so plainly.\n\n" +
              ctx,
          };
        }
      } catch {
        /* search failed/aborted — answer without grounding */
      }
      setGrounding(null);
    }

    // Util awareness: which notebook is open + which datasets exist.
    const utilMsgs: LocalMsg[] = [];
    if (datasets.length) {
      const list = datasets
        .map((d) => `- ${d.title} — rk.load("${d.util}", "${d.code}")`)
        .join("\n");
      utilMsgs.push({
        role: "system",
        content:
          "Datasets the user can load in a Rockota notebook with `df = await rk.load(util, code)` " +
          "(returns a pandas DataFrame):\n" +
          list,
      });
    }
    if (openNotebook) {
      utilMsgs.push({
        role: "system",
        content:
          `The user currently has the notebook "${openNotebook.title}" open. Its current contents:\n\n` +
          openNotebook.getCode().slice(0, 4000),
      });
    }

    const taskMsg = taskContextFor(taskOverride ?? taskByChat[chatId] ?? null);
    const goalMsg = goalContextFor(goalOverride ?? goalByChat[chatId] ?? null);
    const req: LocalMsg[] = [
      { role: "system", content: PERSONA },
      ...(taskMsg ? [taskMsg] : []),
      ...(goalMsg ? [goalMsg] : []),
      ...(contextMsg ? [contextMsg] : []),
      ...utilMsgs,
      ...history,
      { role: "user", content: userContent },
    ];
    const auth =
      useClaudeTools && token
        ? { token, apiBase: API_URL, allowWrites }
        : undefined;
    let acc = "";
    let stalled = false;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    const STALL_MS = 45000;
    const armStall = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        stalled = true;
        controller.abort();
      }, STALL_MS);
    };
    try {
      armStall();
      // Reset the stall timer on ANY transport activity (incl. bridge keep-alive
      // pings during long tool/subagent phases), not just on text tokens — so a
      // busy-but-silent model is no longer mistaken for a dead one.
      for await (const tok of streamLocalChat(
        model,
        req,
        controller.signal,
        auth,
        armStall,
      )) {
        armStall();
        acc += tok;
        patchSession(chatId, (s) => {
          const c = [...s.messages];
          c[c.length - 1] = { role: "assistant", content: acc, sources };
          return { ...s, messages: c };
        });
      }
    } catch (e) {
      const isAbort = (e as { name?: string })?.name === "AbortError";
      if (!isAbort || stalled) {
        const msg = stalled
          ? "⚠ Your model went quiet (no output for 45s). It may be overloaded — retry, or try a smaller model."
          : rockwellError(e, source);
        patchSession(chatId, (s) => {
          const c = [...s.messages];
          if (
            c.length &&
            c[c.length - 1].role === "assistant" &&
            !c[c.length - 1].content
          ) {
            c[c.length - 1] = { role: "assistant", content: msg };
          } else {
            c.push({ role: "assistant", content: msg });
          }
          return { ...s, messages: c };
        });
        setRetryText((r) => ({ ...r, [chatId]: text }));
      }
    } finally {
      if (stallTimer) clearTimeout(stallTimer);
      patchSession(chatId, (s) => ({ ...s, streaming: false }));
      delete abortRefs.current[chatId];
      setGrounding(null);
      if (acc.trim()) {
        setRetryText((r) => {
          const n = { ...r };
          delete n[chatId];
          return n;
        });
        const finalMsgs: ChatMsg[] = [
          ...prior,
          { role: "user", content: displayText },
          { role: "assistant", content: acc, sources },
        ];
        persistTurn(chatId, finalMsgs);
        // Insert any cells Rockwell tagged for the open notebook.
        if (openNotebook) {
          const re =
            /```rockwell-(python|markdown)(?::(top|before-code|end))?\r?\n([\s\S]*?)```/g;
          let m: RegExpExecArray | null;
          while ((m = re.exec(acc)) !== null) {
            const pos = (m[2] as "top" | "before-code" | "end") || "end";
            openNotebook.insertCell(
              m[1] === "markdown" ? "markdown" : "python",
              m[3].replace(/\s+$/, ""),
              pos,
            );
          }
        }
        // Notify if the user isn't currently looking at this chat.
        const notViewing = !openRef.current || activeIdRef.current !== chatId;
        if (notViewing) setUnread((u) => ({ ...u, [chatId]: true }));
        try {
          if (
            typeof Notification !== "undefined" &&
            Notification.permission === "granted" &&
            typeof document !== "undefined" &&
            document.hidden
          ) {
            new Notification("Rockwell", { body: "A reply is ready." });
          }
        } catch {
          /* ignore */
        }
      }
    }
  }

  // Collapsed launcher
  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        aria-label="Open Rockwell (Cmd/Ctrl+K)"
        className="fixed bottom-5 right-5 z-[60] flex items-center justify-center rounded-full shadow-lg transition-transform hover:scale-105"
        style={{
          width: 56,
          height: 56,
          background: NAVY,
          border: `2px solid ${GOLD}`,
        }}
      >
        <span
          className="absolute inset-0 rounded-full animate-pulse"
          style={{ background: `${GOLD}22` }}
        />
        <RockwellOrb size={30} />
        {unreadCount > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center"
            style={{
              background: "#008080",
              color: "#fff",
              border: "2px solid #fff",
            }}
          >
            {unreadCount}
          </span>
        )}
      </button>
    );
  }

  // Position/size: bottom-right at two sizes, or full-screen with a small inset.
  // Use the left rail only in full-screen on a wide viewport; otherwise the
  // chat list lives in an overlay so the chat window stays the priority.
  const useSidebar = fullscreen && !isNarrow;
  const showSidebar = owner && useSidebar && sidebarOpen;
  const posStyle = fullscreen
    ? { top: 0, left: 0, right: 0, bottom: 0, borderRadius: 0 }
    : isNarrow
      ? // Small screen: near-full so the whole chat + responses stay in frame.
        { top: 8, left: 8, right: 8, bottom: 8 }
      : {
          bottom: 20,
          right: 20,
          width: expanded
            ? "min(620px, calc(100vw - 40px))"
            : "min(440px, calc(100vw - 40px))",
          height: expanded ? "min(88vh, 940px)" : "min(82vh, 720px)",
        };

  const statusLine =
    status === null
      ? "Looking for your model…"
      : status.connected
        ? `${source === "claude" ? "Claude" : "Local"} · ${model ? prettyModel(source, model) : "—"}`
        : "No model connected";

  // Chat list, reused as the overlay (small/expanded) and the sidebar (fullscreen).
  const chatListInner = (
    <>
      <button
        onClick={newChat}
        className="w-full inline-flex items-center justify-center gap-2 rounded-md py-2 text-sm font-medium mb-3"
        style={{ background: GOLD, color: NAVY }}
      >
        <SquarePenIcon size={15} /> New chat
      </button>
      {chats.length === 0 ? (
        <p
          className="text-[12px] text-center mt-6"
          style={{ color: "rgba(0,0,0,0.45)" }}
        >
          No saved chats yet. Start a conversation and it'll be saved here.
        </p>
      ) : (
        <ul className="space-y-1">
          {chats.map((c) => (
            <li
              key={c.id}
              className="group flex items-center gap-1.5 rounded-md px-2 py-1.5"
              style={{
                background: c.id === activeId ? `${GOLD}1f` : "transparent",
                border: `1px solid ${c.id === activeId ? `${GOLD}44` : "transparent"}`,
              }}
            >
              {renamingId === c.id ? (
                <>
                  <input
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitRename(c.id);
                      if (e.key === "Escape") setRenamingId(null);
                    }}
                    className="flex-1 rounded px-1.5 py-0.5 text-[13px]"
                    style={{
                      background: NAVY,
                      border: `1px solid ${GOLD}55`,
                      color: "#1f2a44",
                    }}
                  />
                  <button
                    onClick={() => commitRename(c.id)}
                    title="Save name"
                    className="p-1 rounded hover:bg-black/5"
                    style={{ color: GOLD }}
                  >
                    <CheckIcon size={14} />
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => openChat(c.id)}
                    className="flex-1 min-w-0 text-left"
                    title={c.title}
                  >
                    <span className="flex items-center gap-1.5">
                      {sessions[c.id]?.streaming ? (
                        <span
                          className="animate-pulse"
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 9999,
                            background: GOLD,
                            flexShrink: 0,
                          }}
                        />
                      ) : unread[c.id] ? (
                        <span
                          title="New reply"
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 9999,
                            background: "#008080",
                            flexShrink: 0,
                          }}
                        />
                      ) : null}
                      <span
                        className="truncate text-[13px]"
                        style={{
                          color: "#1f2a44",
                          fontWeight: unread[c.id] ? 600 : 400,
                        }}
                      >
                        {c.title}
                      </span>
                    </span>
                    <span
                      className="block text-[10px]"
                      style={{ color: "rgba(0,0,0,0.4)" }}
                    >
                      {sessions[c.id]?.streaming
                        ? "working…"
                        : unread[c.id]
                          ? "new reply"
                          : c.updatedAt
                            ? c.updatedAt.slice(0, 10)
                            : ""}
                      {c.source === "claude"
                        ? " · Claude"
                        : c.source === "local"
                          ? " · Local"
                          : ""}
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      setRenamingId(c.id);
                      setRenameDraft(c.title);
                    }}
                    title="Rename"
                    className="p-1 rounded hover:bg-black/5 opacity-0 group-hover:opacity-100"
                    style={{ color: "rgba(0,0,0,0.6)" }}
                  >
                    <PencilIcon size={13} />
                  </button>
                  <button
                    onClick={() => archiveChat(c.id)}
                    title="Archive"
                    className="p-1 rounded hover:bg-black/5 opacity-0 group-hover:opacity-100"
                    style={{ color: "rgba(0,0,0,0.6)" }}
                  >
                    <ArchiveIcon size={13} />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );

  // Console tasks. The compact Tasks tab shows only what's due today (+ overdue);
  // the full board lives in the expanded view.
  const openTasks = board ? board.tasks.filter((t) => t.status !== "done") : [];
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayTasks = openTasks
    .filter((t) => t.due && t.due <= todayStr)
    .sort((a, b) => (a.due || "").localeCompare(b.due || ""));
  const taskListInner = (
    <>
      {!board ? (
        <p
          className="text-[12px] text-center mt-6"
          style={{ color: "rgba(0,0,0,0.45)" }}
        >
          Loading your console…
        </p>
      ) : detailTask ? (
        <div>
          <button
            onClick={() => setDetailTask(null)}
            className="text-[11px] mb-2"
            style={{ color: GOLD }}
          >
            ← Tasks
          </button>
          <div className="text-sm font-semibold" style={{ color: "#0f2e2e" }}>
            {detailTask.title}
          </div>
          <div
            className="text-[11px] mt-1"
            style={{ color: "rgba(0,0,0,0.5)" }}
          >
            {board.buckets.find((x) => x.id === detailTask.bucketId)?.name ||
              "—"}
            {` · ${STATUS_LABEL[detailTask.status]}`}
            {detailTask.priority !== "none"
              ? ` · ${PRIORITY_LABEL[detailTask.priority]}`
              : ""}
            {detailTask.due ? ` · due ${detailTask.due}` : ""}
          </div>
          {detailTask.notes?.trim() ? (
            <div
              className="rw-md mt-2 text-[13px]"
              style={{ color: "#1f2a44" }}
            >
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {detailTask.notes}
              </ReactMarkdown>
            </div>
          ) : (
            <p
              className="mt-2 text-[12px]"
              style={{ color: "rgba(0,0,0,0.4)" }}
            >
              No notes.
            </p>
          )}
          <button
            onClick={() => {
              if (!detailTask) return;
              const t = detailTask;
              const bn =
                board.buckets.find((x) => x.id === t.bucketId)?.name || "";
              setDetailTask(null);
              startTask(t, bn);
            }}
            className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-md py-2 text-sm font-medium"
            style={{ background: GOLD, color: NAVY }}
          >
            Work on this with Rockwell
          </button>
          <button
            onClick={() => {
              if (!detailTask) return;
              setTaskStatus(detailTask.id, "done");
              setDetailTask(null);
            }}
            className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-md py-2 text-sm font-medium"
            style={{
              background: "transparent",
              color: GOLD,
              border: `1px solid ${GOLD}59`,
            }}
          >
            <CheckIcon size={15} /> Mark complete
          </button>
        </div>
      ) : (
        <>
          {/* Today's schedule — freeform, time-based plan (not tasks) */}
          <div className="mb-3">
            <div className="flex items-center justify-between mb-1 px-1">
              <span
                className="text-[10px] uppercase tracking-wide font-semibold"
                style={{ color: GOLD }}
              >
                Schedule · Today
              </span>
              <button
                onClick={readMyDay}
                title="Rockwell's read on your day"
                className="inline-flex items-center gap-1 text-[10px] font-medium"
                style={{ color: GOLD }}
              >
                <SparklesIcon size={12} /> Read my day
              </button>
            </div>
            {(board.schedule ?? []).length === 0 ? (
              <p
                className="text-[11px] px-1 mb-1"
                style={{ color: "rgba(0,0,0,0.4)" }}
              >
                Add what you’re doing today — e.g. 1:00 PM · Museum.
              </p>
            ) : (
              <ul className="space-y-0.5 mb-1">
                {[...(board.schedule ?? [])]
                  .sort(
                    (a, z) =>
                      scheduleMinutes(a.time) - scheduleMinutes(z.time) ||
                      a.createdAt.localeCompare(z.createdAt),
                  )
                  .map((s) => (
                    <li
                      key={s.id}
                      className="group/sch flex items-center gap-1.5 rounded-md px-1 py-1"
                    >
                      <button
                        onClick={() => toggleSchedDone(s.id)}
                        title="Toggle done"
                        className="shrink-0 inline-flex items-center justify-center rounded-full"
                        style={{
                          width: 16,
                          height: 16,
                          border: `1.5px solid ${s.done ? GOLD : "rgba(0,0,0,0.25)"}`,
                          background: s.done ? GOLD : "transparent",
                        }}
                      >
                        {s.done && (
                          <CheckIcon size={10} style={{ color: "#fff" }} />
                        )}
                      </button>
                      <span
                        className="shrink-0 text-[10px] font-medium w-14"
                        style={{ color: "#0f2e2e" }}
                      >
                        {s.time || "—"}
                      </span>
                      <span
                        className="flex-1 min-w-0 truncate text-[12px]"
                        style={{
                          color: s.done ? "rgba(0,0,0,0.4)" : "#1f2a44",
                          textDecoration: s.done ? "line-through" : "none",
                        }}
                      >
                        {s.text}
                      </span>
                      <button
                        onClick={() => deleteSchedItem(s.id)}
                        title="Remove"
                        className="shrink-0 opacity-0 group-hover/sch:opacity-100"
                        style={{ color: "rgba(0,0,0,0.35)" }}
                      >
                        <XIcon size={12} />
                      </button>
                    </li>
                  ))}
              </ul>
            )}
            {showAddSched ? (
              <div className="flex items-center gap-1">
                <input
                  value={newSchedTime}
                  onChange={(e) => setNewSchedTime(e.target.value)}
                  placeholder="1:00 PM"
                  className="w-16 rounded-md px-2 py-1 text-[11px] focus:outline-none"
                  style={{
                    background: "#fff",
                    border: `1px solid ${GOLD}40`,
                    color: "#1f2a44",
                  }}
                />
                <input
                  value={newSchedText}
                  autoFocus
                  onChange={(e) => setNewSchedText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") addScheduleItem();
                    if (e.key === "Escape") {
                      setNewSchedText("");
                      setShowAddSched(false);
                    }
                  }}
                  placeholder="What’s happening…"
                  className="flex-1 min-w-0 rounded-md px-2 py-1 text-[12px] focus:outline-none"
                  style={{
                    background: "#fff",
                    border: `1px solid ${GOLD}40`,
                    color: "#1f2a44",
                  }}
                />
                <button
                  onClick={addScheduleItem}
                  disabled={!newSchedText.trim()}
                  title="Add"
                  className="shrink-0 inline-flex items-center justify-center rounded-md disabled:opacity-40"
                  style={{
                    width: 28,
                    height: 28,
                    background: GOLD,
                    color: "#fff",
                  }}
                >
                  <PlusIcon size={14} />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowAddSched(true)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-medium"
                style={{ border: `1px dashed ${GOLD}59`, color: GOLD }}
              >
                <PlusIcon size={13} /> Add to schedule
              </button>
            )}
            <div
              className="mt-3 border-t"
              style={{ borderColor: "rgba(0,0,0,0.08)" }}
            />
          </div>

          <button
            onClick={() => setTaskBoardOpen(true)}
            className="mb-2 w-full inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] font-medium"
            style={{ background: `${GOLD}14`, color: GOLD }}
          >
            <Maximize2Icon size={13} /> Expand tasks
          </button>
          {/* Quick add — collapsed to a button until you choose to add */}
          {!showAddTask ? (
            <button
              onClick={() => setShowAddTask(true)}
              className="mb-3 w-full inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-[12px] font-medium"
              style={{ border: `1px dashed ${GOLD}59`, color: GOLD }}
            >
              <PlusIcon size={14} /> New task
            </button>
          ) : (
            <div className="mb-3">
              <div className="flex items-center gap-1.5">
                <input
                  autoFocus
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") submitNewTask();
                    if (e.key === "Escape") {
                      setNewTaskTitle("");
                      setShowAddTask(false);
                    }
                  }}
                  placeholder="Add a task…"
                  className="flex-1 rounded-lg px-3 py-2 text-[13px] focus:outline-none"
                  style={{
                    background: "#ffffff",
                    border: `1px solid ${GOLD}40`,
                    color: "#1f2a44",
                  }}
                />
                <button
                  onClick={submitNewTask}
                  disabled={!newTaskTitle.trim()}
                  title="Add task"
                  className="shrink-0 inline-flex items-center justify-center rounded-lg disabled:opacity-40"
                  style={{
                    width: 34,
                    height: 34,
                    background: GOLD,
                    color: "#ffffff",
                  }}
                >
                  <PlusIcon size={17} />
                </button>
              </div>
              <div className="mt-1.5 flex items-center gap-1.5">
                <select
                  value={newTaskBucketId || board.buckets[0]?.id || ""}
                  onChange={(e) => setNewTaskBucketId(e.target.value)}
                  className="flex-1 rounded-md px-2 py-1 text-[11px] focus:outline-none"
                  style={{
                    background: "#ffffff",
                    color: "rgba(0,0,0,0.55)",
                    border: `1px solid ${GOLD}26`,
                  }}
                >
                  {board.buckets.map((b) => (
                    <option
                      key={b.id}
                      value={b.id}
                      style={{ background: "#ffffff", color: "#1f2a44" }}
                    >
                      {b.name}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => {
                    setNewTaskTitle("");
                    setShowAddTask(false);
                  }}
                  className="px-2 py-1 text-[11px]"
                  style={{ color: "rgba(0,0,0,0.45)" }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
          <div
            className="text-[10px] uppercase tracking-wide mb-1 px-1 font-semibold"
            style={{ color: GOLD }}
          >
            Today
          </div>
          {todayTasks.length === 0 ? (
            <p
              className="text-[12px] text-center mt-3 leading-relaxed"
              style={{ color: "rgba(0,0,0,0.45)" }}
            >
              Nothing due today.
              <br />
              Hit <span style={{ color: GOLD }}>Expand tasks</span> to see
              everything.
            </p>
          ) : (
            <ul className="space-y-1">
              {todayTasks.map((t) => (
                <li
                  key={t.id}
                  className="group/task flex items-center gap-1 rounded-md pr-1"
                  style={{
                    background:
                      activeTask?.id === t.id ? `${GOLD}1f` : "transparent",
                    border: `1px solid ${activeTask?.id === t.id ? `${GOLD}44` : "transparent"}`,
                  }}
                >
                  <button
                    onClick={() => setTaskStatus(t.id, "done")}
                    title="Mark complete"
                    className="shrink-0 ml-1.5 inline-flex items-center justify-center rounded-full transition-colors"
                    style={{
                      width: 18,
                      height: 18,
                      border: `1.5px solid ${t.status === "doing" ? "#f59e0b" : "rgba(0,0,0,0.28)"}`,
                    }}
                  >
                    <CheckIcon
                      size={11}
                      className="opacity-0 group-hover/task:opacity-100"
                      style={{ color: GOLD }}
                    />
                  </button>
                  <button
                    onClick={() => setDetailTask(t)}
                    title={t.title}
                    className="flex-1 min-w-0 text-left px-1 py-1.5 flex items-center gap-2"
                  >
                    <span
                      className="flex-1 min-w-0 truncate text-[13px]"
                      style={{ color: "#1f2a44" }}
                    >
                      {t.title}
                    </span>
                    {t.due && (
                      <span
                        className="text-[10px] shrink-0"
                        style={{
                          color:
                            t.due < todayStr ? "#dc2626" : "rgba(0,0,0,0.4)",
                        }}
                      >
                        {t.due.slice(5)}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );

  // Console goals (fullscreen Goals tab), grouped by horizon with progress bars.
  const goalListInner = (
    <>
      {(board?.goals?.length ?? 0) > 0 && (
        <button
          onClick={() => {
            setExpandGoal(null);
            setGoalBoardOpen(true);
          }}
          className="mb-2 w-full inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] font-medium"
          style={{ background: `${GOLD}14`, color: GOLD }}
        >
          <Maximize2Icon size={13} /> Expand goals
        </button>
      )}
      {!board ? (
        <p
          className="text-[12px] text-center mt-6"
          style={{ color: "rgba(0,0,0,0.45)" }}
        >
          Loading your console…
        </p>
      ) : (board.goals?.length ?? 0) === 0 ? (
        <p
          className="text-[12px] text-center mt-6"
          style={{ color: "rgba(0,0,0,0.45)" }}
        >
          No goals yet. Add them in the Console.
        </p>
      ) : (
        HORIZONS.map((h) => {
          const items = (board.goals || []).filter((g) => g.horizon === h);
          if (!items.length) return null;
          return (
            <div key={h} className="mb-3">
              <div
                className="text-[10px] uppercase tracking-wide mb-1 px-1"
                style={{ color: "rgba(0,0,0,0.4)" }}
              >
                {HORIZON_LABEL[h]}
              </div>
              <ul className="space-y-1.5">
                {items.map((g) => (
                  <li key={g.id}>
                    <button
                      onClick={() => {
                        setExpandGoal(g);
                        setGoalBoardOpen(true);
                      }}
                      title={g.title}
                      className="w-full text-left rounded-md px-2 py-1.5"
                      style={{
                        background:
                          activeGoal?.id === g.id ? `${GOLD}1f` : "transparent",
                        border: `1px solid ${activeGoal?.id === g.id ? `${GOLD}44` : "transparent"}`,
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="flex-1 min-w-0 truncate text-[13px]"
                          style={{ color: "#1f2a44" }}
                        >
                          {g.title}
                        </span>
                        <span
                          className="text-[10px]"
                          style={{ color: "rgba(0,0,0,0.5)" }}
                        >
                          {g.progress}%
                        </span>
                      </div>
                      <div
                        className="mt-1 h-1.5 rounded-full overflow-hidden"
                        style={{ background: "rgba(0,0,0,0.08)" }}
                      >
                        <div
                          style={{
                            width: `${Math.max(0, Math.min(100, g.progress))}%`,
                            height: "100%",
                            background: GOLD,
                          }}
                        />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      )}
    </>
  );

  const sidebarContent =
    sidebarTab === "chats"
      ? chatListInner
      : sidebarTab === "tasks"
        ? taskListInner
        : goalListInner;

  // Full-screen left rail: its own tab header + the content.
  const sidebarBody = (
    <div className="flex-1 overflow-y-auto px-2.5 pb-3 pt-2">
      {chatListInner}
    </div>
  );

  // Expanded task dashboard (fullscreen overlay inside the Rockwell window):
  // Today (due today + overdue), all open tasks by bucket, and this week's completions.
  const taskBoardOverlay =
    taskBoardOpen && board
      ? (() => {
          const today = new Date().toISOString().slice(0, 10);
          const weekStart = (() => {
            const d = new Date();
            d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // back to Monday
            d.setHours(0, 0, 0, 0);
            return d.toISOString();
          })();
          const all = board.tasks;
          const openAll = all.filter((t) => t.status !== "done");
          const dueToday = openAll
            .filter((t) => t.due && t.due <= today)
            .sort((a, b) => (a.due || "").localeCompare(b.due || ""));
          const completedWeek = all
            .filter(
              (t) => t.status === "done" && (t.updatedAt || "") >= weekStart,
            )
            .sort((a, b) =>
              (b.updatedAt || "").localeCompare(a.updatedAt || ""),
            );
          const dueTodayIds = new Set(dueToday.map((t) => t.id));
          const bucketName = (id: string) =>
            board.buckets.find((x) => x.id === id)?.name || "—";

          const card = (t: Task, showBucket: boolean) => (
            <div
              key={t.id}
              className="group/row rounded-lg px-2.5 py-2 flex items-start gap-2"
              style={{ background: NAVY, border: `1px solid ${GOLD}22` }}
            >
              <button
                onClick={() => setTaskStatus(t.id, "done")}
                title="Mark complete"
                className="shrink-0 mt-0.5 inline-flex items-center justify-center rounded-full"
                style={{
                  width: 17,
                  height: 17,
                  border: `1.5px solid ${t.status === "doing" ? "#f59e0b" : "rgba(0,0,0,0.28)"}`,
                }}
              >
                <CheckIcon
                  size={11}
                  className="opacity-0 group-hover/row:opacity-100"
                  style={{ color: GOLD }}
                />
              </button>
              <button
                onClick={() => setExpandTask(t)}
                className="min-w-0 flex-1 text-left"
                title="Edit task"
              >
                <p
                  className="text-[13px] leading-snug"
                  style={{ color: "#1f2a44" }}
                >
                  {t.title}
                </p>
                <div className="flex flex-wrap items-center gap-x-2 mt-0.5">
                  {t.due && (
                    <span
                      className="text-[10px]"
                      style={{
                        color: t.due < today ? "#dc2626" : "rgba(0,0,0,0.45)",
                      }}
                    >
                      due {t.due.slice(5)}
                    </span>
                  )}
                  {t.priority !== "none" && (
                    <span
                      className="text-[10px]"
                      style={{ color: "rgba(0,0,0,0.4)" }}
                    >
                      {PRIORITY_LABEL[t.priority]}
                    </span>
                  )}
                  {showBucket && (
                    <span
                      className="text-[10px]"
                      style={{ color: "rgba(0,0,0,0.4)" }}
                    >
                      {bucketName(t.bucketId)}
                    </span>
                  )}
                </div>
              </button>
            </div>
          );
          const doneCard = (t: Task) => (
            <div
              key={t.id}
              className="rounded-lg px-2.5 py-2 flex items-center gap-2"
              style={{ background: NAVY, border: `1px solid ${GOLD}14` }}
            >
              <CheckIcon
                size={13}
                className="shrink-0"
                style={{ color: GOLD }}
              />
              <span
                className="flex-1 min-w-0 truncate text-[12px] line-through"
                style={{ color: "rgba(0,0,0,0.4)" }}
              >
                {t.title}
              </span>
            </div>
          );
          const column = (
            key: string,
            title: string,
            count: number,
            accent: boolean,
            body: ReactNode,
          ) => (
            <div
              key={key}
              className="w-56 shrink-0 rounded-xl flex flex-col"
              style={{
                background: PANEL,
                border: `1px solid ${accent ? `${GOLD}55` : `${GOLD}22`}`,
              }}
            >
              <div
                className="flex items-center justify-between px-3 py-2 rounded-t-xl"
                style={{
                  borderBottom: `1px solid ${GOLD}18`,
                  background: accent ? `${GOLD}14` : "transparent",
                }}
              >
                <span
                  className="text-[12px] font-semibold"
                  style={{ color: accent ? GOLD : "#0f2e2e" }}
                >
                  {title}
                </span>
                <span
                  className="text-[11px] tabular-nums"
                  style={{ color: "rgba(0,0,0,0.4)" }}
                >
                  {count}
                </span>
              </div>
              <div className="p-2 space-y-1.5">{body}</div>
            </div>
          );

          const yr = new Date().getFullYear();
          const booksThisYear = (board.reading ?? []).filter(
            (r) => (r.finishedAt || "").slice(0, 4) === String(yr),
          );
          const stats: [string, number][] = [
            [`Books read '${String(yr).slice(2)}`, booksThisYear.length],
            ["Due today", dueToday.length],
            ["Open", openAll.length],
            ["Done this week", completedWeek.length],
          ];

          return (
            <div
              className="absolute inset-0 z-[70] flex flex-col"
              style={{ background: NAVY }}
            >
              <div
                className="flex items-center gap-2.5 px-4 py-3"
                style={{
                  background: PANEL,
                  borderBottom: `1px solid ${GOLD}22`,
                }}
              >
                <button
                  onClick={() => setTaskBoardOpen(false)}
                  title="Back to chat"
                  className="p-1.5 rounded-md hover:bg-black/5"
                >
                  <Minimize2Icon
                    size={16}
                    style={{ color: "rgba(0,0,0,0.7)" }}
                  />
                </button>
                <span
                  className="text-sm font-semibold"
                  style={{ color: "#0f2e2e" }}
                >
                  Tasks
                </span>
                <div className="flex-1" />
                <button
                  onClick={refreshBoard}
                  title="Refresh"
                  className="p-1.5 rounded-md hover:bg-black/5"
                >
                  <RefreshCwIcon
                    size={15}
                    style={{ color: "rgba(0,0,0,0.6)" }}
                  />
                </button>
                <button
                  onClick={() => setTaskBoardOpen(false)}
                  title="Close"
                  className="p-1.5 rounded-md hover:bg-black/5"
                >
                  <XIcon size={16} style={{ color: "rgba(0,0,0,0.7)" }} />
                </button>
              </div>

              <div className="px-4 pt-3 grid grid-cols-4 gap-2">
                {stats.map(([label, val]) => (
                  <div
                    key={label}
                    className="rounded-lg px-3 py-2"
                    style={{ background: PANEL, border: `1px solid ${GOLD}22` }}
                  >
                    <div
                      className="text-[20px] font-semibold leading-tight"
                      style={{ color: GOLD }}
                    >
                      {val}
                    </div>
                    <div
                      className="text-[10px] uppercase tracking-wide"
                      style={{ color: "rgba(0,0,0,0.45)" }}
                    >
                      {label}
                    </div>
                  </div>
                ))}
              </div>

              {booksThisYear.length > 0 && (
                <div className="px-4 pt-2">
                  <div
                    className="rounded-lg px-3 py-2"
                    style={{ background: PANEL, border: `1px solid ${GOLD}22` }}
                  >
                    <div
                      className="text-[10px] uppercase tracking-wide mb-1.5"
                      style={{ color: GOLD }}
                    >
                      📚 Read this year
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {booksThisYear.map((r) => (
                        <span
                          key={r.id}
                          className="text-[11px] rounded-full px-2 py-0.5"
                          style={{
                            background: `${GOLD}12`,
                            color: "#0f2e2e",
                            border: `1px solid ${GOLD}2e`,
                          }}
                        >
                          {r.title}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex-1 overflow-auto px-4 py-3">
                <div className="flex gap-3 items-start">
                  {column(
                    "__due",
                    "Due today",
                    dueToday.length,
                    true,
                    dueToday.length === 0 ? (
                      <p
                        className="text-[12px] px-1 py-1.5"
                        style={{ color: "rgba(0,0,0,0.4)" }}
                      >
                        Nothing due today.
                      </p>
                    ) : (
                      dueToday.map((t) => card(t, true))
                    ),
                  )}

                  {board.buckets.map((b) => {
                    const items = openAll.filter(
                      (t) => t.bucketId === b.id && !dueTodayIds.has(t.id),
                    );
                    return column(
                      b.id,
                      b.name,
                      items.length,
                      false,
                      items.length === 0 ? (
                        <p
                          className="text-[12px] px-1 py-1.5"
                          style={{ color: "rgba(0,0,0,0.3)" }}
                        >
                          Empty.
                        </p>
                      ) : (
                        items.map((t) => card(t, false))
                      ),
                    );
                  })}

                  {completedWeek.length > 0 &&
                    column(
                      "__done",
                      "Done this week",
                      completedWeek.length,
                      false,
                      completedWeek.map(doneCard),
                    )}
                </div>
              </div>

              {expandTask && (
                <div
                  className="absolute inset-0 z-[80] flex items-center justify-center p-4"
                  style={{ background: "rgba(0,0,0,0.35)" }}
                  onClick={() => setExpandTask(null)}
                >
                  <div
                    className="w-full max-w-sm rounded-xl p-4"
                    style={{ background: NAVY, border: `1px solid ${GOLD}44` }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div
                      className="text-sm font-semibold"
                      style={{ color: "#0f2e2e" }}
                    >
                      {expandTask.title}
                    </div>
                    <div
                      className="text-[11px] mb-3"
                      style={{ color: "rgba(0,0,0,0.5)" }}
                    >
                      {bucketName(expandTask.bucketId)} ·{" "}
                      {STATUS_LABEL[expandTask.status]}
                    </div>
                    <label
                      className="block text-[11px] mb-2"
                      style={{ color: "rgba(0,0,0,0.6)" }}
                    >
                      Due date
                      <input
                        type="date"
                        value={expandTask.due ?? ""}
                        onChange={(e) =>
                          patchTask(expandTask.id, {
                            due: e.target.value || null,
                          })
                        }
                        className="mt-1 w-full rounded-md px-2 py-1.5 text-[13px] focus:outline-none"
                        style={{
                          background: NAVY,
                          border: `1px solid ${GOLD}40`,
                          color: "#1f2a44",
                        }}
                      />
                    </label>
                    <label
                      className="block text-[11px] mb-3"
                      style={{ color: "rgba(0,0,0,0.6)" }}
                    >
                      Priority
                      <select
                        value={expandTask.priority}
                        onChange={(e) =>
                          patchTask(expandTask.id, {
                            priority: e.target.value as Task["priority"],
                          })
                        }
                        className="mt-1 w-full rounded-md px-2 py-1.5 text-[12px] focus:outline-none"
                        style={{
                          background: NAVY,
                          border: `1px solid ${GOLD}40`,
                          color: "#1f2a44",
                        }}
                      >
                        {Object.keys(PRIORITY_LABEL).map((p) => (
                          <option key={p} value={p}>
                            {PRIORITY_LABEL[p as Task["priority"]]}
                          </option>
                        ))}
                      </select>
                    </label>
                    {expandTask.notes?.trim() && (
                      <div
                        className="rw-md text-[12px] mb-3"
                        style={{ color: "#1f2a44" }}
                      >
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {expandTask.notes}
                        </ReactMarkdown>
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          setTaskStatus(expandTask.id, "done");
                          setExpandTask(null);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[12px] font-medium"
                        style={{
                          background: "transparent",
                          color: GOLD,
                          border: `1px solid ${GOLD}59`,
                        }}
                      >
                        <CheckIcon size={14} /> Complete
                      </button>
                      <button
                        onClick={() => setExpandTask(null)}
                        className="flex-1 rounded-md py-1.5 text-[12px] font-medium"
                        style={{ background: GOLD, color: NAVY }}
                      >
                        Done
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()
      : null;

  // Expanded goals board (fullscreen overlay): the full list of goals grouped by
  // horizon. Clicking a goal opens its detail — it does NOT start a Rockwell chat;
  // engaging Rockwell is an explicit button inside the detail.
  const goalBoardOverlay =
    goalBoardOpen && board
      ? (() => {
          const allGoals = board.goals ?? [];
          const avgFor = (h: string) => {
            const items = allGoals.filter((g) => g.horizon === h);
            return items.length
              ? Math.round(
                  items.reduce((s, g) => s + g.progress, 0) / items.length,
                )
              : 0;
          };
          const stats: [string, string][] = [
            ["Goals", String(allGoals.length)],
            ...HORIZONS.map(
              (h) =>
                [
                  `${HORIZON_LABEL[h]} avg`,
                  allGoals.some((g) => g.horizon === h) ? `${avgFor(h)}%` : "—",
                ] as [string, string],
            ),
          ];

          const goalCard = (g: Goal) => {
            const done = g.progress >= 100;
            return (
              <button
                key={g.id}
                onClick={() => setExpandGoal(g)}
                title={g.title}
                className="w-full text-left rounded-lg px-2.5 py-2"
                style={{ background: NAVY, border: `1px solid ${GOLD}22` }}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`flex-1 min-w-0 text-[13px] leading-snug ${done ? "line-through" : ""}`}
                    style={{ color: done ? "rgba(0,0,0,0.4)" : "#1f2a44" }}
                  >
                    {g.title}
                  </span>
                  <span
                    className="text-[10px] tabular-nums shrink-0"
                    style={{ color: "rgba(0,0,0,0.5)" }}
                  >
                    {g.progress}%
                  </span>
                </div>
                <div
                  className="mt-1.5 h-1.5 rounded-full overflow-hidden"
                  style={{ background: "rgba(0,0,0,0.08)" }}
                >
                  <div
                    style={{
                      width: `${Math.max(0, Math.min(100, g.progress))}%`,
                      height: "100%",
                      background: GOLD,
                    }}
                  />
                </div>
                {g.target && (
                  <div
                    className="mt-1 text-[10px]"
                    style={{ color: "rgba(0,0,0,0.4)" }}
                  >
                    Target {g.target}
                  </div>
                )}
              </button>
            );
          };

          const column = (
            key: string,
            title: string,
            count: number,
            body: ReactNode,
          ) => (
            <div
              key={key}
              className="w-64 shrink-0 rounded-xl flex flex-col"
              style={{ background: PANEL, border: `1px solid ${GOLD}22` }}
            >
              <div
                className="flex items-center justify-between px-3 py-2 rounded-t-xl"
                style={{ borderBottom: `1px solid ${GOLD}18` }}
              >
                <span
                  className="text-[12px] font-semibold"
                  style={{ color: "#0f2e2e" }}
                >
                  {title}
                </span>
                <span
                  className="text-[11px] tabular-nums"
                  style={{ color: "rgba(0,0,0,0.4)" }}
                >
                  {count}
                </span>
              </div>
              <div className="p-2 space-y-1.5">{body}</div>
            </div>
          );

          return (
            <div
              className="absolute inset-0 z-[70] flex flex-col"
              style={{ background: NAVY }}
            >
              <div
                className="flex items-center gap-2.5 px-4 py-3"
                style={{
                  background: PANEL,
                  borderBottom: `1px solid ${GOLD}22`,
                }}
              >
                <button
                  onClick={() => setGoalBoardOpen(false)}
                  title="Back to chat"
                  className="p-1.5 rounded-md hover:bg-black/5"
                >
                  <Minimize2Icon
                    size={16}
                    style={{ color: "rgba(0,0,0,0.7)" }}
                  />
                </button>
                <span
                  className="text-sm font-semibold"
                  style={{ color: "#0f2e2e" }}
                >
                  Goals
                </span>
                <div className="flex-1" />
                <button
                  onClick={refreshBoard}
                  title="Refresh"
                  className="p-1.5 rounded-md hover:bg-black/5"
                >
                  <RefreshCwIcon
                    size={15}
                    style={{ color: "rgba(0,0,0,0.6)" }}
                  />
                </button>
                <button
                  onClick={() => setGoalBoardOpen(false)}
                  title="Close"
                  className="p-1.5 rounded-md hover:bg-black/5"
                >
                  <XIcon size={16} style={{ color: "rgba(0,0,0,0.7)" }} />
                </button>
              </div>

              <div className="px-4 pt-3 grid grid-cols-4 gap-2">
                {stats.map(([label, val]) => (
                  <div
                    key={label}
                    className="rounded-lg px-3 py-2"
                    style={{ background: PANEL, border: `1px solid ${GOLD}22` }}
                  >
                    <div
                      className="text-[20px] font-semibold leading-tight"
                      style={{ color: GOLD }}
                    >
                      {val}
                    </div>
                    <div
                      className="text-[10px] uppercase tracking-wide"
                      style={{ color: "rgba(0,0,0,0.45)" }}
                    >
                      {label}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex-1 overflow-auto px-4 py-3">
                {allGoals.length === 0 ? (
                  <p
                    className="text-[13px] mt-6 text-center"
                    style={{ color: "rgba(0,0,0,0.45)" }}
                  >
                    No goals yet. Add them in the Console.
                  </p>
                ) : (
                  <div className="flex gap-3 items-start">
                    {HORIZONS.map((h) => {
                      const items = allGoals.filter((g) => g.horizon === h);
                      return column(
                        h,
                        HORIZON_LABEL[h],
                        items.length,
                        items.length === 0 ? (
                          <p
                            className="text-[12px] px-1 py-1.5"
                            style={{ color: "rgba(0,0,0,0.3)" }}
                          >
                            None.
                          </p>
                        ) : (
                          items.map(goalCard)
                        ),
                      );
                    })}
                  </div>
                )}
              </div>

              {expandGoal && (
                <div
                  className="absolute inset-0 z-[80] flex items-center justify-center p-4"
                  style={{ background: "rgba(0,0,0,0.35)" }}
                  onClick={() => setExpandGoal(null)}
                >
                  <div
                    className="w-full max-w-md rounded-xl p-4"
                    style={{ background: NAVY, border: `1px solid ${GOLD}44` }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div
                      className="text-sm font-semibold"
                      style={{ color: "#0f2e2e" }}
                    >
                      {expandGoal.title}
                    </div>
                    <div
                      className="text-[11px] mb-3"
                      style={{ color: "rgba(0,0,0,0.5)" }}
                    >
                      {HORIZON_LABEL[expandGoal.horizon]}
                      {expandGoal.target
                        ? ` · Target ${expandGoal.target}`
                        : ""}
                    </div>
                    <div className="flex items-center gap-2 mb-3">
                      <button
                        onClick={() =>
                          setGoalProgress(
                            expandGoal.id,
                            expandGoal.progress - 10,
                          )
                        }
                        disabled={expandGoal.progress <= 0}
                        className="shrink-0 w-6 h-6 inline-flex items-center justify-center rounded-md disabled:opacity-30"
                        style={{ border: `1px solid ${GOLD}59`, color: GOLD }}
                      >
                        −
                      </button>
                      <div
                        className="flex-1 h-2 rounded-full overflow-hidden"
                        style={{ background: "rgba(0,0,0,0.1)" }}
                      >
                        <div
                          style={{
                            width: `${Math.max(0, Math.min(100, expandGoal.progress))}%`,
                            height: "100%",
                            background: GOLD,
                            transition: "width .2s",
                          }}
                        />
                      </div>
                      <button
                        onClick={() =>
                          setGoalProgress(
                            expandGoal.id,
                            expandGoal.progress + 10,
                          )
                        }
                        disabled={expandGoal.progress >= 100}
                        className="shrink-0 w-6 h-6 inline-flex items-center justify-center rounded-md disabled:opacity-30"
                        style={{ border: `1px solid ${GOLD}59`, color: GOLD }}
                      >
                        +
                      </button>
                      <span
                        className="text-[13px] tabular-nums w-10 text-right"
                        style={{ color: "#0f2e2e" }}
                      >
                        {expandGoal.progress}%
                      </span>
                    </div>
                    {expandGoal.notes?.trim() && (
                      <div
                        className="rw-md text-[12px] mb-3 max-h-56 overflow-y-auto"
                        style={{ color: "#1f2a44" }}
                      >
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {expandGoal.notes}
                        </ReactMarkdown>
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button
                        onClick={() => setExpandGoal(null)}
                        className="flex-1 rounded-md py-1.5 text-[12px] font-medium"
                        style={{
                          background: "transparent",
                          color: GOLD,
                          border: `1px solid ${GOLD}59`,
                        }}
                      >
                        Close
                      </button>
                      <button
                        onClick={() => focusGoal(expandGoal)}
                        className="flex-1 rounded-md py-1.5 text-[12px] font-medium"
                        style={{ background: GOLD, color: NAVY }}
                      >
                        Work on this with Rockwell
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()
      : null;

  return (
    <div
      className="fixed z-[60] flex flex-col rounded-2xl shadow-2xl overflow-hidden"
      style={{
        ...posStyle,
        background: NAVY,
        border: `1px solid ${GOLD}33`,
        color: "#1f2a44",
      }}
    >
      {/* Keep long content (code, URLs, tables) inside the bubble on any screen */}
      <style>{`.rw-md{overflow-wrap:anywhere;word-break:break-word}.rw-md table{display:block;max-width:100%;overflow-x:auto}.rw-md img{max-width:100%;height:auto}
        .rw-md .rw-inline{background:rgba(0,0,0,0.06);padding:0 4px;border-radius:4px;font-size:0.92em;white-space:pre-wrap;word-break:break-word}
        .rw-md .rw-code{background:#f4f7f6;border:1px solid ${GOLD}33;border-left:3px solid #008080;border-radius:8px;padding:8px 10px;margin:6px 0;max-width:100%;overflow-x:auto;font-size:12px;line-height:1.45}
        .rw-md .rw-code code{white-space:pre;background:none;padding:0;border:0;font-size:inherit}
        .rw-md .rw-diff{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre}
        .rw-md .rw-diff div{padding:0 4px;border-radius:2px}
        .rw-md .rw-diff .l-add{background:rgba(34,197,94,0.16);color:#166534}
        .rw-md .rw-diff .l-del{background:rgba(239,68,68,0.16);color:#991b1b}
        .rw-md .rw-diff .l-hunk{color:#0f766e;font-weight:600}`}</style>

      {/* Header */}
      <div
        className="flex items-center gap-2.5 px-4 py-3"
        style={{ background: PANEL, borderBottom: `1px solid ${GOLD}22` }}
      >
        <div className="min-w-0 flex-1 flex items-center gap-2.5">
          <img
            src="/rockwell_logo_transparent.svg"
            alt="Rockwell"
            draggable={false}
            style={{ height: 26, width: "auto", flexShrink: 0 }}
          />
          <span
            className="text-[11px] inline-flex items-center gap-1.5 min-w-0 truncate"
            style={{ color: "rgba(0,0,0,0.55)" }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: 99,
                background: status?.connected ? "#4ade80" : "#f59e0b",
                flexShrink: 0,
                display: "inline-block",
              }}
            />
            <span className="truncate">{statusLine}</span>
          </span>
        </div>
        {owner && (
          <button
            onClick={() =>
              useSidebar ? setSidebarOpen((v) => !v) : setShowChats((v) => !v)
            }
            title="Chat history"
            className="p-1.5 rounded-md hover:bg-black/5"
            style={{
              color: (useSidebar ? sidebarOpen : showChats)
                ? GOLD
                : "rgba(0,0,0,0.7)",
            }}
          >
            <MessagesSquareIcon size={16} />
          </button>
        )}
        <button
          onClick={newChat}
          title="New chat"
          className="p-1.5 rounded-md hover:bg-black/5"
          style={{ color: "rgba(0,0,0,0.7)" }}
        >
          <SquarePenIcon size={16} />
        </button>

        {!isNarrow && (
          <button
            onClick={() => setFullscreen((f) => !f)}
            title={fullscreen ? "Exit full screen" : "Full screen"}
            className="p-1.5 rounded-md hover:bg-black/5"
            style={{ color: fullscreen ? GOLD : "rgba(0,0,0,0.7)" }}
          >
            {fullscreen ? (
              <MinimizeIcon size={16} />
            ) : (
              <MaximizeIcon size={16} />
            )}
          </button>
        )}

        <button
          onClick={() => setOpen(false)}
          title="Minimize"
          className="p-1.5 rounded-md hover:bg-black/5"
          style={{ color: "rgba(0,0,0,0.7)" }}
        >
          <XIcon size={16} />
        </button>
      </div>

      {/* Model-source toggle + model dropdown */}
      <div
        className="flex flex-wrap items-center gap-1.5 px-3 py-2"
        style={{ background: PANEL, borderBottom: `1px solid ${GOLD}14` }}
      >
        <span
          className="text-[10px] mr-0.5"
          style={{ color: "rgba(0,0,0,0.4)" }}
        >
          Model
        </span>
        {(["local", "claude"] as ModelSource[]).map((s) => (
          <button
            key={s}
            onClick={() => switchSource(s)}
            disabled={streaming}
            className="px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors disabled:opacity-50"
            style={
              source === s
                ? { background: GOLD, color: NAVY }
                : {
                    background: "transparent",
                    color: "rgba(0,0,0,0.65)",
                    border: `1px solid ${GOLD}33`,
                  }
            }
          >
            {s === "local" ? "Local model" : "Claude"}
          </button>
        ))}
        {owner && (
          <button
            onClick={() => setGround((v) => !v)}
            disabled={streaming}
            title={
              ground
                ? "Vault grounding on — Rockwell searches your notes each turn"
                : "Vault grounding off"
            }
            className="px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors disabled:opacity-50"
            style={
              ground
                ? { background: GOLD, color: NAVY }
                : {
                    background: "transparent",
                    color: "rgba(0,0,0,0.65)",
                    border: `1px solid ${GOLD}33`,
                  }
            }
          >
            Vault
          </button>
        )}
        {status?.connected && status.models.length > 0 && (
          <select
            value={model ?? ""}
            onChange={(e) => chooseModel(e.target.value)}
            disabled={streaming}
            title="Choose model"
            className="ml-auto rounded-md px-2 py-1 text-[11px] disabled:opacity-50 focus:outline-none"
            style={{
              background: NAVY,
              color: "#1f2a44",
              border: `1px solid ${GOLD}33`,
              maxWidth: 150,
            }}
          >
            {status.models.map((id) => (
              <option key={id} value={id} style={{ background: NAVY }}>
                {prettyModel(source, id)}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Body: optional chat sidebar (fullscreen) + main column */}
      <div className="flex-1 flex min-h-0">
        {showSidebar && (
          <aside
            className="w-60 shrink-0 flex flex-col overflow-hidden"
            style={{ borderRight: `1px solid ${GOLD}22`, background: PANEL }}
          >
            {sidebarBody}
          </aside>
        )}
        <div className="flex-1 flex flex-col min-h-0 min-w-0">
          {/* Collapsed-mode switcher: reach Chats / Tasks / Goals without the rail */}
          {owner && !useSidebar && (
            <div
              className="flex items-center gap-1 px-2 py-1.5"
              style={{ background: NAVY, borderBottom: `1px solid ${GOLD}14` }}
            >
              {(
                [
                  { key: "chat", label: "Chat" },
                  { key: "chats", label: "Chats" },
                ] as const
              ).map((seg) => {
                const active =
                  seg.key === "chat"
                    ? !showChats
                    : showChats && sidebarTab === seg.key;
                return (
                  <button
                    key={seg.key}
                    onClick={() => {
                      if (seg.key === "chat") {
                        setShowChats(false);
                      } else {
                        setSidebarTab(seg.key);
                        setShowChats(true);
                      }
                    }}
                    className="flex-1 rounded-md py-1 text-[11px] font-medium"
                    style={
                      active
                        ? { background: GOLD, color: NAVY }
                        : {
                            background: "transparent",
                            color: "rgba(0,0,0,0.6)",
                            border: `1px solid ${GOLD}33`,
                          }
                    }
                  >
                    {seg.label}
                  </button>
                );
              })}
            </div>
          )}
          {activeTask && (
            <div
              className="flex items-center gap-2 px-3 py-2 text-[12px]"
              style={{
                background: `${GOLD}14`,
                borderBottom: `1px solid ${GOLD}22`,
              }}
            >
              <span style={{ color: "rgba(0,0,0,0.6)" }}>Working on:</span>
              <span
                className="flex-1 min-w-0 truncate font-medium"
                style={{ color: "#0f2e2e" }}
                title={activeTask.title}
              >
                {activeTask.title}
              </span>
              <button
                onClick={completeTask}
                className="px-2 py-0.5 rounded-md text-[11px] font-medium inline-flex items-center gap-1"
                style={{ background: "#4ade80", color: NAVY }}
              >
                <CheckIcon size={12} /> Complete
              </button>
              <button
                onClick={() => {
                  if (activeId)
                    setTaskByChat((prev) => ({ ...prev, [activeId]: null }));
                }}
                title="Unfocus task"
                className="p-1 rounded hover:bg-black/5"
                style={{ color: "rgba(0,0,0,0.6)" }}
              >
                <XIcon size={13} />
              </button>
            </div>
          )}
          {activeGoal && (
            <div
              className="px-3 py-2"
              style={{
                background: `${GOLD}14`,
                borderBottom: `1px solid ${GOLD}22`,
              }}
            >
              <div className="flex items-center gap-2 text-[12px]">
                <span style={{ color: "rgba(0,0,0,0.6)" }}>Goal:</span>
                <span
                  className="flex-1 min-w-0 truncate font-medium"
                  style={{ color: "#0f2e2e" }}
                  title={activeGoal.title}
                >
                  {activeGoal.title}
                </span>
                <span
                  className="text-[11px]"
                  style={{ color: "rgba(0,0,0,0.55)" }}
                >
                  {activeGoalFull?.progress ?? 0}%
                </span>
                <button
                  onClick={() => {
                    if (activeId)
                      setGoalByChat((prev) => ({ ...prev, [activeId]: null }));
                  }}
                  title="Unfocus goal"
                  className="p-1 rounded hover:bg-black/5"
                  style={{ color: "rgba(0,0,0,0.6)" }}
                >
                  <XIcon size={13} />
                </button>
              </div>
              <div
                className="mt-1 h-1.5 rounded-full overflow-hidden"
                style={{ background: "rgba(0,0,0,0.08)" }}
              >
                <div
                  style={{
                    width: `${Math.max(0, Math.min(100, activeGoalFull?.progress ?? 0))}%`,
                    height: "100%",
                    background: GOLD,
                    transition: "width .3s",
                  }}
                />
              </div>
            </div>
          )}
          {owner && !useSidebar && showChats ? (
            <div
              className="flex-1 overflow-y-auto px-2.5 py-3"
              style={{ color: "rgba(0,0,0,0.85)" }}
            >
              {sidebarContent}
            </div>
          ) : status !== null && !status.connected ? (
            /* Not connected → setup panel */
            <div
              className="flex-1 overflow-y-auto px-5 py-6"
              style={{ color: "rgba(0,0,0,0.8)" }}
            >
              <div className="flex flex-col items-center text-center mb-5">
                <RockwellOrb size={44} />
                <h3
                  className="mt-3 text-base font-semibold"
                  style={{ color: "#0f2e2e" }}
                >
                  {source === "claude"
                    ? "Connect your Claude subscription"
                    : "Bring your own model"}
                </h3>
                <p
                  className="mt-1 text-[13px]"
                  style={{ color: "rgba(0,0,0,0.6)" }}
                >
                  {source === "claude" ? (
                    "Run the Rockwell bridge on your machine — it uses your Claude plan (no API key, no per-token cost)."
                  ) : (
                    <>
                      Rockwell runs on a model on <em>your</em> machine —
                      nothing goes to a paid API. Set one up to start.
                    </>
                  )}
                </p>
              </div>
              {source === "claude" ? (
                <ol
                  className="text-[13px] space-y-2.5 mb-5"
                  style={{ color: "rgba(0,0,0,0.8)" }}
                >
                  <li>
                    <span style={{ color: GOLD }}>1.</span> Install Claude Code
                    &amp; sign in:{" "}
                    <code
                      className="px-1 rounded"
                      style={{ background: "rgba(0,0,0,0.06)" }}
                    >
                      npm i -g @anthropic-ai/claude-code
                    </code>{" "}
                    then{" "}
                    <code
                      className="px-1 rounded"
                      style={{ background: "rgba(0,0,0,0.06)" }}
                    >
                      claude login
                    </code>
                  </li>
                  <li>
                    <span style={{ color: GOLD }}>2.</span> Start the bridge:{" "}
                    <code
                      className="px-1 rounded"
                      style={{ background: "rgba(0,0,0,0.06)" }}
                    >
                      cd rockwell-bridge
                    </code>{" "}
                    then{" "}
                    <code
                      className="px-1 rounded"
                      style={{ background: "rgba(0,0,0,0.06)" }}
                    >
                      node server.mjs
                    </code>
                  </li>
                  <li>
                    <span style={{ color: GOLD }}>3.</span> It listens on{" "}
                    <code
                      className="px-1 rounded"
                      style={{ background: "rgba(0,0,0,0.06)" }}
                    >
                      localhost:4025
                    </code>
                    .
                  </li>
                  <li>
                    <span style={{ color: GOLD }}>4.</span> Recheck below.
                  </li>
                </ol>
              ) : (
                <ol
                  className="text-[13px] space-y-2.5 mb-5"
                  style={{ color: "rgba(0,0,0,0.8)" }}
                >
                  <li>
                    <span style={{ color: GOLD }}>1.</span> Install a local
                    model runner —{" "}
                    <a
                      href="https://ollama.com"
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: GOLD }}
                    >
                      Ollama
                    </a>{" "}
                    is easiest.
                  </li>
                  <li>
                    <span style={{ color: GOLD }}>2.</span> Pull a model, e.g.{" "}
                    <code
                      className="px-1 rounded"
                      style={{ background: "rgba(0,0,0,0.06)" }}
                    >
                      ollama pull llama3.1
                    </code>
                  </li>
                  <li>
                    <span style={{ color: GOLD }}>3.</span> Allow this site to
                    connect: set{" "}
                    <code
                      className="px-1 rounded"
                      style={{ background: "rgba(0,0,0,0.06)" }}
                    >
                      OLLAMA_ORIGINS
                    </code>{" "}
                    to include{" "}
                    <code
                      className="px-1 rounded"
                      style={{ background: "rgba(0,0,0,0.06)" }}
                    >
                      {window.location.origin}
                    </code>
                  </li>
                  <li>
                    <span style={{ color: GOLD }}>4.</span> Recheck below.
                  </li>
                </ol>
              )}
              <label
                className="block text-[11px] mb-1"
                style={{ color: "rgba(0,0,0,0.5)" }}
              >
                {source === "claude" ? "Bridge URL" : "Local model URL"}
              </label>
              <div className="flex gap-2 mb-3">
                <input
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  className="flex-1 rounded-md px-2.5 py-1.5 text-sm"
                  style={{
                    background: NAVY,
                    border: `1px solid ${GOLD}33`,
                    color: "#1f2a44",
                  }}
                />
                <button
                  onClick={() => {
                    setModelUrl(urlDraft);
                    check();
                  }}
                  className="px-3 py-1.5 rounded-md text-sm font-medium"
                  style={{ background: GOLD, color: NAVY }}
                >
                  Save
                </button>
              </div>
              <button
                onClick={check}
                className="w-full inline-flex items-center justify-center gap-2 rounded-md py-2 text-sm font-medium"
                style={{ border: `1px solid ${GOLD}55`, color: GOLD }}
              >
                <RefreshCwIcon size={15} /> Recheck connection
              </button>
              {source !== "claude" && (
                <a
                  href="https://ollama.com/download"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 w-full inline-flex items-center justify-center gap-2 rounded-md py-2 text-sm"
                  style={{ color: "rgba(0,0,0,0.6)" }}
                >
                  <DownloadIcon size={15} /> Download Ollama
                </a>
              )}
            </div>
          ) : (
            <>
              {/* Messages */}
              <div
                ref={scrollRef}
                className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-4 py-4 space-y-4"
              >
                {status === null && (
                  <div
                    className="h-full flex items-center justify-center text-sm"
                    style={{ color: "rgba(0,0,0,0.5)" }}
                  >
                    Looking for your model…
                  </div>
                )}
                {status?.connected && messages.length === 0 && (
                  <div
                    className="h-full flex flex-col items-center justify-center text-center px-4"
                    style={{ color: "rgba(0,0,0,0.55)" }}
                  >
                    <img
                      src="/rockwell_logo_transparent.svg"
                      alt="Rockwell"
                      style={{ width: "min(220px, 75%)", height: "auto" }}
                      draggable={false}
                    />
                    <p
                      className="mt-3 text-sm"
                      style={{ color: "rgba(0,0,0,0.85)" }}
                    >
                      Running on {source === "claude" ? "Claude" : "your model"}{" "}
                      — {model ? prettyModel(source, model) : "—"}.
                    </p>
                    <p className="mt-1 text-[12px]">Ask me anything.</p>
                  </div>
                )}
                {messages.map((m, i) => {
                  const isLast = i === messages.length - 1;
                  if (m.role === "user") {
                    return (
                      <div key={i} className="flex justify-end">
                        <div
                          className="max-w-[85%] min-w-0 break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed"
                          style={{
                            background: GOLD,
                            color: NAVY,
                            overflowWrap: "anywhere",
                          }}
                        >
                          <span
                            style={{
                              whiteSpace: "pre-wrap",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {m.content}
                          </span>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={i}
                      className="flex justify-start items-start gap-2"
                    >
                      <span className="shrink-0 mt-0.5">
                        <RockwellOrb
                          size={24}
                          state={isLast && streaming ? "thinking" : "idle"}
                        />
                      </span>
                      <div
                        className="min-w-0 break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed"
                        style={{
                          maxWidth: "calc(85% - 2rem)",
                          background: PANEL,
                          color: "#1f2a44",
                          border: `1px solid ${GOLD}1a`,
                          overflowWrap: "anywhere",
                        }}
                      >
                        <div className="rw-md">
                          {m.content ? (
                            <ReactMarkdown
                              remarkPlugins={[remarkGfm]}
                              components={mdComponents}
                            >
                              {stripInsertedCells(m.content)}
                            </ReactMarkdown>
                          ) : (
                            <span
                              className="italic"
                              style={{ color: "rgba(0,0,0,0.45)" }}
                            >
                              Thinking…
                            </span>
                          )}
                          {m.sources && m.sources.length > 0 && (
                            <div
                              className="mt-2 pt-1.5 text-[10px]"
                              style={{
                                borderTop: `1px solid ${GOLD}22`,
                                color: "rgba(0,0,0,0.45)",
                              }}
                            >
                              Vault:{" "}
                              {m.sources
                                .map((p) => p.split("/").pop())
                                .join(", ")}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {grounding && (
                  <div className="flex justify-start">
                    <div
                      className="text-[11px] inline-flex items-center gap-1.5 px-2 py-1 rounded-md"
                      style={{ color: GOLD, background: `${GOLD}12` }}
                    >
                      <RefreshCwIcon size={12} className="animate-spin" />{" "}
                      {grounding}
                    </div>
                  </div>
                )}
              </div>

              {/* Retry the last failed turn */}
              {activeId && retryText[activeId] && !streaming && (
                <div className="px-3 pt-2">
                  <button
                    onClick={() => {
                      const t = retryText[activeId];
                      if (t) {
                        setRetryText((r) => {
                          const n = { ...r };
                          delete n[activeId];
                          return n;
                        });
                        send(t, activeId);
                      }
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[12px] font-medium"
                    style={{
                      background: "transparent",
                      color: GOLD,
                      border: `1px solid ${GOLD}59`,
                    }}
                  >
                    <RefreshCwIcon size={13} /> Retry last message
                  </button>
                </div>
              )}

              {/* Input */}
              <div
                className="px-3 py-3"
                style={{ background: PANEL, borderTop: `1px solid ${GOLD}22` }}
              >
                {/* PDF attachments (rendered page images, sent to Claude to read) */}
                {(attachments.length > 0 || attaching || attachErr) && (
                  <div className="mb-2 space-y-1">
                    {attachments.map((a, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-2 rounded-md px-2 py-1 text-[11px]"
                        style={{
                          background: `${GOLD}12`,
                          color: "#0f2e2e",
                          border: `1px solid ${GOLD}2e`,
                        }}
                      >
                        <span className="truncate flex-1">
                          📎 {a.name} · {a.images.length} page
                          {a.images.length === 1 ? "" : "s"}
                        </span>
                        <button
                          onClick={() =>
                            setAttachments((prev) =>
                              prev.filter((_, j) => j !== i),
                            )
                          }
                          title="Remove"
                          style={{ color: "rgba(0,0,0,0.4)" }}
                        >
                          <XIcon size={12} />
                        </button>
                      </div>
                    ))}
                    {attaching && (
                      <div className="text-[11px]" style={{ color: GOLD }}>
                        Rendering PDF…
                      </div>
                    )}
                    {attachErr && (
                      <div className="text-[11px]" style={{ color: "#b91c1c" }}>
                        {attachErr}
                      </div>
                    )}
                  </div>
                )}
                <div
                  className="flex items-end gap-2 rounded-xl px-3 py-2"
                  style={{
                    background: NAVY,
                    border: `1px solid ${GOLD}33`,
                    opacity: status?.connected ? 1 : 0.5,
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (e.dataTransfer?.files?.length)
                      ingestFiles(e.dataTransfer.files);
                  }}
                >
                  {canAttach && (
                    <>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="application/pdf,.pdf"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.length)
                            ingestFiles(e.target.files);
                          e.target.value = "";
                        }}
                      />
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        disabled={!status?.connected}
                        title="Attach a PDF"
                        className="p-1.5 rounded-lg disabled:opacity-40"
                        style={{ color: GOLD }}
                      >
                        <PaperclipIcon size={18} />
                      </button>
                    </>
                  )}
                  <textarea
                    ref={taRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        send();
                      }
                    }}
                    onPaste={(e) => {
                      const fs = e.clipboardData?.files;
                      if (
                        fs &&
                        fs.length &&
                        Array.from(fs).some(
                          (f) =>
                            f.type === "application/pdf" ||
                            /\.pdf$/i.test(f.name),
                        )
                      ) {
                        e.preventDefault();
                        ingestFiles(fs);
                      }
                    }}
                    rows={1}
                    disabled={!status?.connected}
                    placeholder={
                      status?.connected
                        ? "Ask Rockwell…"
                        : "Connect a model to chat"
                    }
                    className="flex-1 resize-none bg-transparent text-sm focus:outline-none"
                    style={{
                      color: "#1f2a44",
                      maxHeight: 200,
                      overflowY: "auto",
                    }}
                  />
                  {streaming ? (
                    <button
                      onClick={stop}
                      title="Stop"
                      className="p-1.5 rounded-lg"
                      style={{ color: GOLD }}
                    >
                      <StopCircleIcon size={20} />
                    </button>
                  ) : (
                    <button
                      onClick={() => send()}
                      disabled={
                        (!input.trim() && attachments.length === 0) ||
                        !status?.connected
                      }
                      title="Send"
                      className="p-1.5 rounded-lg disabled:opacity-40"
                      style={{ color: GOLD }}
                    >
                      <SendIcon size={18} />
                    </button>
                  )}
                </div>
                <div
                  className="text-[10px] text-center mt-1.5"
                  style={{ color: "rgba(0,0,0,0.35)" }}
                >
                  Your model, your machine · on {pageContext(location.pathname)}{" "}
                  · Cmd/Ctrl+K to toggle
                  {source === "claude" && (
                    <>
                      {" · "}
                      <a
                        href="https://claude.ai/settings/usage"
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: GOLD }}
                      >
                        Claude usage ↗
                      </a>
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      {taskBoardOverlay}
      {goalBoardOverlay}
    </div>
  );
}
