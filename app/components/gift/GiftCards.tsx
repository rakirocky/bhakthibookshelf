"use client";

import { useState } from "react";

import { useT } from "@/app/lib/i18n/I18nProvider";

interface Card {
  code: string;
  url: string;
  /** QR code SVG made on our server from `url` */
  qr: string;
  redeemedAt: string | null;
  redeemedBy: string | null;
}

/**
 * The buyer's gift codes: one card per copy, each with a QR code that
 * opens /redeem with the code filled in. "Print cards" prints only the
 * cards (gift-noprint hides the rest), two to a row on A4.
 */
export default function GiftCards({
  cards,
  book,
  occasion,
  from,
  message,
}: {
  cards: Card[];
  book: { title: string; cover: string };
  occasion: string | null;
  from: string | null;
  message: string | null;
}) {
  const { t } = useT();
  const [copied, setCopied] = useState("");
  const [showUsed, setShowUsed] = useState(true);

  const used = cards.filter((c) => c.redeemedAt).length;
  const list = showUsed ? cards : cards.filter((c) => !c.redeemedAt);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      window.prompt(t("gift.copyPrompt"), text);
    }
  }

  function whatsapp(c: Card) {
    const lines = [
      `🎁 ${t("gift.cardFor")}${from ? ` — ${from}` : ""}`,
      `📖 ${book.title}`,
      message ? `\n${message}` : "",
      "",
      `${t("gift.cardHow")}`,
      c.url,
      `${t("gift.cardCode")}: ${c.code}`,
    ];
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.filter((l) => l !== undefined).join("\n"))}`, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="gift-codes">
      <div className="gift-card gift-noprint gift-codes__bar">
        <p>
          {t("gift.redeemedCount", { n: used, total: cards.length })}
        </p>
        <div className="vow__actions" style={{ justifyContent: "center" }}>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>
            🖨️ {t("gift.print")}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => copy(cards.map((c) => c.code).join("\n"), "all")}
          >
            {copied === "all" ? t("gift.copied") : t("gift.copyAll")}
          </button>
          {used > 0 && (
            <button type="button" className="btn btn-secondary" onClick={() => setShowUsed((v) => !v)}>
              {showUsed ? t("gift.hideUsed") : t("gift.showUsed")}
            </button>
          )}
        </div>
      </div>

      <ul className="gift-cards">
        {list.map((c) => (
          <li key={c.code} className={`gift-voucher${c.redeemedAt ? " is-used" : ""}`}>
            <div className="gift-voucher__top">
              <span className="gift-voucher__label" lang="kn">
                ನಿಮಗೊಂದು ಉಡುಗೊರೆ
              </span>
              <span className="gift-voucher__label-en">{t("gift.cardFor")}</span>
              {occasion && <span className="gift-voucher__occasion">{occasion}</span>}
            </div>
            <div className="gift-voucher__body">
              <div className="gift-voucher__text">
                <strong>{book.title}</strong>
                {from && <span className="gift-voucher__from">{t("gift.fromShort", { name: from })}</span>}
                {message && <span className="gift-voucher__msg">{message}</span>}
              </div>
              <div className="gift-voucher__qr" dangerouslySetInnerHTML={{ __html: c.qr }} />
            </div>
            <div className="gift-voucher__code">
              <span>{t("gift.cardCode")}</span>
              <strong>{c.code}</strong>
            </div>
            <p className="gift-voucher__how">{t("gift.cardHowShort")}</p>
            <p className="gift-voucher__brand">Bhakthi Bookshelf · bhakthibookshelf.in/redeem</p>

            {c.redeemedAt ? (
              <p className="gift-voucher__used gift-noprint">
                ✓ {t("gift.usedBy", {
                  name: c.redeemedBy ?? "—",
                  date: new Date(c.redeemedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
                })}
              </p>
            ) : (
              <div className="gift-voucher__actions gift-noprint">
                <button type="button" onClick={() => copy(c.code, c.code)}>
                  {copied === c.code ? t("gift.copied") : t("gift.copy")}
                </button>
                <button type="button" onClick={() => whatsapp(c)}>
                  WhatsApp
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
