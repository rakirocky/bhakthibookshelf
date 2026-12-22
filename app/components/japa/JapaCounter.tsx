"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useT } from "@/app/lib/i18n/I18nProvider";
import {
  MALA,
  MANTRAS,
  addBead,
  dayTotal,
  lastDays,
  loadJapa,
  saveJapa,
  streak,
  todayKey,
  undoBead,
  type JapaState,
} from "@/app/lib/japa/japaStore";

const TARGETS = [0, 1, 3, 5, 11, 21, 108];

// The count lives outside React (loaded once from localStorage) and is
// read with useSyncExternalStore: quick double taps arrive before React
// re-renders, and each must build on the one before.
const store: { s: JapaState | null; listeners: Set<() => void> } = { s: null, listeners: new Set() };

function snapshot(): JapaState | null {
  if (store.s === null && typeof window !== "undefined") store.s = loadJapa();
  return store.s;
}

function subscribe(fn: () => void) {
  store.listeners.add(fn);
  return () => store.listeners.delete(fn);
}

function commit(next: JapaState) {
  store.s = next;
  saveJapa(next);
  store.listeners.forEach((fn) => fn());
}

/** short temple-bell-like chime with Web Audio (no sound file needed) */
function chime() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    for (const [freq, gain] of [[880, 0.25], [1320, 0.12], [1760, 0.06]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = freq;
      g.gain.setValueAtTime(gain, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
      o.connect(g).connect(ctx.destination);
      o.start(now);
      o.stop(now + 2.3);
    }
    setTimeout(() => void ctx.close(), 2600);
  } catch {
    // no audio — fine
  }
}

function buzz(ms: number | number[]) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // not supported
  }
}

export default function JapaCounter() {
  const { t } = useT();
  const s = useSyncExternalStore(subscribe, snapshot, () => null);
  const [today, setToday] = useState(todayKey());
  const [flash, setFlash] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const wake = useRef<{ release(): Promise<void> } | null>(null);

  // the date can roll over while the page stays open
  useEffect(() => {
    const id = setInterval(() => setToday(todayKey()), 60 * 1000);
    return () => clearInterval(id);
  }, []);

  // keep the screen on while counting (where the browser allows it)
  useEffect(() => {
    const nav = navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> } };
    const get = () => {
      if (document.visibilityState === "visible" && nav.wakeLock) {
        nav.wakeLock.request("screen").then((l) => (wake.current = l)).catch(() => undefined);
      }
    };
    get();
    document.addEventListener("visibilitychange", get);
    return () => {
      document.removeEventListener("visibilitychange", get);
      void wake.current?.release().catch(() => undefined);
    };
  }, []);


  const tap = useCallback(() => {
    const cur = store.s;
    if (!cur) return;
    const { next, malaDone } = addBead(cur, today);
    commit(next);
    if (malaDone) {
      const doneToday = Math.floor((next.days[today]?.[next.mantra] ?? 0) / MALA);
      if (next.vibrate) buzz([120, 80, 220]);
      if (next.sound) chime();
      setFlash(
        next.target > 0 && doneToday === next.target
          ? t("japa.targetDone", { n: next.target })
          : t("japa.malaDone", { n: doneToday })
      );
      setTimeout(() => setFlash(""), 3500);
    } else if (next.vibrate) {
      buzz(18);
    }
  }, [today, t]);

  // Space / Enter count on a computer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(el.tagName)) return;
      if (e.code === "Space" || e.code === "Enter") {
        e.preventDefault();
        tap();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tap]);

  if (!s) return <div className="japa-card japa-card--loading" aria-busy="true" />;

  const mantra = MANTRAS.find((m) => m.key === s.mantra) ?? MANTRAS[1];
  const mantraToday = s.days[today]?.[s.mantra] ?? 0;
  const malasToday = Math.floor(mantraToday / MALA);
  const allToday = dayTotal(s, today);
  const days = lastDays(s, 7, today);
  const maxDay = Math.max(MALA, ...days.map(([, n]) => n));
  const st = streak(s, today);

  const R = 92;
  const C = 2 * Math.PI * R;

  return (
    <div className="japa-card">
      <div className="japa-setup">
        <label>
          <span>{t("japa.mantra")}</span>
          <select value={s.mantra} onChange={(e) => commit({ ...(store.s ?? s), mantra: e.target.value, bead: 0 })}>
            {MANTRAS.map((m) => (
              <option key={m.key} value={m.key}>
                {m.key === "custom" ? `${m.kn} · ${m.en}` : `${m.kn} · ${m.en}`.slice(0, 70)}
              </option>
            ))}
          </select>
        </label>
        {s.mantra === "custom" && (
          <label>
            <span>{t("japa.customName")}</span>
            <input
              value={s.custom}
              maxLength={80}
              placeholder={t("japa.customPlaceholder")}
              onChange={(e) => commit({ ...(store.s ?? s), custom: e.target.value })}
            />
          </label>
        )}
        <label>
          <span>{t("japa.target")}</span>
          <select value={s.target} onChange={(e) => commit({ ...(store.s ?? s), target: Number(e.target.value) })}>
            {TARGETS.map((n) => (
              <option key={n} value={n}>
                {n === 0 ? t("japa.noTarget") : t("japa.malas", { n })}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className="japa-mantra" lang="kn">
        {s.mantra === "custom" ? s.custom || mantra.kn : mantra.kn}
      </p>

      <button
        type="button"
        className="japa-bead"
        onClick={tap}
        aria-label={t("japa.tapAria", { n: s.bead })}
      >
        <svg viewBox="0 0 220 220" aria-hidden="true">
          <circle cx="110" cy="110" r={R} className="japa-bead__track" />
          <circle
            cx="110"
            cy="110"
            r={R}
            className="japa-bead__progress"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - s.bead / MALA)}
          />
        </svg>
        <span className="japa-bead__count">{s.bead}</span>
        <span className="japa-bead__of">/ {MALA}</span>
        <span className="japa-bead__hint">{t("japa.tap")}</span>
      </button>

      <p className="japa-flash" role="status" aria-live="polite">
        {flash}
      </p>

      <div className="japa-stats">
        <div>
          <strong>
            {malasToday}
            {s.target > 0 ? ` / ${s.target}` : ""}
          </strong>
          <span>{t("japa.malasToday")}</span>
        </div>
        <div>
          <strong>{allToday.toLocaleString("en-IN")}</strong>
          <span>{t("japa.countToday")}</span>
        </div>
        <div>
          <strong>🔥 {st}</strong>
          <span>{t("japa.streak")}</span>
        </div>
        <div>
          <strong>{s.total.toLocaleString("en-IN")}</strong>
          <span>{t("japa.lifetime")}</span>
        </div>
      </div>

      {s.target > 0 && (
        <div className="japa-target" aria-hidden="true">
          <span style={{ width: `${Math.min(100, (mantraToday / (s.target * MALA)) * 100)}%` }} />
        </div>
      )}

      <div className="japa-actions">
        <button type="button" onClick={() => commit(undoBead(store.s ?? s, today))} disabled={mantraToday === 0}>
          ↶ {t("japa.undo")}
        </button>
        {confirmReset ? (
          <button
            type="button"
            className="is-danger"
            onClick={() => {
              // drop the partial mala from today's count too
              const done = s.days[today]?.[s.mantra] ?? 0;
              const drop = Math.min(s.bead, done);
              const days = { ...s.days, [today]: { ...s.days[today], [s.mantra]: done - drop } };
              commit({ ...(store.s ?? s), bead: 0, days, total: Math.max(0, s.total - drop) });
              setConfirmReset(false);
            }}
          >
            {t("japa.resetConfirm")}
          </button>
        ) : (
          <button type="button" onClick={() => setConfirmReset(true)} disabled={s.bead === 0}>
            ⟲ {t("japa.reset")}
          </button>
        )}
        <button type="button" aria-pressed={s.sound} onClick={() => commit({ ...(store.s ?? s), sound: !s.sound })}>
          {s.sound ? "🔔" : "🔕"} {t("japa.sound")}
        </button>
        <button type="button" aria-pressed={s.vibrate} onClick={() => commit({ ...(store.s ?? s), vibrate: !s.vibrate })}>
          📳 {s.vibrate ? t("japa.vibrateOn") : t("japa.vibrateOff")}
        </button>
      </div>

      <section className="japa-week" aria-label={t("japa.week")}>
        <h2>{t("japa.week")}</h2>
        <div className="japa-week__bars">
          {days.map(([d, n]) => (
            <div key={d} className={d === today ? "is-today" : undefined}>
              <span className="japa-week__n">{n || ""}</span>
              <span className="japa-week__bar" style={{ height: `${Math.max(4, (n / maxDay) * 100)}%` }} />
              <span className="japa-week__d">
                {new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", weekday: "short" })}
              </span>
            </div>
          ))}
        </div>
      </section>

      <p className="japa-note">{t("japa.note")}</p>
    </div>
  );
}
