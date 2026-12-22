"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { I18nKey } from "@/app/lib/i18n/dictionary";
import { useT } from "@/app/lib/i18n/I18nProvider";

/**
 * Guided tour: spotlights the real header / bottom-bar buttons one by one
 * and says what each is for. First-time visitors are offered it once on the
 * home page; anyone can replay it from the footer or the More menu
 * (TourButton → openTour()).
 *
 * Buttons are marked data-tour="…". Phone, desktop and the apps show
 * different ones, so each step uses whichever of its targets is on screen
 * and is left out when none is (e.g. the cart in the read-only app).
 */

const OPEN_EVENT = "bb:open-tour";
const SEEN_KEY = "bb_tour_seen";
const INVITE_DELAY_MS = 2500;
const GAP = 12; // between button, card and screen edge
const CARD_WIDTH = 340;

export function openTour() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

type Step = { target: string; title: I18nKey; text: I18nKey };

// Same title = the phone/desktop versions of one step: first visible wins.
const STEPS: Step[] = [
  { target: "search", title: "tour.searchTitle", text: "tour.searchText" },
  { target: "library", title: "tour.libraryTitle", text: "tour.libraryText" },
  { target: "language", title: "tour.languageTitle", text: "tour.languageText" },
  { target: "more", title: "tour.languageTitle", text: "tour.moreText" },
  { target: "downloads", title: "tour.downloadsTitle", text: "tour.downloadsText" },
  { target: "account", title: "tour.accountTitle", text: "tour.accountText" },
  { target: "cart", title: "tour.cartTitle", text: "tour.cartText" },
];

function findTarget(name: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

function visibleSteps(): Step[] {
  const steps: Step[] = [];
  for (const step of STEPS) {
    if (steps.some((s) => s.title === step.title)) continue;
    if (findTarget(step.target)) steps.push(step);
  }
  return steps;
}

// Storage can be blocked (private mode): then never nag with the invitation.
function wasSeen() {
  try {
    return localStorage.getItem(SEEN_KEY) !== null;
  } catch {
    return true;
  }
}
function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {}
}

export default function SiteTour() {
  const { t } = useT();
  const pathname = usePathname();
  const [invite, setInvite] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);

  const start = useCallback(() => {
    markSeen();
    setInvite(false);
    setSteps(visibleSteps());
  }, []);
  const close = useCallback(() => setSteps([]), []);

  useEffect(() => {
    window.addEventListener(OPEN_EVENT, start);
    return () => window.removeEventListener(OPEN_EVENT, start);
  }, [start]);

  useEffect(() => {
    if (pathname !== "/" || wasSeen()) return;
    const timer = setTimeout(() => setInvite(true), INVITE_DELAY_MS);
    return () => {
      // leaving the home page: take the offer away, repeat it next time
      clearTimeout(timer);
      setInvite(false);
    };
  }, [pathname]);

  // a page change (phone Back button) ends the tour
  useEffect(() => close, [pathname, close]);

  if (steps.length > 0) return <TourOverlay steps={steps} onClose={close} />;
  if (!invite) return null;

  return (
    <aside className="tour-invite" aria-label={t("tour.name")}>
      <strong>{t("tour.inviteTitle")}</strong>
      <p>{t("tour.inviteText")}</p>
      <div className="tour-actions">
        <button
          type="button"
          className="tour-btn"
          onClick={() => {
            markSeen();
            setInvite(false);
          }}
        >
          {t("tour.noThanks")}
        </button>
        <button type="button" className="tour-btn tour-btn--main" onClick={start}>
          {t("tour.start")}
        </button>
      </div>
    </aside>
  );
}

type Box = { top: number; left: number; width: number; height: number };

function TourOverlay({ steps, onClose }: { steps: Step[]; onClose: () => void }) {
  const { t } = useT();
  const [index, setIndex] = useState(0);
  const [spot, setSpot] = useState<Box | null>(null);
  const [card, setCard] = useState<{ top: number; left: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const step = steps[index];
  const last = index === steps.length - 1;

  // Follow the button through scrolling, rotation and late layout shifts.
  useLayoutEffect(() => {
    let previous = "";
    let frame = 0;
    const place = () => {
      frame = requestAnimationFrame(place);
      const target = findTarget(step.target);
      const cardEl = cardRef.current;
      if (!target || !cardEl) return;
      const r = target.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const key = [r.top, r.left, r.width, r.height, vw, vh, cardEl.offsetHeight].join();
      if (key === previous) return;
      previous = key;

      const width = Math.min(CARD_WIDTH, vw - 2 * GAP);
      const height = cardEl.offsetHeight;
      const below = r.bottom + GAP + 6;
      const top = below + height + GAP <= vh ? below : r.top - GAP - 6 - height;
      const left = r.left + r.width / 2 - width / 2;
      setSpot({ top: r.top - 6, left: r.left - 6, width: r.width + 12, height: r.height + 12 });
      setCard({
        top: Math.max(GAP, Math.min(top, vh - height - GAP)),
        left: Math.max(GAP, Math.min(left, vw - width - GAP)),
      });
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  // Screen readers read each step; focus returns where it was at the end.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
  }, [index]);

  const go = useCallback(
    (by: number) => {
      const next = index + by;
      if (next >= steps.length) onClose();
      else if (next >= 0) setIndex(next);
    },
    [index, steps.length, onClose]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Tab") {
        // keep Tab inside the card
        const buttons = [...(cardRef.current?.querySelectorAll("button") ?? [])];
        if (!buttons.length) return;
        e.preventDefault();
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const to = e.shiftKey ? (at <= 0 ? buttons.length - 1 : at - 1) : (at + 1) % buttons.length;
        buttons[to].focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [go, onClose]);

  return (
    <div className="tour">
      {spot && <div className="tour__spot" style={spot} aria-hidden="true" />}
      <div
        ref={cardRef}
        className="tour__card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        tabIndex={-1}
        // opacity, not visibility: a hidden element can't take the first focus
        style={{ ...card, opacity: card ? 1 : 0 }}
      >
        <button type="button" className="tour__close" onClick={onClose} aria-label={t("tour.close")}>
          ✕
        </button>
        <h2 id="tour-title">{t(step.title)}</h2>
        <p id="tour-text">{t(step.text)}</p>
        <div className="tour-actions">
          <span className="tour__count">
            {t("tour.count", { n: index + 1, total: steps.length })}
          </span>
          {index > 0 && (
            <button type="button" className="tour-btn" onClick={() => go(-1)}>
              {t("tour.back")}
            </button>
          )}
          <button type="button" className="tour-btn tour-btn--main" onClick={() => go(1)}>
            {last ? t("tour.done") : t("tour.next")}
          </button>
        </div>
      </div>
    </div>
  );
}
