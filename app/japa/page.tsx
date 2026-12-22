import Link from "next/link";

import Footer from "../components/layout/Footer";
import JapaCounter from "../components/japa/JapaCounter";
import { getT } from "../lib/i18n/server";
import { pageMetadata } from "../lib/seo/pageMetadata";

export const metadata = pageMetadata(
  "Japa Counter — Count Your Mantra, 108 Beads a Mala",
  "A free online japa mala counter: tap to count Om Namah Shivaya, Sri Rama Jaya Rama, Hare Krishna or your own mantra, 108 beads a mala, with a daily target and streak.",
  "/japa"
);

export default async function JapaPage() {
  const t = await getT();
  return (
    <>
      <main className="japa-page">
        <section className="page-header">
          <h1>{t("japa.title")}</h1>
          <p>{t("japa.subtitle")}</p>
        </section>
        <JapaCounter />
        <div className="panchanga-links">
          <Link href="/panchanga">🗓️ {t("panchanga.title")}</Link>
          <Link href="/vows">🪔 {t("vows.title")}</Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
