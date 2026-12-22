import Link from "next/link";

import Footer from "../components/layout/Footer";
import GiftClient from "../components/gift/GiftClient";
import { getCustomerSession } from "../lib/auth/getCustomerSession";
import { getT } from "../lib/i18n/server";
import { getAllBooks } from "../lib/services/book-service";
import { GiftService } from "../lib/services/giftService";
import { pageMetadata } from "../lib/seo/pageMetadata";
import { fileUrl } from "../lib/upload/fileUrl";

export const metadata = pageMetadata(
  "Gift a Devotional Book — e-Book Gift Codes for Ceremonies",
  "Give devotional e-books as a return gift at a housewarming, upanayana, wedding or pooja. Buy 1 to 100 gift codes with a QR card for each guest.",
  "/gift"
);

// signed-in state + the visitor's own gift orders
export const dynamic = "force-dynamic";

export default async function GiftPage({
  searchParams,
}: {
  searchParams: Promise<{ book?: string; qty?: string }>;
}) {
  const t = await getT();
  const sp = await searchParams;
  const session = await getCustomerSession();

  const books = (await getAllBooks("all"))
    .map((b) => ({
      id: Number(b.id),
      slug: String(b.slug),
      title: String(b.title ?? ""),
      price: Number(b.discount_price ?? b.price ?? 0),
      cover: fileUrl(b.cover_image),
    }))
    .filter((b) => b.price > 0)
    .sort((a, b) => a.title.localeCompare(b.title));

  const orders = session ? await GiftService.ordersForCustomer(session.customerId) : [];

  return (
    <>
      <main className="gift-page">
        <section className="page-header">
          <h1>{t("gift.title")}</h1>
          <p>{t("gift.subtitle")}</p>
        </section>

        <GiftClient
          books={books}
          initialSlug={sp.book ?? ""}
          initialQty={Number(sp.qty) || 1}
          signedIn={!!session}
        />

        {orders.length > 0 && (
          <section className="gift-card gift-orders" aria-labelledby="gift-orders">
            <h2 id="gift-orders">{t("gift.yourOrders")}</h2>
            <ul>
              {orders.map((o) => (
                <li key={o.id}>
                  <Link href={`/gift/order/${encodeURIComponent(o.order_number)}`}>
                    <strong>{o.book_title}</strong>
                    <span>
                      {t("gift.copies", { n: o.quantity })}
                      {o.payment_status === "PAID"
                        ? ` · ${t("gift.redeemedCount", { n: o.redeemed, total: o.quantity })}`
                        : ` · ${t("gift.unpaid")}`}
                      {" · "}
                      {new Date(o.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="gift-card gift-how">
          <h2>{t("gift.howTitle")}</h2>
          <ol>
            <li>{t("gift.how1")}</li>
            <li>{t("gift.how2")}</li>
            <li>{t("gift.how3")}</li>
          </ol>
          <p>
            {t("gift.haveCode")} <Link href="/redeem">{t("gift.redeemLink")}</Link>
          </p>
        </section>
      </main>
      <Footer />
    </>
  );
}
