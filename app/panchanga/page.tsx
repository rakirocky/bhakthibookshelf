import Link from "next/link";
import { cookies } from "next/headers";

import Footer from "../components/layout/Footer";
import PanchangaControls from "../components/panchanga/PanchangaControls";
import SharePanchanga from "../components/panchanga/SharePanchanga";
import { festivalDays } from "../data/festivals";
import { getT } from "../lib/i18n/server";
import { ADHIKA } from "../lib/panchanga/names";
import {
  CITY_COOKIE,
  PLACES,
  addDays,
  findPlace,
  istTime,
  istToday,
  panchangaFor,
  type Element,
  type Place,
  type Span,
} from "../lib/panchanga/panchanga";
import { pageMetadata } from "../lib/seo/pageMetadata";
import { FestivalService } from "../lib/services/festivalService";

export const metadata = pageMetadata(
  "Today's Panchanga — Kannada Panchanga for Bengaluru & Karnataka",
  "Daily Hindu panchanga in Kannada and English: tithi, nakshatra, yoga, karana, sunrise and sunset, Rahu kala, Yamaganda and Gulika for Bengaluru, Mysuru, Mangaluru, Hubballi and other cities.",
  "/panchanga"
);

// today's date in India + the visitor's city
export const dynamic = "force-dynamic";

/** a GPS location sent as ?lat=&lon= (inside India only — times are IST) */
function customPlace(lat?: string, lon?: string): Place | null {
  const la = Number(lat);
  const lo = Number(lon);
  if (!lat || !lon || !Number.isFinite(la) || !Number.isFinite(lo)) return null;
  if (la < 6 || la > 37.5 || lo < 68 || lo > 97.5) return null;
  return {
    key: "custom",
    name: { en: "Your location", kn: "ನಿಮ್ಮ ಸ್ಥಳ" },
    lat: Math.round(la * 100) / 100,
    lon: Math.round(lo * 100) / 100,
  };
}

const KN_MONTHS = [
  "ಜನವರಿ", "ಫೆಬ್ರವರಿ", "ಮಾರ್ಚ್", "ಏಪ್ರಿಲ್", "ಮೇ", "ಜೂನ್",
  "ಜುಲೈ", "ಆಗಸ್ಟ್", "ಸೆಪ್ಟೆಂಬರ್", "ಅಕ್ಟೋಬರ್", "ನವೆಂಬರ್", "ಡಿಸೆಂಬರ್",
];

function longDate(ymd: string) {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function knDate(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${d} ${KN_MONTHS[m - 1]} ${y}`;
}

/** "till 2:24 PM", or "till 6:10 AM tomorrow" past midnight */
function until(d: Date | null, date: string, tomorrow: string) {
  if (!d) return "";
  const t = istTime(d);
  return d.getTime() >= Date.parse(`${date}T00:00:00Z`) + 18.5 * 3600 * 1000 ? `${t} (${tomorrow})` : t;
}

const span = (s: Span) => `${istTime(s.start)} – ${istTime(s.end)}`;

export default async function PanchangaPage({
  searchParams,
}: {
  searchParams: Promise<{ city?: string; date?: string; lat?: string; lon?: string }>;
}) {
  const t = await getT();
  const sp = await searchParams;
  const today = istToday();

  // date: ?date=YYYY-MM-DD within ±400 days, else today
  let date = today;
  if (sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date)) {
    const diff = (Date.parse(sp.date) - Date.parse(today)) / 864e5;
    if (Math.abs(diff) <= 400) date = sp.date;
  }

  const cookieCity = (await cookies()).get(CITY_COOKIE)?.value;
  const place = customPlace(sp.lat, sp.lon) ?? findPlace(sp.city ?? cookieCity);
  const p = panchangaFor(date, place);

  const festivals = (await FestivalService.getFestivals()).filter((f) => {
    const { start, end } = festivalDays(f);
    const day = Date.parse(`${date}T00:00:00Z`) / 864e5;
    return start <= day && day <= end;
  });

  const tomorrow = t("panchanga.nextDay");
  const masaKn = `${p.masa.adhika ? ADHIKA.kn + " " : ""}${p.masa.kn}`;
  const masaEn = `${p.masa.adhika ? ADHIKA.en + " " : ""}${p.masa.en}`;

  // the traditional sankalpa line
  const sankalpaKn = `ಶ್ರೀ ${p.samvatsara.kn} ನಾಮ ಸಂವತ್ಸರ, ${p.ayana.kn}, ${p.ritu.kn} ಋತು, ${masaKn} ಮಾಸ, ${p.tithi.paksha.kn}, ${p.tithi.name.kn}, ${p.vara.kn}`;
  const sankalpaEn = `${p.samvatsara.en} samvatsara · ${p.ayana.en} · ${p.ritu.en} ritu · ${masaEn} masa · ${p.tithi.paksha.en} · ${p.tithi.name.en} · ${p.vara.en}`;

  const angas: { label: string; labelKn: string; el: Element; extra?: string }[] = [
    { label: "Tithi", labelKn: "ತಿಥಿ", el: p.tithi, extra: `${p.tithi.paksha.kn} · ${p.tithi.paksha.en}` },
    { label: "Nakshatra", labelKn: "ನಕ್ಷತ್ರ", el: p.nakshatra },
    { label: "Yoga", labelKn: "ಯೋಗ", el: p.yoga },
    { label: "Karana", labelKn: "ಕರಣ", el: p.karana },
  ];

  const shareText = [
    `🪔 ${t("panchanga.title")} — ${knDate(date)} (${place.name.kn})`,
    sankalpaKn,
    "",
    `ತಿಥಿ: ${p.tithi.paksha.kn} ${p.tithi.name.kn} (${until(p.tithi.endsAt, date, "ನಾಳೆ")} ವರೆಗೆ)`,
    `ನಕ್ಷತ್ರ: ${p.nakshatra.name.kn} (${until(p.nakshatra.endsAt, date, "ನಾಳೆ")} ವರೆಗೆ)`,
    `ಸೂರ್ಯೋದಯ ${istTime(p.sunrise)} · ಸೂರ್ಯಾಸ್ತ ${istTime(p.sunset)}`,
    `ರಾಹುಕಾಲ ${span(p.rahuKala)}`,
  ].join("\n");

  const q = (d: string) => {
    const params = new URLSearchParams();
    if (place.key === "custom") {
      params.set("lat", String(place.lat));
      params.set("lon", String(place.lon));
    } else if (sp.city) {
      params.set("city", place.key);
    }
    if (d !== today) params.set("date", d);
    const s = params.toString();
    return s ? `/panchanga?${s}` : "/panchanga";
  };

  return (
    <>
      <main className="panchanga-page">
        <section className="page-header">
          <h1>{t("panchanga.title")}</h1>
          <p>{t("panchanga.subtitle")}</p>
        </section>

        <PanchangaControls
          places={PLACES.map((pl) => ({ key: pl.key, name: `${pl.name.kn} · ${pl.name.en}` }))}
          current={place.key}
          labels={{
            city: t("panchanga.city"),
            locate: t("panchanga.useLocation"),
            locating: t("panchanga.locating"),
            locateFailed: t("panchanga.locateFailed"),
          }}
        />

        <nav className="panchanga-days" aria-label={t("panchanga.title")}>
          <Link href={q(addDays(date, -1))} className="panchanga-days__btn" rel="nofollow">‹ {t("panchanga.prev")}</Link>
          {date !== today ? (
            <Link href={q(today)} className="panchanga-days__today">{t("panchanga.today")}</Link>
          ) : (
            <span className="panchanga-days__today is-on">{t("panchanga.today")}</span>
          )}
          <Link href={q(addDays(date, 1))} className="panchanga-days__btn" rel="nofollow">{t("panchanga.next")} ›</Link>
        </nav>

        <article className="panchanga-card" aria-labelledby="panchanga-date">
          <header className="panchanga-card__head">
            <p className="panchanga-card__place">📍 {place.name.kn} · {place.name.en}</p>
            <h2 id="panchanga-date">
              <span lang="kn">{knDate(date)}, {p.vara.kn}</span>
              <small>{longDate(date)}</small>
            </h2>
            <p className="panchanga-card__sankalpa" lang="kn">{sankalpaKn}</p>
            <p className="panchanga-card__sankalpa-en">{sankalpaEn}</p>
            <p className="panchanga-card__shaka">
              ಶಾಲಿವಾಹನ ಶಕ {p.shaka} · Shaka {p.shaka}
            </p>
          </header>

          {festivals.length > 0 && (
            <div className="panchanga-festival">
              {festivals.map((f) => (
                <Link key={f.key + f.from} href="/festivals">
                  🪔 <span lang="kn">{f.name.kn}</span> · {f.name.en}
                </Link>
              ))}
            </div>
          )}

          <div className="panchanga-angas">
            {angas.map(({ label, labelKn, el, extra }) => (
              <div key={label} className="panchanga-anga">
                <span className="panchanga-anga__label">
                  <span lang="kn">{labelKn}</span> · {label}
                </span>
                <strong lang="kn">{el.name.kn}</strong>
                <span className="panchanga-anga__en">{el.name.en}</span>
                {extra && <span className="panchanga-anga__extra">{extra}</span>}
                <span className="panchanga-anga__until">
                  {t("panchanga.until", { time: until(el.endsAt, date, tomorrow) })}
                </span>
                <span className="panchanga-anga__next">
                  {t("panchanga.then")} <span lang="kn">{el.next.kn}</span> · {el.next.en}
                </span>
              </div>
            ))}
            <div className="panchanga-anga">
              <span className="panchanga-anga__label">
                <span lang="kn">ವಾರ</span> · Vara
              </span>
              <strong lang="kn">{p.vara.kn}</strong>
              <span className="panchanga-anga__en">{p.vara.en}</span>
              <span className="panchanga-anga__extra">
                <span lang="kn">ಚಂದ್ರ ರಾಶಿ {p.moonRashi.kn}</span> · Moon in {p.moonRashi.en}
              </span>
              <span className="panchanga-anga__extra">
                <span lang="kn">ಸೂರ್ಯ ರಾಶಿ {p.sunRashi.kn}</span> · Sun in {p.sunRashi.en}
              </span>
            </div>
          </div>

          <div className="panchanga-times">
            <section>
              <h3>☀️ {t("panchanga.sunMoon")}</h3>
              <dl>
                <dt><span lang="kn">ಸೂರ್ಯೋದಯ</span> · Sunrise</dt>
                <dd>{istTime(p.sunrise)}</dd>
                <dt><span lang="kn">ಸೂರ್ಯಾಸ್ತ</span> · Sunset</dt>
                <dd>{istTime(p.sunset)}</dd>
                <dt><span lang="kn">ಚಂದ್ರೋದಯ</span> · Moonrise</dt>
                <dd>{p.moonrise ? istTime(p.moonrise) : "—"}</dd>
                <dt><span lang="kn">ಚಂದ್ರಾಸ್ತ</span> · Moonset</dt>
                <dd>{p.moonset ? istTime(p.moonset) : "—"}</dd>
              </dl>
            </section>
            <section className="panchanga-times--avoid">
              <h3>⚠️ {t("panchanga.avoid")}</h3>
              <dl>
                <dt><span lang="kn">ರಾಹುಕಾಲ</span> · Rahu kala</dt>
                <dd>{span(p.rahuKala)}</dd>
                <dt><span lang="kn">ಯಮಗಂಡ</span> · Yamaganda</dt>
                <dd>{span(p.yamaganda)}</dd>
                <dt><span lang="kn">ಗುಳಿಕ ಕಾಲ</span> · Gulika</dt>
                <dd>{span(p.gulika)}</dd>
              </dl>
            </section>
            <section className="panchanga-times--good">
              <h3>✨ {t("panchanga.good")}</h3>
              <dl>
                <dt><span lang="kn">ಅಭಿಜಿತ್ ಮುಹೂರ್ತ</span> · Abhijit</dt>
                <dd>{p.abhijit ? span(p.abhijit) : t("panchanga.noAbhijit")}</dd>
              </dl>
            </section>
          </div>

          <SharePanchanga text={shareText} label={t("panchanga.share")} />
        </article>

        <p className="panchanga-note">{t("panchanga.note", { city: place.name.en })}</p>

        <div className="panchanga-links">
          <Link href="/festivals">📅 {t("festivals.title")}</Link>
          <Link href="/japa">📿 {t("japa.title")}</Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
