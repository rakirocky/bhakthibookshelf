import Link from "next/link";
import { cookies } from "next/headers";

import { getT } from "../../lib/i18n/server";
import { CITY_COOKIE } from "../../lib/panchanga/constants";
import { findPlace, istTime, istToday, panchangaFor } from "../../lib/panchanga/panchanga";

/**
 * Home page strip: today's tithi + nakshatra + Rahu kala for the
 * visitor's city (cookie from /panchanga, default Bengaluru), linking to
 * the full panchanga. Renders nothing if the calculation ever fails.
 */
export default async function HomePanchanga() {
  const t = await getT();
  const place = findPlace((await cookies()).get(CITY_COOKIE)?.value);
  let p;
  try {
    p = panchangaFor(istToday(), place);
  } catch (e) {
    console.error("[home-panchanga]", e);
    return null;
  }

  return (
    <section className="home-panchanga" aria-label={t("panchanga.title")}>
      <Link href="/panchanga" className="home-panchanga__card">
        <span className="home-panchanga__label">🗓️ {t("panchanga.title")} · {place.name.en}</span>
        <span className="home-panchanga__main">
          <strong lang="kn">
            {p.masa.kn} {p.tithi.paksha.kn} {p.tithi.name.kn} · {p.nakshatra.name.kn}
          </strong>
          <span>
            {p.masa.en} {p.tithi.paksha.en} {p.tithi.name.en} · {p.nakshatra.name.en} · {p.vara.en}
          </span>
        </span>
        <span className="home-panchanga__rahu">
          {t("panchanga.rahu")} {istTime(p.rahuKala.start)}–{istTime(p.rahuKala.end)}
        </span>
        <span className="home-panchanga__cta">{t("panchanga.cardLink")}</span>
      </Link>
    </section>
  );
}
