import Footer from "../components/layout/Footer";
import RedeemClient from "../components/gift/RedeemClient";
import { getCustomerSession } from "../lib/auth/getCustomerSession";
import { getT } from "../lib/i18n/server";
import { GiftService, normaliseGiftCode } from "../lib/services/giftService";
import { pageMetadata } from "../lib/seo/pageMetadata";
import { fileUrl } from "../lib/upload/fileUrl";

export const metadata = {
  ...pageMetadata(
    "Redeem a Gift Code",
    "Received a Bhakthi Bookshelf gift code? Enter it here to add the book to your library.",
    "/redeem"
  ),
  robots: { index: false },
};

export const dynamic = "force-dynamic";

export default async function RedeemPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const t = await getT();
  const { code: raw } = await searchParams;
  const session = await getCustomerSession();
  const code = raw ? normaliseGiftCode(raw) : null;

  // what the code is for — shown before sign-in so the person knows what they got
  const found = code ? await GiftService.lookup(code) : null;
  const preview =
    found && found.payment_status === "PAID" && found.title
      ? {
          title: found.title,
          cover: fileUrl(found.cover_image),
          from: found.gift_from,
          occasion: found.gift_occasion,
          message: found.gift_message,
          used: !!found.redeemed_at,
          mine: !!found.redeemed_at && !!session && Number(found.redeemed_by) === session.customerId,
          slug: found.slug,
        }
      : null;

  return (
    <>
      <main className="gift-page">
        <section className="page-header">
          <h1>{t("redeem.title")}</h1>
          <p>{t("redeem.subtitle")}</p>
        </section>
        <RedeemClient
          initialCode={code ?? raw ?? ""}
          signedIn={!!session}
          preview={preview}
          badCode={!!raw && !preview}
        />
      </main>
      <Footer />
    </>
  );
}
