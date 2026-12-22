"use client";

/**
 * Japa counter state, kept on this device only (localStorage — works the
 * same inside the Android app's WebView). Nothing goes to the server.
 *
 *   bb_japa = { mantra, custom, target, bead, days: { "YYYY-MM-DD": { [mantraKey]: count } }, total }
 */

export const MALA = 108;
const KEY = "bb_japa";

export interface Mantra {
  key: string;
  kn: string;
  en: string;
}

export const MANTRAS: Mantra[] = [
  { key: "om", kn: "ಓಂ", en: "Om" },
  { key: "shiva", kn: "ಓಂ ನಮಃ ಶಿವಾಯ", en: "Om Namah Shivaya" },
  { key: "narayana", kn: "ಓಂ ನಮೋ ನಾರಾಯಣಾಯ", en: "Om Namo Narayanaya" },
  { key: "rama", kn: "ಶ್ರೀ ರಾಮ ಜಯ ರಾಮ ಜಯ ಜಯ ರಾಮ", en: "Sri Rama Jaya Rama Jaya Jaya Rama" },
  { key: "krishna", kn: "ಹರೇ ರಾಮ ಹರೇ ರಾಮ ರಾಮ ರಾಮ ಹರೇ ಹರೇ, ಹರೇ ಕೃಷ್ಣ ಹರೇ ಕೃಷ್ಣ ಕೃಷ್ಣ ಕೃಷ್ಣ ಹರೇ ಹರೇ", en: "Hare Rama Hare Krishna" },
  { key: "ganesha", kn: "ಓಂ ಗಂ ಗಣಪತಯೇ ನಮಃ", en: "Om Gam Ganapataye Namah" },
  { key: "vasudeva", kn: "ಓಂ ನಮೋ ಭಗವತೇ ವಾಸುದೇವಾಯ", en: "Om Namo Bhagavate Vasudevaya" },
  { key: "gayatri", kn: "ಗಾಯತ್ರೀ ಮಂತ್ರ", en: "Gayatri Mantra" },
  { key: "hanuman", kn: "ಶ್ರೀ ಆಂಜನೇಯಾಯ ನಮಃ", en: "Sri Anjaneyaya Namah" },
  { key: "devi", kn: "ಓಂ ಶ್ರೀ ಮಾತ್ರೇ ನಮಃ", en: "Om Sri Matre Namah" },
  { key: "custom", kn: "ನನ್ನ ಮಂತ್ರ", en: "My own mantra" },
];

export interface JapaState {
  mantra: string;
  /** name for the "custom" mantra */
  custom: string;
  /** malas the person means to complete today (0 = no target) */
  target: number;
  /** beads done in the current mala, 0..107 */
  bead: number;
  /** count per day per mantra */
  days: Record<string, Record<string, number>>;
  total: number;
  sound: boolean;
  vibrate: boolean;
}

const EMPTY: JapaState = {
  mantra: "shiva",
  custom: "",
  target: 1,
  bead: 0,
  days: {},
  total: 0,
  sound: true,
  vibrate: true,
};

export function todayKey(now = new Date()): string {
  // India date, so "today" turns over at midnight IST
  return new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function loadJapa(): JapaState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...EMPTY };
    const s = JSON.parse(raw) as Partial<JapaState>;
    return {
      ...EMPTY,
      ...s,
      bead: Number.isInteger(s.bead) && s.bead! >= 0 && s.bead! < MALA ? s.bead! : 0,
      days: s.days && typeof s.days === "object" ? s.days : {},
      total: Number(s.total) || 0,
    };
  } catch {
    return { ...EMPTY };
  }
}

export function saveJapa(s: JapaState) {
  try {
    // keep ~1 year of daily history
    const keys = Object.keys(s.days).sort();
    if (keys.length > 400) for (const k of keys.slice(0, keys.length - 400)) delete s.days[k];
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // private mode / storage full — counting still works for this visit
  }
}

export function dayTotal(s: JapaState, day: string): number {
  return Object.values(s.days[day] ?? {}).reduce((a, b) => a + b, 0);
}

/** consecutive days (ending today, or yesterday if today has none yet) with any japa */
export function streak(s: JapaState, today = todayKey()): number {
  let n = 0;
  const d = new Date(`${today}T00:00:00Z`);
  if (!dayTotal(s, today)) d.setUTCDate(d.getUTCDate() - 1);
  for (;;) {
    const k = d.toISOString().slice(0, 10);
    if (!dayTotal(s, k)) return n;
    n++;
    d.setUTCDate(d.getUTCDate() - 1);
  }
}

/** last `n` days, oldest first: [day, count] */
export function lastDays(s: JapaState, n = 7, today = todayKey()): [string, number][] {
  const out: [string, number][] = [];
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (n - 1));
  for (let i = 0; i < n; i++) {
    const k = d.toISOString().slice(0, 10);
    out.push([k, dayTotal(s, k)]);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** one bead forward; returns the new state and whether a mala just completed */
export function addBead(s: JapaState, day = todayKey()): { next: JapaState; malaDone: boolean } {
  const days = { ...s.days, [day]: { ...(s.days[day] ?? {}) } };
  days[day][s.mantra] = (days[day][s.mantra] ?? 0) + 1;
  const bead = (s.bead + 1) % MALA;
  return { next: { ...s, days, bead, total: s.total + 1 }, malaDone: bead === 0 };
}

/** take back the last bead (only within today's count for this mantra) */
export function undoBead(s: JapaState, day = todayKey()): JapaState {
  const c = s.days[day]?.[s.mantra] ?? 0;
  if (c <= 0) return s;
  const days = { ...s.days, [day]: { ...s.days[day], [s.mantra]: c - 1 } };
  return { ...s, days, bead: (s.bead - 1 + MALA) % MALA, total: Math.max(0, s.total - 1) };
}
