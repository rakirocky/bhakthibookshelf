"use client";

import Link from "next/link";
import { useState } from "react";

import { useT } from "@/app/lib/i18n/I18nProvider";
import type { I18nKey } from "@/app/lib/i18n/dictionary";

interface Preview {
  title: string;
  cover: string;
  from: string | null;
  occasion: string | null;
  message: string | null;
  used: boolean;
  mine: boolean;
  slug: string | null;
}

const REASONS: Record<string, I18nKey> = {
  invalid: "redeem.err.invalid",
  used: "redeem.err.used",
  own_code_used: "redeem.err.ownUsed",
  unpaid: "redeem.err.unpaid",
  book_gone: "redeem.err.bookGone",
  already_owned: "redeem.err.owned",
  too_many: "redeem.err.tooMany",
  error: "redeem.err.error",
};

export default function RedeemClient({
  initialCode,
  signedIn,
  preview,
  badCode,
}: {
  initialCode: string;
  signedIn: boolean;
  preview: Preview | null;
  badCode: boolean;
}) {
  const { t } = useT();
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(badCode ? t("redeem.err.invalid") : "");
  const [done, setDone] = useState<{ title: string; slug: string } | null>(null);

  const returnTo = `/redeem?code=${encodeURIComponent(code.trim())}`;

  async function redeem(e: React.FormEvent) {
    e.preventDefault();
    if (!signedIn) {
      window.location.href = `/account/login?from=${encodeURIComponent(returnTo)}`;
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/gift/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        window.location.href = `/account/login?from=${encodeURIComponent(returnTo)}`;
        return;
      }
      if (data.success) setDone(data.book);
      else setError(t(REASONS[data.reason] ?? "redeem.err.error"));
    } catch {
      setError(t("redeem.err.error"));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="gift-card redeem-done">
        <p className="redeem-done__icon" aria-hidden="true">🙏</p>
        <h2>{t("redeem.doneTitle")}</h2>
        <p>{t("redeem.doneText", { title: done.title })}</p>
        <div className="vow__actions" style={{ justifyContent: "center" }}>
          <Link className="btn btn-primary" href="/downloads">
            {t("redeem.openLibrary")}
          </Link>
          <Link className="btn btn-secondary" href={`/books/${done.slug}`}>
            {t("redeem.viewBook")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="gift-card">
      {preview && (
        <div className="redeem-preview">
          {preview.cover && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview.cover} alt="" width={96} height={128} />
          )}
          <div>
            <span className="redeem-preview__label" lang="kn">ನಿಮಗೊಂದು ಉಡುಗೊರೆ</span>
            <strong>{preview.title}</strong>
            {preview.from && <span>{t("gift.fromShort", { name: preview.from })}</span>}
            {preview.occasion && <span>{preview.occasion}</span>}
            {preview.message && <span className="redeem-preview__msg">“{preview.message}”</span>}
          </div>
        </div>
      )}

      {preview?.used ? (
        <p className="redeem-used">
          {preview.mine ? t("redeem.err.ownUsed") : t("redeem.err.used")}
          {preview.mine && preview.slug && (
            <>
              {" "}
              <Link href="/downloads">{t("redeem.openLibrary")}</Link>
            </>
          )}
        </p>
      ) : (
        <form className="gift-form" onSubmit={redeem}>
          <label>
            <span>{t("redeem.code")}</span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="BB-XXXX-XXXX"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className="redeem-input"
              required
            />
          </label>
          {error && (
            <p className="redeem-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy || code.trim().length < 8}>
            {busy ? t("redeem.working") : signedIn ? t("redeem.add") : t("redeem.signInToAdd")}
          </button>
          {!signedIn && <p className="vows-form__hint">{t("redeem.newHere")}</p>}
        </form>
      )}
    </div>
  );
}
