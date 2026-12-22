import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";

import Footer from "../../../components/layout/Footer";
import GiftCards from "../../../components/gift/GiftCards";
import { getCustomerSession } from "../../../lib/auth/getCustomerSession";
import { getT } from "../../../lib/i18n/server";
import { SITE_URL } from "../../../lib/seo/siteUrl";
import { GiftService } from "../../../lib/services/giftService";
import { fileUrl } from "../../../lib/upload/fileUrl";

export const metadata = {
  title: "Your gift codes | Bhakthi Bookshelf",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

export default async function GiftOrderPage({ params }: { params: Promise<{ orderNumber: string }> }) {
  const { orderNumber } = await params;
  const session = await getCustomerSession();
  if (!session) {
    redirect(`/account/login?from=${encodeURIComponent(`/gift/order/${orderNumber}`)}`);
  }

  const order = await GiftService.orderForCustomer(orderNumber, session.customerId);
  if (!order) notFound();

  const t = await getT();
  const paid = order.payment_status === "PAID";
  if (paid) {
    // normally made at payment; this catches an admin "mark paid" or a hiccup
    await GiftService.ensureCodes(order.id);
  }
  const codes = paid ? await GiftService.codesForOrder(order.id) : [];

  const cards = await Promise.all(
    codes.map(async (c) => {
      const url = `${SITE_URL}/redeem?code=${encodeURIComponent(c.code)}`;
      const qr = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#7c2d12", light: "#ffffff" } });
      return {
        code: c.code,
        url,
        qr,
        redeemedAt: c.redeemed_at ? new Date(c.redeemed_at).toISOString() : null,
        redeemedBy: c.redeemed_by_name,
      };
    })
  );

  return (
    <>
      <main className="gift-page gift-order-page">
        <section className="page-header gift-noprint">
          <h1>{t("gift.codesTitle")}</h1>
          <p>
            {order.book_title} × {order.quantity} · {t("gift.order")} {order.order_number}
          </p>
        </section>

        {!paid ? (
          <section className="gift-card gift-noprint">
            <p className="gift-pending">{t("gift.pending")}</p>
            <div className="vow__actions" style={{ justifyContent: "center" }}>
              <Link className="btn btn-primary" href={`/gift/order/${encodeURIComponent(order.order_number)}`}>
                {t("gift.refresh")}
              </Link>
              <Link className="btn btn-secondary" href="/contact">
                {t("nav.contact")}
              </Link>
            </div>
          </section>
        ) : (
          <GiftCards
            cards={cards}
            book={{ title: order.book_title, cover: fileUrl(order.cover_image) }}
            occasion={order.gift_occasion}
            from={order.gift_from}
            message={order.gift_message}
          />
        )}

        <p className="panchanga-note gift-noprint">
          <Link href="/gift">‹ {t("gift.title")}</Link>
        </p>
      </main>
      <div className="gift-noprint">
        <Footer />
      </div>
    </>
  );
}
