"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useT } from "@/app/lib/i18n/I18nProvider";
import { LocalBook, listBooks } from "@/app/lib/offline/library";
import { getAllProgress } from "@/app/lib/offline/readingProgress";
import {
  VOW_LENGTHS,
  Vow,
  createVow,
  deleteVow,
  istDay,
  listVows,
  perDay,
  vowToday,
} from "@/app/lib/offline/vows";

function addDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const fmt = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short" });

export default function VowsClient() {
  const { t, lang } = useT();
  const [books, setBooks] = useState<LocalBook[] | null>(null);
  const [totals, setTotals] = useState<Record<number, number>>({});
  const [vows, setVows] = useState<Vow[]>([]);
  const [book, setBook] = useState<number>(0);
  const [days, setDays] = useState(7);
  const [startTomorrow, setStartTomorrow] = useState(false);
  const [confirmDel, setConfirmDel] = useState("");
  const [saved, setSaved] = useState(false);
  const today = istDay();

  useEffect(() => {
    (async () => {
      const [b, p, v] = await Promise.all([listBooks(), getAllProgress(), listVows()]);
      setBooks(b);
      setTotals(Object.fromEntries(Object.entries(p).map(([k, x]) => [Number(k), x.total])));
      setVows(v);
      const asked = Number(new URLSearchParams(window.location.search).get("book"));
      setBook(b.find((x) => x.downloadId === asked)?.downloadId ?? b[0]?.downloadId ?? 0);
    })().catch(() => setBooks([]));
  }, []);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    const b = books?.find((x) => x.downloadId === book);
    if (!b) return;
    await createVow({
      downloadId: b.downloadId,
      title: b.title,
      days,
      start: startTomorrow ? addDays(today, 1) : today,
      total: totals[b.downloadId] ?? 0,
    });
    setVows(await listVows());
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  }

  async function remove(id: string) {
    await deleteVow(id);
    setVows(await listVows());
    setConfirmDel("");
  }

  if (books === null) return <div className="vows-card" aria-busy="true" style={{ minHeight: 300 }} />;

  const active = vows.filter((v) => !v.completedAt);
  const done = vows.filter((v) => v.completedAt);
  const ownedHere = books.length > 0;

  return (
    <div className="vows-wrap">
      {active.length > 0 && (
        <section className="vows-card" aria-labelledby="vows-active">
          <h2 id="vows-active">{t("vows.active")}</h2>
          <ul className="vows-list">
            {active.map((v) => {
              const d = vowToday(v, today);
              const ppd = perDay(v);
              return (
                <li key={v.id} className="vow">
                  <div className="vow__head">
                    <strong>{v.title}</strong>
                    <span>
                      {t("vows.length", { days: v.days })} · {fmt(v.start)} – {fmt(addDays(v.start, v.days - 1))}
                    </span>
                  </div>

                  {!d.started ? (
                    <p className="vow__today">{t("vows.startsOn", { date: fmt(v.start) })}</p>
                  ) : v.total === 0 ? (
                    <p className="vow__today">{t("vows.openOnce")}</p>
                  ) : d.doneToday ? (
                    <p className="vow__today is-done">
                      ✓ {t("vows.todayDone", { day: Math.min(d.day, v.days), days: v.days })}
                    </p>
                  ) : (
                    <p className="vow__today">
                      {t("vows.today", { day: Math.min(d.day, v.days), days: v.days, from: d.from, to: d.to })}
                      {d.behind && <span className="vow__behind"> · {t("vows.behind")}</span>}
                    </p>
                  )}

                  {v.total > 0 && (
                    <>
                      <div className="vow__days" aria-label={t("vows.progress", { pct: d.pct })}>
                        {Array.from({ length: Math.min(v.days, 48) }, (_, i) => (
                          <span
                            key={i}
                            className={
                              v.maxPage >= Math.min(v.total, (i + 1) * ppd)
                                ? "is-done"
                                : i + 1 === d.day
                                  ? "is-today"
                                  : undefined
                            }
                          />
                        ))}
                      </div>
                      <p className="vow__meta">
                        {t("vows.progress", { pct: d.pct })} · {t("vows.perDay", { n: ppd })}
                      </p>
                    </>
                  )}

                  <div className="vow__actions">
                    {d.started && (
                      <Link
                        className="btn btn-primary"
                        href={v.total ? `/reader/${v.downloadId}?page=${Math.max(1, d.from)}` : `/reader/${v.downloadId}`}
                      >
                        {d.doneToday ? t("vows.readMore") : t("vows.readNow")}
                      </Link>
                    )}
                    {confirmDel === v.id ? (
                      <button type="button" className="btn btn-secondary vow__del" onClick={() => remove(v.id)}>
                        {t("vows.deleteConfirm")}
                      </button>
                    ) : (
                      <button type="button" className="btn btn-secondary" onClick={() => setConfirmDel(v.id)}>
                        {t("vows.delete")}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="vows-card" aria-labelledby="vows-new">
        <h2 id="vows-new">{t("vows.new")}</h2>
        {ownedHere ? (
          <form className="vows-form" onSubmit={start}>
            <label>
              <span>{t("vows.book")}</span>
              <select value={book} onChange={(e) => setBook(Number(e.target.value))}>
                {books.map((b) => (
                  <option key={b.downloadId} value={b.downloadId}>
                    {b.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{t("vows.in")}</span>
              <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {VOW_LENGTHS.map((l) => (
                  <option key={l.days} value={l.days}>
                    {lang === "kn" ? l.kn : `${l.en} · ${l.kn}`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{t("vows.from")}</span>
              <select value={startTomorrow ? "1" : "0"} onChange={(e) => setStartTomorrow(e.target.value === "1")}>
                <option value="0">{t("vows.fromToday")}</option>
                <option value="1">{t("vows.fromTomorrow")}</option>
              </select>
            </label>
            {totals[book] ? (
              <p className="vows-form__hint">
                {t("vows.preview", { total: totals[book], n: Math.ceil(totals[book] / days) })}
              </p>
            ) : (
              <p className="vows-form__hint">{t("vows.openOnce")}</p>
            )}
            {vows.some((v) => v.downloadId === book && !v.completedAt) && (
              <p className="vows-form__hint vows-form__warn">{t("vows.replaces")}</p>
            )}
            <button type="submit" className="btn btn-primary">
              🪔 {t("vows.take")}
            </button>
            {saved && (
              <p className="vows-form__saved" role="status">
                {t("vows.saved")}
              </p>
            )}
          </form>
        ) : (
          <div className="vows-empty">
            <p>{t("vows.noBooks")}</p>
            <div className="vow__actions">
              <Link className="btn btn-primary" href="/downloads">
                {t("nav.downloads")}
              </Link>
              <Link className="btn btn-secondary" href="/books">
                {t("nav.library")}
              </Link>
            </div>
          </div>
        )}
      </section>

      {done.length > 0 && (
        <section className="vows-card" aria-labelledby="vows-done">
          <h2 id="vows-done">{t("vows.completed")}</h2>
          <ul className="vows-done">
            {done.map((v) => (
              <li key={v.id}>
                🙏 <strong>{v.title}</strong> — {t("vows.length", { days: v.days })},{" "}
                {new Date(v.completedAt!).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="panchanga-note">{t("vows.note")}</p>
    </div>
  );
}
