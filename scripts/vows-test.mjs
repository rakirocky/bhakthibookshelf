// Parayana vow logic (app/lib/offline/vows.ts) — no server needed.
//
//   node --experimental-strip-types scripts/vows-test.mjs
//
// Runs the real module against an in-memory localStorage (Capacitor
// Preferences' web storage).

import { registerHooks } from "node:module";

registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith(".") && !/\.[cm]?[jt]s$/.test(spec)) return next(spec + ".ts", ctx);
      throw e;
    }
  },
});

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
  clear: () => store.clear(),
};
globalThis.window = globalThis;

const V = await import("../app/lib/offline/vows.ts");

let pass = 0, fail = 0;
const check = (name, ok, info = "") => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  — ${info}`}`);
};

const D1 = "2027-01-01", D2 = "2027-01-02", D3 = "2027-01-03", D4 = "2027-01-04";

// 70-page book in 7 days → 10 pages a day
let v = await V.createVow({ downloadId: 5, title: "Sundarakanda", days: 7, start: D1, total: 70 });
check("created, 10 pages/day", V.perDay(v) === 10 && (await V.listVows()).length === 1);
let t = V.vowToday(v, D1);
check("day 1 portion = pages 1–10", t.day === 1 && t.from === 1 && t.to === 10 && !t.doneToday);

// not started yet
check("before start: not started", !V.vowToday(v, "2026-12-31").started);
check("pages before start don't count", (await V.recordVowPage(5, 1, 70, "2026-12-31")) === null);

// jumping to the end does nothing
let r = await V.recordVowPage(5, 70, 70, D1);
check("jump to last page doesn't count", r.vow.maxPage === 0 && !r.vowDone);

// read pages 1..9 → not done; page 10 → day done (exactly once)
for (let p = 1; p <= 9; p++) r = await V.recordVowPage(5, p, 70, D1);
check("9 pages: day not done", !r.dayDone && r.vow.maxPage === 9);
r = await V.recordVowPage(5, 10, 70, D1);
check("page 10: day 1 done", r.dayDone && r.vow.doneOn.includes(D1));
r = await V.recordVowPage(5, 10, 70, D1);
check("day done reported once", !r.dayDone);

// skipping a blank page (10 → 12) still counts
r = await V.recordVowPage(5, 12, 70, D1);
check("small skip counts (10→12)", r.vow.maxPage === 12);

// day 2 skipped entirely; day 3 = catch-up from 13 to 30, flagged behind
t = V.vowToday(r.vow, D3);
check("day 3 after a missed day: pages 13–30, behind", t.day === 3 && t.from === 13 && t.to === 30 && t.behind, JSON.stringify(t));
check("day 2 view: pages 13–20", V.vowToday(r.vow, D2).to === 20);

// going back to re-read doesn't lose progress
r = await V.recordVowPage(5, 3, 70, D3);
check("re-reading earlier page keeps progress", r.vow.maxPage === 12);

// read through to the end on day 4
for (let p = 13; p <= 70; p++) r = await V.recordVowPage(5, p, 70, D4);
check("whole book read → vow complete", r.vowDone && r.vow.completedAt);
check("completed vow no longer active", (await V.activeVowFor(5)) === null);
check("further page turns ignored", (await V.recordVowPage(5, 70, 70, D4)) === null);

// total unknown at creation (book never opened) → set on first page turn
v = await V.createVow({ downloadId: 9, title: "Lalitha", days: 3, start: D1, total: 0 });
check("unknown total: no portion yet", V.vowToday(v, D1).to === 0 && V.perDay(v) === 0);
r = await V.recordVowPage(9, 1, 30, D1);
check("total learnt from reader (30 → 10/day)", r.vow.total === 30 && V.perDay(r.vow) === 10);

// new vow for the same book replaces the running one, keeps completed history
await V.createVow({ downloadId: 9, title: "Lalitha", days: 9, start: D2, total: 30 });
const all = await V.listVows();
check("one active vow per book; completed one kept",
  all.filter((x) => x.downloadId === 9 && !x.completedAt).length === 1 &&
  all.find((x) => x.downloadId === 9 && !x.completedAt).days === 9 &&
  all.some((x) => x.downloadId === 5 && x.completedAt));

// last day shorter: 25 pages in 3 days → 9, 9, 7
v = await V.createVow({ downloadId: 11, title: "Short", days: 3, start: D1, total: 25 });
check("last day capped at total", V.vowToday(v, D3).to === 25 && V.vowToday(v, D2).to === 18);
// after the vow's last day the target stays the whole book
check("late days still target the end", V.vowToday(v, "2027-01-10").to === 25);

await V.deleteVow(v.id);
check("delete", !(await V.listVows()).some((x) => x.id === v.id));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
