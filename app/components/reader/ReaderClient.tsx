"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { openBook } from "@/app/lib/offline/library";
import {
  ReaderTheme,
  ZOOM_STEPS,
  getProgress,
  getReaderPrefs,
  saveProgress,
  saveReaderPrefs,
  toggleBookmark,
} from "@/app/lib/offline/readingProgress";
import { guardScreen, unguardScreen } from "@/app/lib/offline/screenGuard";
import { Vow, activeVowFor, recordVowPage, vowToday } from "@/app/lib/offline/vows";
import { useT } from "@/app/lib/i18n/I18nProvider";
import {
  PdfPageLike,
  RenderSuperseded,
  renderPdfPage,
} from "@/app/lib/pdf/renderPdfPage";

/**
 * Renders one decrypted book, a page at a time, onto a canvas. Nothing is
 * ever written back to disk decrypted. (The per-page email/phone watermark
 * was removed at the owner's request, 2026-09-27; the download still
 * carries the buyer's details in meta.watermark if it is ever wanted back.)
 */

// Minimal shape of what we use from pdfjs — avoids a type dep on the lib.
interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPageLike>;
  destroy(): Promise<void>;
}

export default function ReaderClient({
  downloadId,
}: {
  downloadId: number;
}) {
  const router = useRouter();
  const { t } = useT();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const docRef = useRef<PdfDoc | null>(null);

  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [message, setMessage] = useState("");
  const [title, setTitle] = useState("Reading");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [tabHidden, setTabHidden] = useState(false);

  // Reading comfort (readingProgress.ts): theme, zoom, bookmarks, resume.
  const [theme, setTheme] = useState<ReaderTheme>("day");
  const [zoom, setZoom] = useState(1);
  const [bookmarks, setBookmarks] = useState<number[]>([]);
  const [panel, setPanel] = useState<"none" | "look" | "marks">("none");
  const [notice, setNotice] = useState("");
  // the parayana vow for this book, if one is running (vows.ts)
  const [vow, setVow] = useState<Vow | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  // Pinch-zoom factor (1 = not pinched). The page is re-drawn at that
  // resolution once the pinch settles, so zooming in stays sharp.
  const [pinch, setPinch] = useState(1);
  const renderSlot = useRef<{ task?: { cancel(): void } | null; seq?: number }>({});

  const renderPage = useCallback(
    async (num: number, zoomLevel: number, pinchScale: number) => {
      const doc = docRef.current;
      const canvas = canvasRef.current;
      if (!doc || !canvas) return;

      const pdfPage = await doc.getPage(num);
      const stageWidth = Math.min(
        canvas.parentElement?.clientWidth ?? 900,
        1100
      );
      const base = pdfPage.getViewport({ scale: 1 });
      const scale = ((stageWidth - 28) / base.width) * zoomLevel;

      try {
        await renderPdfPage(
          pdfPage,
          canvas,
          Math.max(scale, 0.2),
          renderSlot.current,
          pinchScale
        );
      } catch (err) {
        if (!(err instanceof RenderSuperseded)) throw err;
      }
    },
    []
  );

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onResize = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // Round so tiny scroll-induced changes don't re-render.
        setPinch(Math.max(1, Math.round(vv.scale * 4) / 4));
      }, 250);
    };
    vv.addEventListener("resize", onResize);
    return () => {
      clearTimeout(timer);
      vv.removeEventListener("resize", onResize);
    };
  }, []);

  // Load the book once.
  useEffect(() => {
    let cancelled = false;
    void guardScreen();

    (async () => {
      try {
        const { bytes, meta } = await openBook(downloadId);
        if (cancelled) return;
        setTitle(meta.title || "Reading");

        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs";

        const doc = (await pdfjs.getDocument({
          data: new Uint8Array(bytes),
          isEvalSupported: false,
        }).promise) as unknown as PdfDoc;

        if (cancelled) {
          void doc.destroy();
          return;
        }

        docRef.current = doc;
        setTotal(doc.numPages);

        // Pick up where the reader left off, with their look.
        const [saved, look, activeVow] = await Promise.all([
          getProgress(downloadId),
          getReaderPrefs(),
          activeVowFor(downloadId),
        ]);
        if (cancelled) return;
        setTheme(look.theme);
        setZoom(look.zoom);
        setVow(activeVow);
        // ?page=N (from a vow's "Read today's portion") wins over the
        // remembered page. Read from the URL here, not on the server, so
        // the offline copy of the reader page still matches.
        const asked = Number(new URLSearchParams(window.location.search).get("page"));
        if (saved) setBookmarks(saved.bookmarks);
        if (Number.isInteger(asked) && asked >= 1 && asked <= doc.numPages) {
          setPage(asked);
          if (asked > 1) setNotice(t("reader.continuing", { n: asked }));
        } else if (saved && saved.page > 1 && saved.page <= doc.numPages) {
          setPage(saved.page);
          setNotice(t("reader.continuing", { n: saved.page }));
        }

        setStatus("ready");
      } catch (err) {
        if (cancelled) return;
        setMessage(
          err instanceof Error ? err.message : t("reader.openError")
        );
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
      void unguardScreen();
      void docRef.current?.destroy();
      docRef.current = null;
    };
    // t only changes with the interface language, never mid-read
  }, [downloadId, t]);

  // Render whenever the page, zoom or pinch changes and the doc is ready.
  useEffect(() => {
    if (status !== "ready") return;
    void renderPage(page, zoom, pinch);
  }, [status, page, zoom, pinch, renderPage]);

  // Remember the page for "Continue reading".
  useEffect(() => {
    if (status !== "ready" || total === 0) return;
    void saveProgress(downloadId, page, total);
    // tick off the day's vow portion as it is read
    void recordVowPage(downloadId, page, total).then((r) => {
      if (!r) return;
      setVow(r.vow.completedAt ? null : r.vow);
      if (r.vowDone) setNotice(t("reader.vowDone"));
      else if (r.dayDone) setNotice(t("reader.vowDayDone"));
    });
  }, [status, page, total, downloadId, t]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 2600);
    return () => clearTimeout(t);
  }, [notice]);

  const goTo = useCallback(
    (n: number) => setPage(Math.min(Math.max(1, n), total || 1)),
    [total]
  );

  // Arrow keys turn pages on a computer.
  useEffect(() => {
    if (status !== "ready") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") goTo(page + 1);
      if (e.key === "ArrowLeft") goTo(page - 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [status, page, goTo]);

  function updateLook(next: { theme?: ReaderTheme; zoom?: number }) {
    const look = { theme: next.theme ?? theme, zoom: next.zoom ?? zoom };
    setTheme(look.theme);
    setZoom(look.zoom);
    void saveReaderPrefs(look);
  }

  function stepZoom(dir: 1 | -1) {
    const i = ZOOM_STEPS.indexOf(zoom);
    const next = ZOOM_STEPS[Math.min(Math.max(0, i + dir), ZOOM_STEPS.length - 1)];
    updateLook({ zoom: next });
  }

  async function onBookmark() {
    const marks = await toggleBookmark(downloadId, page, total);
    setBookmarks(marks);
    setNotice(
      marks.includes(page)
        ? t("reader.bookmarked", { n: page })
        : t("reader.bookmarkRemoved")
    );
  }

  // Swipe left/right to turn pages (only at normal zoom — when zoomed in,
  // a sideways swipe is panning the page).
  function onTouchStart(e: React.TouchEvent) {
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
  }

  function onTouchEnd(e: React.TouchEvent) {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || zoom !== 1) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      goTo(dx < 0 ? page + 1 : page - 1);
    }
  }

  const bookmarked = bookmarks.includes(page);

  // Browsers have no equivalent of Android's FLAG_SECURE — none of this
  // actually blocks a screenshot (OS-level tools and a second camera both
  // bypass it entirely). It's the same "deterrent, not a block" posture
  // already accepted for iOS: raise the friction. Long-press / right-click "save
  // image", the print dialog, "save page as", and the devtools shortcuts
  // are the paths worth closing off.
  useEffect(() => {
    const blockContextMenu = (e: Event) => e.preventDefault();

    const blockShortcuts = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      if (
        key === "f12" ||
        (mod && key === "p") || // print
        (mod && key === "s") || // save page
        (mod && key === "u") || // view source
        (mod && e.shiftKey && ["i", "j", "c"].includes(key)) // devtools panes
      ) {
        e.preventDefault();
      }
    };

    document.addEventListener("contextmenu", blockContextMenu);
    document.addEventListener("keydown", blockShortcuts);
    return () => {
      document.removeEventListener("contextmenu", blockContextMenu);
      document.removeEventListener("keydown", blockShortcuts);
    };
  }, []);

  // Blank the page while the tab is hidden (switched away, minimized) —
  // trips up casual screen-recording/casting tools that rely on the tab
  // staying visible, and keeps the page out of OS task-switcher previews.
  useEffect(() => {
    const onVisibility = () => setTabHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    onVisibility();
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  return (
    <div
      className={`reader reader--${theme}`}
      style={{ userSelect: "none", WebkitUserSelect: "none" }}
    >
      <div className="reader__bar">
        <button type="button" onClick={() => router.back()}>
          ‹ {t("reader.close")}
        </button>
        <span className="reader__title">{title}</span>
        {status === "ready" && (
          <span className="reader__tools">
            <button
              type="button"
              aria-label={bookmarked ? "Remove bookmark" : "Bookmark this page"}
              aria-pressed={bookmarked}
              className={bookmarked ? "is-on" : undefined}
              onClick={onBookmark}
            >
              {bookmarked ? "★" : "☆"}
            </button>
            <button
              type="button"
              aria-label="Bookmarks"
              aria-expanded={panel === "marks"}
              onClick={() => setPanel(panel === "marks" ? "none" : "marks")}
            >
              ☰
            </button>
            <button
              type="button"
              aria-label="Reading options"
              aria-expanded={panel === "look"}
              onClick={() => setPanel(panel === "look" ? "none" : "look")}
            >
              Aa
            </button>
          </span>
        )}
      </div>

      {status === "ready" && total > 0 && (
        <div className="reader__progress" aria-hidden="true">
          <span style={{ width: `${(page / total) * 100}%` }} />
        </div>
      )}

      {status === "ready" && vow && (() => {
        const v = vowToday(vow);
        if (!v.started) return null;
        return (
          <div className={`reader__vow${v.doneToday ? " is-done" : ""}`} role="status">
            🪔{" "}
            {v.doneToday
              ? t("reader.vowTodayDone", { day: Math.min(v.day, vow.days), days: vow.days })
              : t("reader.vowToday", { day: Math.min(v.day, vow.days), days: vow.days, from: v.from, to: v.to })}
          </div>
        );
      })()}

      {panel === "look" && (
        <div className="reader__panel" role="dialog" aria-label="Reading options">
          <div className="reader__panel-row">
            {(["day", "sepia", "night"] as ReaderTheme[]).map((th) => (
              <button
                key={th}
                type="button"
                className={`reader__swatch reader__swatch--${th}${theme === th ? " is-on" : ""}`}
                aria-pressed={theme === th}
                onClick={() => updateLook({ theme: th })}
              >
                {t(`reader.${th}`)}
              </button>
            ))}
          </div>
          <div className="reader__panel-row">
            <button type="button" onClick={() => stepZoom(-1)} disabled={zoom === ZOOM_STEPS[0]}>
              A−
            </button>
            <span>{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              onClick={() => stepZoom(1)}
              disabled={zoom === ZOOM_STEPS[ZOOM_STEPS.length - 1]}
            >
              A+
            </button>
          </div>
        </div>
      )}

      {panel === "marks" && (
        <div className="reader__panel" role="dialog" aria-label="Bookmarks">
          {bookmarks.length === 0 ? (
            <p style={{ margin: 0, opacity: 0.8 }}>
              {t("reader.noBookmarks")}
            </p>
          ) : (
            <div className="reader__marks">
              {bookmarks.map((b) => (
                <button
                  key={b}
                  type="button"
                  className={b === page ? "is-on" : undefined}
                  onClick={() => {
                    goTo(b);
                    setPanel("none");
                  }}
                >
                  {t("reader.page", { n: b })}
                </button>
              ))}
            </div>
          )}
          <a href={`/vows?book=${downloadId}`} className="reader__vow-link">
            🪔 {vow ? t("reader.vowManage") : t("reader.vowStart")}
          </a>
        </div>
      )}

      {notice && <div className="reader__toast" role="status">{notice}</div>}

      <div
        className="reader__stage"
        style={{ position: "relative" }}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onClick={() => panel !== "none" && setPanel("none")}
      >
        {status === "loading" && (
          <p className="reader__msg">{t("reader.opening")}</p>
        )}
        {status === "error" && (
          <p className="reader__msg">{message}</p>
        )}
        <canvas
          ref={canvasRef}
          className="reader__canvas"
          hidden={status !== "ready"}
        />
        {tabHidden && status === "ready" && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "var(--color-navy, #0a1a2f)",
            }}
          />
        )}
      </div>

      {status === "ready" && (
        <div className="reader__nav">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => goTo(page - 1)}
          >
            ‹ {t("reader.prev")}
          </button>
          <span>
            {t("reader.pageOf", { n: page, total })}
          </span>
          <button
            type="button"
            disabled={page >= total}
            onClick={() => goTo(page + 1)}
          >
            {t("reader.next")} ›
          </button>
        </div>
      )}
    </div>
  );
}
