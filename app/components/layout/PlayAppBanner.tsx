"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";

import { useT } from "@/app/lib/i18n/I18nProvider";
import { PLAY_BANNER_COOKIE, PLAY_STORE_LISTING_URL } from "@/app/lib/appLinks";

// Pages where a bar on top would get in the way.
const HIDDEN_ON = ["/admin", "/reader", "/checkout", "/order-success"];

function hideFor30Days() {
  document.cookie = `${PLAY_BANNER_COOKIE}=hide; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
}

/**
 * "Get the app on Google Play" bar for visitors on Android phone browsers.
 * The server decides `show` (Android user agent, not dismissed) so the bar
 * is in the first paint and doesn't push the page down later. Inside our own
 * apps data-no-native hides it before paint.
 */
export default function PlayAppBanner({ show }: { show: boolean }) {
  const { t } = useT();
  const pathname = usePathname();
  const [open, setOpen] = useState(show);

  if (!open || HIDDEN_ON.some((p) => pathname.startsWith(p))) return null;

  return (
    <div className="play-banner" data-no-native role="region" aria-label={t("playBanner.title")}>
      <button
        type="button"
        className="play-banner__close"
        aria-label={t("playBanner.close")}
        onClick={() => {
          hideFor30Days();
          setOpen(false);
        }}
      >
        <X size={18} aria-hidden="true" />
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="play-banner__icon" src="/icons/icon-96.png?v=4" alt="" width={40} height={40} />
      <div className="play-banner__text">
        <strong>{t("playBanner.title")}</strong>
        <span>{t("playBanner.text")}</span>
      </div>
      <a
        className="play-banner__get"
        href={PLAY_STORE_LISTING_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={hideFor30Days}
      >
        {t("playBanner.get")}
      </a>
    </div>
  );
}
