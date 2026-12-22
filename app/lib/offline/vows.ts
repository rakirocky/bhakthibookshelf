"use client";

/**
 * Parayana vows (sankalpa): "read this book in N days". Kept on this
 * device with Capacitor Preferences (SharedPreferences in the app,
 * localStorage on the web) — the same place as reading progress
 * (readingProgress.ts). The reader reports every page turn here, so a
 * day's portion ticks off by itself when its last page is reached.
 *
 *   Preferences key "bbs_vows" → Vow[]
 */

const KEY = "bbs_vows";

export interface Vow {
  id: string;
  downloadId: number;
  title: string;
  /** India date the vow starts, YYYY-MM-DD */
  start: string;
  days: number;
  /** pages in the book; 0 until it has been opened once in the reader */
  total: number;
  /** furthest page reached since the vow began */
  maxPage: number;
  /** India dates on which that day's portion was finished */
  doneOn: string[];
  createdAt: number;
  /** set when the whole book has been read */
  completedAt?: number;
}

/** popular lengths, with their traditional names */
export const VOW_LENGTHS: { days: number; en: string; kn: string }[] = [
  { days: 1, en: "1 day", kn: "1 ದಿನ" },
  { days: 3, en: "3 days", kn: "3 ದಿನ" },
  { days: 5, en: "5 days", kn: "5 ದಿನ" },
  { days: 7, en: "7 days — Saptaha", kn: "7 ದಿನ — ಸಪ್ತಾಹ" },
  { days: 9, en: "9 days — Navaratri", kn: "9 ದಿನ — ನವರಾತ್ರಿ" },
  { days: 11, en: "11 days", kn: "11 ದಿನ" },
  { days: 21, en: "21 days", kn: "21 ದಿನ" },
  { days: 30, en: "30 days — a month", kn: "30 ದಿನ — ಒಂದು ತಿಂಗಳು" },
  { days: 41, en: "41 days — Mandala", kn: "41 ದಿನ — ಮಂಡಲ" },
  { days: 48, en: "48 days — Mandala", kn: "48 ದಿನ — ಮಂಡಲ" },
];

export function istDay(now = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
}

async function prefs() {
  // the module, not the bare proxy — see library.ts
  return import("@capacitor/preferences");
}

export async function listVows(): Promise<Vow[]> {
  try {
    const { Preferences } = await prefs();
    const { value } = await Preferences.get({ key: KEY });
    const list = value ? (JSON.parse(value) as Vow[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function saveVows(list: Vow[]) {
  try {
    const { Preferences } = await prefs();
    await Preferences.set({ key: KEY, value: JSON.stringify(list) });
  } catch {
    // a convenience — never break reading over it
  }
}

export async function createVow(v: { downloadId: number; title: string; days: number; start: string; total: number }): Promise<Vow> {
  const list = await listVows();
  const vow: Vow = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    downloadId: v.downloadId,
    title: v.title,
    start: v.start,
    days: Math.max(1, Math.min(365, Math.round(v.days))),
    total: Math.max(0, v.total),
    maxPage: 0,
    doneOn: [],
    createdAt: Date.now(),
  };
  // one active vow per book: a new one replaces an unfinished one
  const kept = list.filter((x) => x.downloadId !== v.downloadId || x.completedAt);
  await saveVows([vow, ...kept].slice(0, 50));
  return vow;
}

export async function deleteVow(id: string) {
  await saveVows((await listVows()).filter((v) => v.id !== id));
}

/** pages per day (last day may be shorter) */
export function perDay(v: Vow): number {
  return v.total > 0 ? Math.ceil(v.total / v.days) : 0;
}

export interface VowToday {
  /** 1-based day of the vow (can exceed `days` when running late) */
  day: number;
  started: boolean;
  /** today's portion: from the next unread page to today's target */
  from: number;
  to: number;
  /** today's target already reached */
  doneToday: boolean;
  /** pages behind schedule before today's portion */
  behind: boolean;
  /** overall % read */
  pct: number;
  finished: boolean;
}

export function vowToday(v: Vow, today = istDay()): VowToday {
  const day = dayDiff(v.start, today) + 1;
  const started = day >= 1;
  const ppd = perDay(v);
  const finished = !!v.completedAt || (v.total > 0 && v.maxPage >= v.total);
  const target = v.total ? Math.min(v.total, Math.max(1, Math.min(day, v.days)) * ppd) : 0;
  const yesterdayTarget = v.total ? Math.min(v.total, Math.max(0, Math.min(day - 1, v.days)) * ppd) : 0;
  return {
    day,
    started,
    from: Math.min(v.total, v.maxPage + 1),
    to: target,
    doneToday: v.total > 0 && v.maxPage >= target,
    behind: v.maxPage < yesterdayTarget,
    pct: v.total ? Math.round((Math.min(v.maxPage, v.total) / v.total) * 100) : 0,
    finished,
  };
}

/**
 * Called by the reader on every page turn. Returns what changed so the
 * reader can say so ("today's portion complete", "parayana complete").
 */
export async function recordVowPage(
  downloadId: number,
  page: number,
  total: number,
  today = istDay()
): Promise<{ vow: Vow; dayDone: boolean; vowDone: boolean } | null> {
  const list = await listVows();
  const i = list.findIndex((v) => v.downloadId === downloadId && !v.completedAt);
  if (i < 0) return null;
  const v = { ...list[i] };
  if (dayDiff(v.start, today) < 0) return null; // not started yet

  const before = vowToday(v, today);
  if (total > 0) v.total = total;
  // Count reading, not jumping: progress moves on only when the page is at
  // most a few past the furthest one read (blank pages can be skipped,
  // jumping to the last page doesn't finish the vow).
  const capped = Math.min(page, v.total || page);
  if (capped > v.maxPage && capped <= v.maxPage + 3) v.maxPage = capped;
  const after = vowToday(v, today);

  const dayDone = !before.doneToday && after.doneToday;
  if (dayDone && !v.doneOn.includes(today)) v.doneOn = [...v.doneOn, today];
  const vowDone = v.total > 0 && v.maxPage >= v.total;
  if (vowDone) v.completedAt = Date.now();

  if (v.maxPage !== list[i].maxPage || v.total !== list[i].total || dayDone || vowDone) {
    list[i] = v;
    await saveVows(list);
  }
  return { vow: v, dayDone, vowDone };
}

export async function activeVowFor(downloadId: number): Promise<Vow | null> {
  return (await listVows()).find((v) => v.downloadId === downloadId && !v.completedAt) ?? null;
}
