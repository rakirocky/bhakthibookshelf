"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import CheckoutForm from "@/app/components/checkout/CheckoutForm";
import { useT } from "@/app/lib/i18n/I18nProvider";
import { isNativeApp } from "@/app/lib/offline/native";

export const GIFT_OCCASIONS: { key: string; en: string; kn: string }[] = [
  { key: "housewarming", en: "Housewarming (Gruhapravesha)", kn: "ಗೃಹಪ್ರವೇಶ" },
  { key: "upanayana", en: "Upanayana", kn: "ಉಪನಯನ" },
  { key: "wedding", en: "Wedding", kn: "ವಿವಾಹ" },
  { key: "pooja", en: "Pooja / Vratha", kn: "ಪೂಜೆ / ವ್ರತ" },
  { key: "naming", en: "Naming ceremony (Namakarana)", kn: "ನಾಮಕರಣ" },
  { key: "birthday", en: "Birthday", kn: "ಹುಟ್ಟುಹಬ್ಬ" },
  { key: "festival", en: "Festival", kn: "ಹಬ್ಬ" },
  { key: "other", en: "Just because", kn: "ಪ್ರೀತಿಯಿಂದ" },
];

const QUICK = [1, 5, 11, 21, 51, 100];

type Book = { id: number; slug: string; title: string; price: number; cover: string };

export default function GiftClient({
  books,
  initialSlug,
  initialQty,
  signedIn,
}: {
  books: Book[];
  initialSlug: string;
  initialQty: number;
  signedIn: boolean;
}) {
  const { t, lang } = useT();
  const router = useRouter();
  const [bookId, setBookId] = useState(() => books.find((b) => b.slug === initialSlug)?.id ?? books[0]?.id ?? 0);
  const [qty, setQty] = useState(Math.min(100, Math.max(1, Math.round(initialQty))));
  const [occasion, setOccasion] = useState("housewarming");
  const [from, setFrom] = useState("");
  const [message, setMessage] = useState("");
  const [step, setStep] = useState<"choose" | "pay">("choose");
  const [filter, setFilter] = useState("");

  // The apps sell through the store only — no gift purchase there.
  useEffect(() => {
    if (isNativeApp()) router.replace("/");
  }, [router]);

  const book = books.find((b) => b.id === bookId);
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = q ? books.filter((b) => b.title.toLowerCase().includes(q)) : books;
    // keep the chosen book in the list
    return book && !list.includes(book) ? [book, ...list] : list;
  }, [books, filter, book]);

  if (!book) return <p className="gift-card">{t("gift.noBooks")}</p>;

  const total = book.price * qty;
  const occ = GIFT_OCCASIONS.find((o) => o.key === occasion)!;
  const returnTo = `/gift?book=${encodeURIComponent(book.slug)}&qty=${qty}`;

  return (
    <div className="gift-card">
      {step === "choose" ? (
        <form
          className="gift-form"
          onSubmit={(e) => {
            e.preventDefault();
            setStep("pay");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        >
          <label>
            <span>{t("gift.findBook")}</span>
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t("gift.searchPlaceholder")} />
          </label>
          <label>
            <span>{t("gift.book")}</span>
            <select value={bookId} onChange={(e) => setBookId(Number(e.target.value))}>
              {shown.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title} — ₹{b.price}
                </option>
              ))}
            </select>
          </label>

          <div className="gift-preview">
            {book.cover && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={book.cover} alt="" width={72} height={96} />
            )}
            <div>
              <strong>{book.title}</strong>
              <span>₹{book.price} {t("gift.each")}</span>
            </div>
          </div>

          <label>
            <span>{t("gift.howMany")}</span>
            <div className="gift-qty">
              <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="−">−</button>
              <input
                type="number"
                min={1}
                max={100}
                value={qty}
                onChange={(e) => setQty(Math.min(100, Math.max(1, Math.round(Number(e.target.value) || 1))))}
              />
              <button type="button" onClick={() => setQty((q) => Math.min(100, q + 1))} aria-label="+">+</button>
            </div>
            <div className="gift-quick">
              {QUICK.map((n) => (
                <button type="button" key={n} className={n === qty ? "is-on" : undefined} onClick={() => setQty(n)}>
                  {n}
                </button>
              ))}
            </div>
          </label>

          <label>
            <span>{t("gift.occasion")}</span>
            <select value={occasion} onChange={(e) => setOccasion(e.target.value)}>
              {GIFT_OCCASIONS.map((o) => (
                <option key={o.key} value={o.key}>
                  {lang === "kn" ? o.kn : `${o.en} · ${o.kn}`}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{t("gift.from")}</span>
            <input value={from} maxLength={80} onChange={(e) => setFrom(e.target.value)} placeholder={t("gift.fromPlaceholder")} />
          </label>
          <label>
            <span>{t("gift.message")}</span>
            <textarea
              rows={3}
              maxLength={300}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t("gift.messagePlaceholder")}
            />
          </label>

          <p className="gift-total">
            {t("gift.total", { qty, price: book.price })} <strong>₹{total.toLocaleString("en-IN")}</strong>
          </p>

          {signedIn ? (
            <button type="submit" className="btn btn-primary btn-block">
              🎁 {t("gift.continue")}
            </button>
          ) : (
            <Link className="btn btn-primary btn-block" href={`/account/login?from=${encodeURIComponent(returnTo)}`}>
              {t("gift.signIn")}
            </Link>
          )}
        </form>
      ) : (
        <div className="gift-pay">
          <div className="gift-summary">
            <p>
              🎁 <strong>{book.title}</strong> × {qty}
            </p>
            <p>
              {lang === "kn" ? occ.kn : occ.en}
              {from ? ` · ${t("gift.fromShort", { name: from })}` : ""}
            </p>
            <p className="gift-total">
              {t("gift.toPay")} <strong>₹{total.toLocaleString("en-IN")}</strong>
            </p>
            <button type="button" className="gift-back" onClick={() => setStep("choose")}>
              ‹ {t("gift.change")}
            </button>
          </div>
          <h2 className="gift-pay__title">{t("gift.billing")}</h2>
          <CheckoutForm
            gift={{
              bookId: book.id,
              quantity: qty,
              occasion: lang === "kn" ? occ.kn : occ.en,
              from,
              message,
            }}
          />
        </div>
      )}
    </div>
  );
}
