import { notFound } from "next/navigation";

import OrderStatusForm from "@/app/components/admin/OrderStatusForm";
import StatusBadge from "@/app/components/admin/StatusBadge";
import EmailInvoiceButton from "@/app/components/admin/EmailInvoiceButton";
import { OrderService } from "@/app/lib/services/orderService";
import { formatInvoiceNumber } from "@/app/lib/invoiceNumber";
import { GiftService } from "@/app/lib/services/giftService";

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const order = await OrderService.getOrderDetail(
    Number(id)
  );

  if (!order) {
    notFound();
  }

  // Gift orders (migration 038): the codes and who has used them
  if (order.is_gift && order.payment_status === "PAID") {
    await GiftService.ensureCodes(order.id);
  }
  const giftCodes = order.is_gift ? await GiftService.codesForOrder(order.id) : [];

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ marginBottom: 6 }}>
            Order {order.order_number}
            {order.is_gift && " 🎁 Gift"}
          </h1>

          <div
            style={{
              fontWeight: 600,
              color: "var(--color-text-secondary)",
            }}
          >
            Invoice #:{" "}
            {formatInvoiceNumber(
              "EB",
              order.invoice_no,
              order.invoiced_at
            ) ?? "not issued yet (payment pending)"}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <a
            href={`/api/admin/orders/${order.id}/invoice`}
            className="btn btn-outline"
            style={{
              textDecoration: "none",
              fontSize: 14,
            }}
          >
            📄 Download Invoice
          </a>

          <EmailInvoiceButton orderId={order.id} />
        </div>
      </div>

      <p
        style={{
          color: "var(--color-text-secondary)",
          marginBottom: 30,
        }}
      >
        Placed on{" "}
        {new Date(order.created_at).toLocaleString(
          "en-IN"
        )}
      </p>

      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit, minmax(280px, 1fr))",
          gap: 30,
          marginBottom: 30,
        }}
      >
        <div
          style={{
            background: "var(--color-white)",
            border: "1px solid var(--color-border)",
            borderRadius: 12,
            padding: 25,
          }}
        >
          <h2 style={{ marginTop: 0 }}>Customer</h2>

          <p style={{ margin: "4px 0" }}>
            {order.customer_name}
          </p>

          <p style={{ margin: "4px 0" }}>
            {order.email}
          </p>

          <p style={{ margin: "4px 0" }}>
            Phone: {order.mobile}
          </p>

          <p style={{ margin: "4px 0" }}>
            {order.address}, {order.city}, {order.state} -{" "}
            {order.pincode}, {order.country}
          </p>

          {order.gst_number && (
            <p style={{ margin: "4px 0" }}>
              GST: {order.gst_number}
            </p>
          )}

          <p
            style={{
              margin: "16px 0 0",
              paddingTop: 14,
              borderTop: "1px solid #f0f0f0",
              fontSize: 13,
              color: "var(--color-text-secondary)",
            }}
          >
            Referred by:{" "}
            {order.promoter_name ? (
              <strong style={{ color: "var(--color-navy)" }}>
                {order.promoter_name} ({order.promoter_code})
              </strong>
            ) : (
              <span style={{ color: "var(--color-text-faint)" }}>
                Direct (no promoter)
              </span>
            )}
          </p>
        </div>

        <div
          style={{
            background: "var(--color-white)",
            border: "1px solid var(--color-border)",
            borderRadius: 12,
            padding: 25,
          }}
        >
          <h2 style={{ marginTop: 0 }}>Status</h2>

          <div
            style={{
              display: "flex",
              gap: 10,
              marginBottom: 20,
            }}
          >
            <StatusBadge status={order.order_status} />
            <StatusBadge status={order.payment_status} />
          </div>

          <OrderStatusForm
            orderId={order.id}
            currentOrderStatus={order.order_status}
            currentPaymentStatus={order.payment_status}
          />
        </div>
      </div>

      <div
        style={{
          background: "var(--color-white)",
          border: "1px solid var(--color-border)",
          borderRadius: 12,
          padding: 25,
        }}
      >
        <h2 style={{ marginTop: 0 }}>Items</h2>

        <div style={{ overflowX: "auto" }}>

        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            minWidth: 480,
          }}
        >
          <thead>
            <tr
              style={{
                background: "var(--color-bg-subtle)",
              }}
            >
              <th align="left" style={{ padding: 10 }}>
                Book
              </th>

              <th align="center">Qty</th>

              <th align="right">Price</th>

              <th align="right">Subtotal</th>
            </tr>
          </thead>

          <tbody>
            {order.items.map((item: any) => (
              <tr
                key={item.id}
                style={{
                  borderBottom: "1px solid var(--color-border)",
                }}
              >
                <td style={{ padding: 10 }}>
                  {item.book_title}
                </td>

                <td align="center">
                  {item.quantity}
                </td>

                <td align="right">₹{item.price}</td>

                <td align="right">
                  ₹{item.subtotal}
                </td>
              </tr>
            ))}
          </tbody>

          <tfoot>
            <tr>
              <td
                colSpan={3}
                align="right"
                style={{
                  padding: 10,
                  fontWeight: 600,
                }}
              >
                Total
              </td>

              <td
                align="right"
                style={{
                  fontWeight: 600,
                }}
              >
                ₹{order.total_amount}
              </td>
            </tr>
          </tfoot>
        </table>

        </div>
      </div>

      {order.is_gift && (
        <div
          style={{
            marginTop: 20,
            background: "var(--color-white)",
            border: "1px solid var(--color-border)",
            borderRadius: 12,
            padding: 25,
          }}
        >
          <h2 style={{ marginTop: 0 }}>
            Gift codes ({giftCodes.filter((c) => c.redeemed_at).length} of {giftCodes.length} used)
          </h2>
          <p style={{ color: "var(--color-text-secondary)", marginTop: 0 }}>
            {[order.gift_occasion, order.gift_from && `from ${order.gift_from}`].filter(Boolean).join(" · ") || "—"}
            {order.gift_message && <><br />“{order.gift_message}”</>}
            <br />
            Bought as a gift: the buyer does not get the book themselves. Codes are made once the order is PAID.
          </p>
          {giftCodes.length > 0 && (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 420 }}>
                <thead>
                  <tr style={{ background: "var(--color-bg-subtle)" }}>
                    <th align="left" style={{ padding: 10 }}>Code</th>
                    <th align="left">Used by</th>
                    <th align="left">When</th>
                  </tr>
                </thead>
                <tbody>
                  {giftCodes.map((c) => (
                    <tr key={c.code} style={{ borderBottom: "1px solid var(--color-border)" }}>
                      <td style={{ padding: 10, fontFamily: "monospace", fontWeight: 700 }}>{c.code}</td>
                      <td>{c.redeemed_at ? c.redeemed_by_name ?? "(deleted account)" : "—"}</td>
                      <td>
                        {c.redeemed_at
                          ? new Date(c.redeemed_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
                          : "not used yet"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
