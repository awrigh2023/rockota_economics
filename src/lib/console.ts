/**
 * Rockwell Console — a personal, owner-only command center.
 *
 * The board (buckets + tasks) is stored in the vault as a single Markdown file
 * whose canonical data lives in a fenced ```json block. This keeps tasks inside
 * the vault (greppable, in the graph) while reusing the existing, auth-scoped
 * vault read/write API. The console is gated to the owner in the UI; vault
 * writes already require auth.
 */
import { vaultRead, vaultWrite } from './vault-api';
import type { User } from './api';

// Owner gate — only this account sees/uses the console.
const OWNER_EMAIL = 'andrewwright2023@outlook.com';
const OWNER_ID = 1;

export function isOwner(user: User | null | undefined): boolean {
  if (!user) return false;
  return user.id === OWNER_ID || user.email?.toLowerCase() === OWNER_EMAIL;
}

// Vault store. Must live under notes/users/andrew/ and end in .md (vault rule).
export const BOARD_PATH = 'notes/users/andrew/Rockota/_console/board.md';

export type Status = 'todo' | 'doing' | 'done';
export type Priority = 'none' | 'low' | 'med' | 'high';
export type Horizon = 'week' | 'quarter' | 'year';

export const STATUS_LABEL: Record<Status, string> = {
  todo: 'Not started',
  doing: 'In progress',
  done: 'Done',
};
export const PRIORITY_LABEL: Record<Priority, string> = {
  none: 'None',
  low: 'Low',
  med: 'Medium',
  high: 'High',
};
export const HORIZON_LABEL: Record<Horizon, string> = {
  week: 'This Week',
  quarter: 'This Quarter',
  year: 'This Year',
};
// Display order for the goals panel.
export const HORIZONS: Horizon[] = ['week', 'quarter', 'year'];

export interface Bucket {
  id: string;
  name: string;
}

export interface Task {
  id: string;
  title: string;
  bucketId: string;
  status: Status;
  priority: Priority;
  due: string | null; // YYYY-MM-DD
  notes: string;
  order: number; // sort order within its bucket
  createdAt: string;
  updatedAt: string;
}

export interface Goal {
  id: string;
  title: string;
  horizon: Horizon;
  progress: number; // 0-100, manually set
  target: string | null; // YYYY-MM-DD target date, optional
  notes: string; // long-form note (markdown); shown in the goal detail view
  createdAt: string;
  updatedAt: string;
}

// A single freeform item on today's schedule (not a task): a time + a thing.
export interface ScheduleItem {
  id: string;
  time: string; // freeform label, e.g. "1:00 PM" or "" for untimed
  text: string;
  done: boolean;
  order: number;
  createdAt: string;
  updatedAt: string;
}

// A book the user has finished — drives the "books read this year" counter.
export interface ReadingItem {
  id: string;
  title: string;
  finishedAt: string; // YYYY-MM-DD
}

// A dated calendar event (native to Rockota). Shows alongside tasks in the
// calendar's day agenda. `time` is "" for all-day, otherwise "HH:MM" (24h).
export interface CalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time: string; // "" = all-day, else "HH:MM" (start)
  endTime: string; // "" = no explicit end (default duration), else "HH:MM"
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Board {
  version: number;
  buckets: Bucket[];
  tasks: Task[];
  goals: Goal[];
  schedule: ScheduleItem[];
  reading: ReadingItem[];
  calendar: CalendarEvent[];
}

export function newReadingItem(title: string, finishedAt?: string): ReadingItem {
  return {
    id: newId('r'),
    title: title.trim(),
    finishedAt: finishedAt || new Date().toISOString().slice(0, 10),
  };
}

/** Sort key (minutes since midnight) for a freeform time label; untimed sinks. */
export function scheduleMinutes(time: string): number {
  const m = (time || '').trim().match(/^(\d{1,2}):?(\d{2})?\s*(am|pm)?/i);
  if (!m) return Number.POSITIVE_INFINITY;
  let h = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  const ap = m[3] ? m[3].toLowerCase() : '';
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (Number.isNaN(h)) return Number.POSITIVE_INFINITY;
  return h * 60 + min;
}

export function newScheduleItem(time: string, text: string): ScheduleItem {
  const now = new Date().toISOString();
  return {
    id: newId('s'), time: time.trim(), text: text.trim(),
    done: false, order: 0, createdAt: now, updatedAt: now,
  };
}

export function newCalendarEvent(date: string, title: string, time = '', endTime = ''): CalendarEvent {
  const now = new Date().toISOString();
  return {
    id: newId('c'), title: title.trim(), date, time: time.trim(), endTime: endTime.trim(),
    notes: '', createdAt: now, updatedAt: now,
  };
}

/** Sort key (minutes since midnight) for an "HH:MM" time; all-day ("") sinks to top. */
export function eventMinutes(time: string): number {
  const m = (time || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return -1; // all-day / untimed first
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

/** Pretty 12h label for an "HH:MM" time; "" -> "All day". */
export function eventTimeLabel(time: string): string {
  const m = (time || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return 'All day';
  let h = parseInt(m[1], 10);
  const min = m[2];
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${min} ${ap}`;
}

export const SEED_BUCKETS = ['Rockota', 'Libertas', 'Metro Denver EDC', 'Personal'];

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function defaultBoard(): Board {
  return {
    version: 2,
    buckets: SEED_BUCKETS.map((name) => ({ id: newId('b'), name })),
    tasks: [],
    goals: [],
    schedule: [],
    reading: [],
    calendar: [],
  };
}

export function newGoal(horizon: Horizon, title: string): Goal {
  const now = new Date().toISOString();
  return {
    id: newId('g'),
    title,
    horizon,
    progress: 0,
    target: null,
    notes: '',
    createdAt: now,
    updatedAt: now,
  };
}

// ── Parse / serialize ───────────────────────────────────────────────────────

const STATUSES: Status[] = ['todo', 'doing', 'done'];
const PRIORITIES: Priority[] = ['none', 'low', 'med', 'high'];
const HORIZON_VALUES: Horizon[] = ['week', 'quarter', 'year'];

function coerceGoal(raw: unknown): Goal | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === 'string' ? r.title : '';
  if (!title.trim()) return null;
  const now = new Date().toISOString();
  const horizon = HORIZON_VALUES.includes(r.horizon as Horizon) ? (r.horizon as Horizon) : 'week';
  let progress = typeof r.progress === 'number' ? r.progress : 0;
  if (!Number.isFinite(progress)) progress = 0;
  progress = Math.max(0, Math.min(100, Math.round(progress)));
  return {
    id: typeof r.id === 'string' ? r.id : newId('g'),
    title,
    horizon,
    progress,
    target: typeof r.target === 'string' && r.target ? r.target : null,
    notes: typeof r.notes === 'string' ? r.notes : '',
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : now,
  };
}

function coerceReadingItem(raw: unknown): ReadingItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === 'string' ? r.title : '';
  if (!title.trim()) return null;
  return {
    id: typeof r.id === 'string' ? r.id : newId('r'),
    title,
    finishedAt: typeof r.finishedAt === 'string' && r.finishedAt ? r.finishedAt : new Date().toISOString().slice(0, 10),
  };
}

function coerceScheduleItem(raw: unknown): ScheduleItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const text = typeof r.text === 'string' ? r.text : '';
  if (!text.trim()) return null;
  const now = new Date().toISOString();
  return {
    id: typeof r.id === 'string' ? r.id : newId('s'),
    time: typeof r.time === 'string' ? r.time : '',
    text,
    done: r.done === true,
    order: typeof r.order === 'number' ? r.order : 0,
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : now,
  };
}

function coerceCalendarEvent(raw: unknown): CalendarEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === 'string' ? r.title : '';
  const date = typeof r.date === 'string' ? r.date : '';
  if (!title.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const now = new Date().toISOString();
  const time = typeof r.time === 'string' && /^\d{1,2}:\d{2}$/.test(r.time.trim()) ? r.time.trim() : '';
  const endTime = typeof r.endTime === 'string' && /^\d{1,2}:\d{2}$/.test(r.endTime.trim()) ? r.endTime.trim() : '';
  return {
    id: typeof r.id === 'string' ? r.id : newId('c'),
    title,
    date,
    time,
    endTime,
    notes: typeof r.notes === 'string' ? r.notes : '',
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : now,
  };
}

function coerceTask(raw: unknown, fallbackBucket: string): Task | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === 'string' ? r.title : '';
  if (!title.trim()) return null;
  const now = new Date().toISOString();
  const status = STATUSES.includes(r.status as Status) ? (r.status as Status) : 'todo';
  const priority = PRIORITIES.includes(r.priority as Priority) ? (r.priority as Priority) : 'none';
  return {
    id: typeof r.id === 'string' ? r.id : newId('t'),
    title,
    bucketId: typeof r.bucketId === 'string' ? r.bucketId : fallbackBucket,
    status,
    priority,
    due: typeof r.due === 'string' && r.due ? r.due : null,
    notes: typeof r.notes === 'string' ? r.notes : '',
    order: typeof r.order === 'number' ? r.order : 0,
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : now,
  };
}

/** Extract and normalize a Board from the board.md content. Returns null if absent/invalid. */
export function parseBoard(md: string): Board | null {
  const m = md.match(/```json\s*([\s\S]*?)```/);
  if (!m) return null;
  let data: unknown;
  try {
    data = JSON.parse(m[1].trim());
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const rawBuckets = Array.isArray(d.buckets) ? d.buckets : [];
  const buckets: Bucket[] = rawBuckets
    .map((b) => {
      const bb = b as Record<string, unknown>;
      const name = typeof bb.name === 'string' ? bb.name : '';
      const id = typeof bb.id === 'string' ? bb.id : newId('b');
      return name.trim() ? { id, name } : null;
    })
    .filter((b): b is Bucket => b !== null);
  if (buckets.length === 0) return null;
  const fallback = buckets[0].id;
  const rawTasks = Array.isArray(d.tasks) ? d.tasks : [];
  const bucketIds = new Set(buckets.map((b) => b.id));
  const tasks: Task[] = rawTasks
    .map((t) => coerceTask(t, fallback))
    .filter((t): t is Task => t !== null)
    .map((t) => (bucketIds.has(t.bucketId) ? t : { ...t, bucketId: fallback }));
  const rawGoals = Array.isArray(d.goals) ? d.goals : [];
  const goals: Goal[] = rawGoals
    .map((g) => coerceGoal(g))
    .filter((g): g is Goal => g !== null);
  const rawSchedule = Array.isArray(d.schedule) ? d.schedule : [];
  const schedule: ScheduleItem[] = rawSchedule
    .map((s) => coerceScheduleItem(s))
    .filter((s): s is ScheduleItem => s !== null);
  const rawReading = Array.isArray(d.reading) ? d.reading : [];
  const reading: ReadingItem[] = rawReading
    .map((r) => coerceReadingItem(r))
    .filter((r): r is ReadingItem => r !== null);
  const rawCalendar = Array.isArray(d.calendar) ? d.calendar : [];
  const calendar: CalendarEvent[] = rawCalendar
    .map((c) => coerceCalendarEvent(c))
    .filter((c): c is CalendarEvent => c !== null);
  return { version: 2, buckets, tasks, goals, schedule, reading, calendar };
}

/** Render a Board back to board.md markdown (json block is canonical). */
export function serializeBoard(board: Board): string {
  const today = new Date().toISOString().slice(0, 10);
  const json = JSON.stringify(board, null, 2);
  const counts = board.buckets
    .map((b) => {
      const open = board.tasks.filter((t) => t.bucketId === b.id && t.status !== 'done').length;
      return `- **${b.name}** — ${open} open`;
    })
    .join('\n');
  const goals = board.goals ?? [];
  const goalLines = HORIZONS
    .map((h) => {
      const inH = goals.filter((g) => g.horizon === h);
      if (inH.length === 0) return null;
      const avg = Math.round(inH.reduce((s, g) => s + g.progress, 0) / inH.length);
      return `- **${HORIZON_LABEL[h]}** — ${inH.length} goal${inH.length === 1 ? '' : 's'}, ${avg}% avg`;
    })
    .filter((l): l is string => l !== null)
    .join('\n');
  return `---
type: console-board
title: Rockwell Console
updated: ${today}
---

# Rockwell Console

> Personal command center. The canonical data is the JSON block below, read and
> written by the Rockwell Console in the Rockota app. Hand-editing is fine as
> long as the JSON stays valid.

## Buckets

${counts || '- (no buckets yet)'}

## Goals

${goalLines || '- (no goals yet)'}

\`\`\`json
${json}
\`\`\`
`;
}

// ── Load / save ─────────────────────────────────────────────────────────────

/** Load the board from the vault, or null if it doesn't exist yet. */
export async function loadBoard(token: string): Promise<Board | null> {
  try {
    const res = await vaultRead(BOARD_PATH, token);
    if (res.error || !res.content) return null;
    return parseBoard(res.content);
  } catch {
    // 404 (not created yet) or transient — treat as "no board".
    return null;
  }
}

/** Persist the board to the vault (creates the file if missing). */
export async function saveBoard(board: Board, token: string): Promise<void> {
  await vaultWrite(BOARD_PATH, serializeBoard(board), token, true);
}
