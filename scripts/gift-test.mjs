// Gift a book (migration 038), end to end against a running dev server
// with Razorpay TEST keys: buy gift codes, pay (test signature), codes
// appear, the buyer does NOT get the book, recipients redeem, all the
// refusals, and ownership afterwards. LOCAL DATABASE ONLY; makes three
// throwaway customers (phones 90000xxxxx, @example.invalid) and deletes
// them and their orders at the end.
//
//   PORT=3020 npm run dev   (in another terminal; open via localhost)
//   node --env-file=.env.local scripts/gift-test.mjs

import { createHmac } from "node:crypto";
import pg from "pg";

const BASE = process.env.BASE || "http://localhost:3020";

if (!/^(localhost|127\.0\.0\.1)$/.test(process.env.DB_HOST || "")) {
  console.error("Refusing to run: DB_HOST is not local.");
  process.exit(2);
}
if (!String(process.env.RAZORPAY_KEY_ID || "").startsWith("rzp_test")) {
  console.error("Refusing to run: Razorpay keys are not TEST keys.");
  process.exit(2);
}

let pass = 0, fail = 0;
const check = (name, ok, info = "") => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !info ? "" : `  — ${info}`}`);
};

const db = new pg.Pool({
  host: process.env.DB_HOST, port: Number(process.env.DB_PORT), database: process.env.DB_NAME,
  user: process.env.DB_USER, password: process.env.DB_PASSWORD,
});
const customers = [];

async function signup(tag) {
  const phone = "90000" + String(Math.floor(Math.random() * 1e5)).padStart(5, "0");
  const res = await fetch(BASE + "/api/customer/signup", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, password: "TestPass#123", name: `Gift Test ${tag}`, email: `gift-${tag}-${phone}@example.invalid` }),
  });
  const cookie = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const { rows } = await db.query(`SELECT id FROM customers WHERE phone = $1`, [phone]);
  const c = { tag, phone, cookie, id: rows[0]?.id };
  customers.push(c);
  return c;
}

const api = (c, path, body) =>
  fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(c ? { Cookie: c.cookie } : {}), "X-Real-IP": `10.9.${c?.tag?.charCodeAt(0) ?? 0}.1` },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => ({})) }));

const page = (c, path) =>
  fetch(BASE + path, { headers: c ? { Cookie: c.cookie } : {}, redirect: "manual" }).then(async (r) => ({ status: r.status, html: await r.text(), location: r.headers.get("location") }));

const billing = (name) => ({
  customer_name: name, email: "buyer@example.invalid", mobile: "9000000000",
  address: "1 Test Street", city: "Bengaluru", state: "Karnataka", pincode: "560001", country: "India",
});

async function pay(c, orderResp) {
  const { orderId, razorpayOrderId } = orderResp.data;
  const paymentId = "pay_TEST" + Math.random().toString(36).slice(2, 12);
  const sig = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(`${razorpayOrderId}|${paymentId}`).digest("hex");
  return api(c, "/api/orders/verify-payment", { orderId, razorpay_order_id: razorpayOrderId, razorpay_payment_id: paymentId, razorpay_signature: sig });
}

const owns = async (c, title) => (await page(c, "/downloads")).html.includes(title);

try {
  const A = await signup("a"); // buyer
  const B = await signup("b"); // recipient
  const C = await signup("c"); // someone else
  check("three test customers", A.id && B.id && C.id && A.cookie && B.cookie && C.cookie);

  const { rows: [book] } = await db.query(
    `SELECT id, slug, title, COALESCE(discount_price, price)::numeric AS price FROM books
      WHERE published AND COALESCE(discount_price, price) > 0 ORDER BY id LIMIT 1`);
  const price = Number(book.price);
  const titleHtml = book.title.replace(/&/g, "&amp;").replace(/'/g, "&#x27;").replace(/"/g, "&quot;");

  // --- validation ---
  const bad = async (gift, items = [{ book_id: book.id, quantity: 1, price: 0 }]) =>
    (await api(A, "/api/orders", { ...billing("A"), items, gift })).data;
  check("quantity 0 refused", !(await bad({ quantity: 0 })).success);
  check("quantity 101 refused", !(await bad({ quantity: 101 })).success);
  check("quantity 2.5 refused", !(await bad({ quantity: 2.5 })).success);
  const { rows: [book2] } = await db.query(`SELECT id FROM books WHERE published AND id <> $1 ORDER BY id LIMIT 1`, [book.id]);
  check("two books in one gift order refused", !(await bad({ quantity: 2 }, [{ book_id: book.id, quantity: 1, price: 0 }, { book_id: book2.id, quantity: 1, price: 0 }])).success);
  check("signed-out gift order refused", (await api(null, "/api/orders", { ...billing("x"), items: [{ book_id: book.id, quantity: 1, price: 0 }], gift: { quantity: 1 } })).status === 401);

  // --- buy 3 gift codes, price from the server ---
  const o = await api(A, "/api/orders", {
    ...billing("Gift Test a"), total_amount: 1,
    items: [{ book_id: book.id, quantity: 3, price: 1 }],
    gift: { quantity: 3, occasion: "Housewarming (Gruhapravesha)", from: "  The  Test   Family ", message: "With blessings" },
  });
  check("gift order created with a Razorpay order", o.data.success && o.data.razorpayOrderId, JSON.stringify(o.data));
  check("charged 3 × price (browser price ignored)", o.data.amount === Math.round(price * 3 * 100), `${o.data.amount} vs ${price * 3 * 100}`);
  const { rows: [row] } = await db.query(`SELECT is_gift, gift_from, gift_occasion, total_amount, payment_status FROM orders WHERE id = $1`, [o.data.orderId]);
  check("order flagged gift, details cleaned", row.is_gift && row.gift_from === "The Test Family" && row.gift_occasion.startsWith("Housewarming") && Number(row.total_amount) === price * 3, JSON.stringify(row));

  // before payment: no codes, page says pending
  check("no codes before payment", (await db.query(`SELECT 1 FROM gift_codes WHERE order_id = $1`, [o.data.orderId])).rowCount === 0);
  const pend = await page(A, `/gift/order/${o.data.orderNumber}`);
  check("codes page shows payment pending", pend.status === 200 && pend.html.includes("haven&#x27;t received the payment"), String(pend.status));

  // pay
  const v = await pay(A, o);
  check("payment verified", v.data.success, JSON.stringify(v.data));
  await new Promise((r) => setTimeout(r, 500));
  const { rows: codes } = await db.query(`SELECT code FROM gift_codes WHERE order_id = $1 ORDER BY id`, [o.data.orderId]);
  check("3 codes made at payment", codes.length === 3 && codes.every((c) => /^BB-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/.test(c.code)), JSON.stringify(codes));
  const { rows: [inv] } = await db.query(`SELECT invoice_no FROM orders WHERE id = $1`, [o.data.orderId]);
  check("gift order gets a GST invoice number", inv.invoice_no > 0);
  check("buyer does NOT get the book in their library", !(await owns(A, titleHtml)));

  // codes page
  const cp = await page(A, `/gift/order/${o.data.orderNumber}`);
  check("buyer sees all 3 codes with QR codes", cp.status === 200 && codes.every((c) => cp.html.includes(c.code)) && (cp.html.match(/<svg/g) || []).length >= 3);
  // ensureCodes again (page view) must not add more
  check("viewing again adds no codes", (await db.query(`SELECT 1 FROM gift_codes WHERE order_id = $1`, [o.data.orderId])).rowCount === 3);
  check("someone else can't see the codes page", (await page(B, `/gift/order/${o.data.orderNumber}`)).status === 404);
  const so = await page(null, `/gift/order/${o.data.orderNumber}`);
  check("signed-out → sign-in redirect", [303, 307, 308].includes(so.status) || so.html.includes("/account/login"), String(so.status));

  // redeem preview (no sign-in needed)
  const pv = await page(null, `/redeem?code=${codes[0].code}`);
  check("redeem page previews the gift", pv.status === 200 && pv.html.includes(titleHtml) && pv.html.includes("The Test Family"));

  // --- redeem ---
  const r1 = await api(B, "/api/gift/redeem", { code: codes[0].code.toLowerCase().replace(/-/g, " ") });
  check("B redeems code 1 (typed lowercase with spaces)", r1.data.success && r1.data.book?.slug === book.slug, JSON.stringify(r1.data));
  check("book now in B's library", await owns(B, titleHtml));
  const r1b = await api(B, "/api/gift/redeem", { code: codes[0].code });
  check("same code again by B → own_code_used", r1b.data.reason === "own_code_used");
  const r2 = await api(B, "/api/gift/redeem", { code: codes[1].code });
  check("B redeeming a 2nd copy → already_owned, code stays unused", r2.data.reason === "already_owned" &&
    (await db.query(`SELECT redeemed_by FROM gift_codes WHERE code = $1`, [codes[1].code])).rows[0].redeemed_by === null);
  const r3 = await api(C, "/api/gift/redeem", { code: codes[0].code });
  check("C using B's code → used", r3.data.reason === "used");
  check("C doesn't get the book", !(await owns(C, titleHtml)));
  const r4 = await api(C, "/api/gift/redeem", { code: "BB-2222-2222" });
  check("unknown code → invalid", r4.data.reason === "invalid");
  const r5 = await api(C, "/api/gift/redeem", { code: "hello" });
  check("malformed code → invalid", r5.data.reason === "invalid");
  const r6 = await api(null, "/api/gift/redeem", { code: codes[1].code });
  check("signed-out redeem → 401", r6.status === 401);
  const r7 = await api(C, "/api/gift/redeem", { code: codes[1].code });
  check("C redeems code 2", r7.data.success && (await owns(C, titleHtml)));
  const r8 = await api(A, "/api/gift/redeem", { code: codes[2].code });
  check("buyer can keep a copy (redeems code 3)", r8.data.success && (await owns(A, titleHtml)));

  // a normal purchase of a book you received as a gift is refused like any owned book
  const again = await api(B, "/api/orders", { ...billing("B"), items: [{ book_id: book.id, quantity: 1, price: 0 }] });
  check("buying a book you got as a gift → 'already own'", !again.data.success && /already own/i.test(again.data.message || ""), JSON.stringify(again.data));
  // but buying it as a gift again is fine
  const g2 = await api(B, "/api/orders", { ...billing("B"), items: [{ book_id: book.id, quantity: 1, price: 0 }], gift: { quantity: 1 } });
  check("gifting a book you own is allowed", g2.data.success);

  // codes page reflects use
  const cp2 = await page(A, `/gift/order/${o.data.orderNumber}`);
  check("codes page shows 3 of 3 used", cp2.html.includes("3 of 3 codes used") || cp2.html.includes("3<!-- --> of <!-- -->3"));

  // unpaid gift order's codes don't exist / can't be used; admin "mark paid" path makes them on view
  await db.query(`UPDATE orders SET payment_status = 'PAID' WHERE id = $1`, [g2.data.orderId]);
  const cp3 = await page(B, `/gift/order/${g2.data.orderNumber}`);
  const { rows: c3 } = await db.query(`SELECT code FROM gift_codes WHERE order_id = $1`, [g2.data.orderId]);
  check("order marked PAID outside verify → code made on page view", cp3.status === 200 && c3.length === 1);
  // refund/unpaid later: a redeemed code stops granting access
  await db.query(`UPDATE orders SET payment_status = 'PENDING' WHERE id = $1`, [g2.data.orderId]);
  const r9 = await api(C, "/api/gift/redeem", { code: c3[0].code });
  check("code of an unpaid order → unpaid", r9.data.reason === "unpaid", JSON.stringify(r9.data));
  await db.query(`UPDATE orders SET payment_status = 'PENDING' WHERE id = $1`, [o.data.orderId]);
  check("gift order un-paid → recipients lose access", !(await owns(B, titleHtml)));
  await db.query(`UPDATE orders SET payment_status = 'PAID' WHERE id = $1`, [o.data.orderId]);
  check("…and get it back when paid again", await owns(B, titleHtml));

  // gift pages render
  check("/gift renders (signed out)", (await page(null, `/gift?book=${book.slug}`)).status === 200);
  const gp = await page(A, "/gift");
  check("/gift lists the buyer's gift orders", gp.status === 200 && gp.html.includes(o.data.orderNumber));

  // rate limit: 10 tries / 10 min per account
  let limited = false;
  for (let i = 0; i < 12; i++) {
    const r = await api(C, "/api/gift/redeem", { code: "BB-3333-333" + "23456789"[i % 8] });
    if (r.status === 429) { limited = true; break; }
  }
  check("guessing codes is rate-limited", limited);
} catch (e) {
  fail++;
  console.log("FAIL  exception:", e);
} finally {
  const ids = customers.map((c) => c.id).filter(Boolean);
  if (ids.length) {
    await db.query(`DELETE FROM gift_codes WHERE order_id IN (SELECT id FROM orders WHERE customer_id = ANY($1))`, [ids]);
    await db.query(`DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE customer_id = ANY($1))`, [ids]);
    await db.query(`DELETE FROM orders WHERE customer_id = ANY($1)`, [ids]);
    await db.query(`DELETE FROM customers WHERE id = ANY($1)`, [ids]).catch((e) => console.log("cleanup customers:", e.message));
  }
  await db.end();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
