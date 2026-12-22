import Link from "next/link";

import Footer from "../components/layout/Footer";
import VowsClient from "../components/vows/VowsClient";
import { getT } from "../lib/i18n/server";
import { pageMetadata } from "../lib/seo/pageMetadata";

export const metadata = pageMetadata(
  "Parayana Vow — Read a Sacred Book in 7, 9 or 41 Days",
  "Take a parayana sankalpa: read a devotional book in a set number of days — Saptaha, Navaratri or a Mandala — with today's pages shown each day.",
  "/vows"
);

export default async function VowsPage() {
  const t = await getT();
  return (
    <>
      <main className="vows-page">
        <section className="page-header">
          <h1>{t("vows.title")}</h1>
          <p>{t("vows.subtitle")}</p>
        </section>
        <VowsClient />
        <div className="panchanga-links">
          <Link href="/japa">📿 {t("japa.title")}</Link>
          <Link href="/panchanga">🗓️ {t("panchanga.title")}</Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
