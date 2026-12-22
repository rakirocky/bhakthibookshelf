// Parayana vow inside the REAL reader, through the real UI: a throwaway
// customer owns a throwaway 20-page book, saves it offline on the
// Downloads page (real DRM download), takes a 5-day vow on /vows, then
// reads in the reader — banner shows today's pages, the day ticks off at
// the last page, the home page shows it. LOCAL ONLY; deletes everything
// it made (book, file, customer, order, device) at the end.
//
//   PORT=3020 npm run dev   (open via localhost)
//   node --env-file=.env.local scripts/reader-vow-test.mjs

import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import PDFDocument from "pdfkit";
import pg from "pg";

const BASE = process.env.BASE || "http://localhost:3020";
if (!/^(localhost|127\.0\.0\.1)$/.test(process.env.DB_HOST || "")) {
  console.error("Refusing to run: DB_HOST is not local.");
  process.exit(2);
}

let pass = 0, fail = 0;
const check = (name, ok, info = "") => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !info ? "" : `  — ${info}`}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const db = new pg.Pool({
  host: process.env.DB_HOST, port: Number(process.env.DB_PORT), database: process.env.DB_NAME,
  user: process.env.DB_USER, password: process.env.DB_PASSWORD,
});

// --- a 20-page book ---
const PAGES = 20;
const rel = `storage/ebooks/vowtest-${randomUUID()}.pdf`;
const abs = path.join(process.cwd(), rel);
mkdirSync(path.dirname(abs), { recursive: true });
await new Promise((resolve) => {
  const doc = new PDFDocument({ size: "A5" });
  const out = createWriteStream(abs);
  doc.pipe(out);
  for (let i = 1; i <= PAGES; i++) {
    if (i > 1) doc.addPage();
    doc.fontSize(40).text(`Page ${i}`, 100, 200);
  }
  doc.end();
  out.on("finish", resolve);
});
const slug = `vow-test-${Date.now()}`;
const { rows: [book] } = await db.query(
  `INSERT INTO books (title, author, slug, price, published, full_pdf, language, category, description)
   VALUES ('Vow Test Book', '', $1, 10, true, $2, 'English', 'other', 'test') RETURNING id`, [slug, rel]);

// --- a customer who owns it ---
const phone = "90000" + String(Math.floor(Math.random() * 1e5)).padStart(5, "0");
const res = await fetch(BASE + "/api/customer/signup", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ phone, password: "TestPass#123", name: "Vow Test", email: `vow-${phone}@example.invalid` }),
});
const cookie = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
const { rows: [cust] } = await db.query(`SELECT id FROM customers WHERE phone = $1`, [phone]);
const { rows: [order] } = await db.query(
  `INSERT INTO orders (order_number, customer_name, email, mobile, address, city, state, pincode, total_amount, customer_id, payment_status, order_status, payment_method)
   VALUES ($1, 'Vow Test', 'x@example.invalid', $2, '-', 'Bengaluru', 'Karnataka', '560001', 10, $3, 'PENDING', 'PENDING', 'test') RETURNING id`,
  [`VOWTEST-${Date.now()}`, phone, cust.id]);
await db.query(`INSERT INTO order_items (order_id, book_id, book_title, quantity, price, subtotal) VALUES ($1, $2, 'Vow Test Book', 1, 10, 10)`, [order.id, book.id]);
// (marking it PAID gives it a local invoice number — local database only)
await db.query(`UPDATE orders SET payment_status = 'PAID' WHERE id = $1`, [order.id]);

// --- headless Chrome ---
const port = 9600 + Math.floor(Math.random() * 300);
const profile = mkdtempSync(path.join(tmpdir(), "vowtest-"));
const chrome = spawn("google-chrome", ["--headless=new", "--disable-gpu", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let ws;
try {
  let targets;
  for (let i = 0; i < 50; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(200); } }
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const waiting = new Map(); const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (waiting.has(d.id)) { waiting.get(d.id)(d.result ?? { error: d.error }); waiting.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description?.split("\n")[0]);
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
  const go = async (p, wait = 6000) => { await send("Page.navigate", { url: BASE + p }); await sleep(wait); };
  const waitFor = async (expr, ms = 20000) => { for (let i = 0; i < ms / 250; i++) { const v = await ev(expr); if (v) return v; await sleep(250); } return null; };
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 400, height: 800, deviceScaleFactor: 1, mobile: true });
  for (const kv of cookie.split("; ")) {
    const i = kv.indexOf("=");
    await send("Network.setCookie", { name: kv.slice(0, i), value: kv.slice(i + 1), url: BASE });
  }

  // 1. save the book offline from Downloads (real button)
  await go("/downloads", 8000);
  const clicked = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>/Save for offline|ಆಫ್‌ಲೈನ್ ಓದಲು ಉಳಿಸಿ/.test(b.textContent)&&b.offsetParent!==null);if(!b)return false;b.click();return true})()`);
  const saved = clicked && (await waitFor(`(()=>{try{const l=JSON.parse(localStorage.getItem('CapacitorStorage.bbs_library')||'[]');return l.find(b=>b.title==='Vow Test Book')?.downloadId??null}catch{return null}})()`, 30000));
  check("book saved offline from Downloads", !!saved, `clicked=${clicked}`);
  const downloadId = saved;

  // 2. open once so the page count is known, then take a 5-day vow on /vows
  await go(`/reader/${downloadId}`, 7000);
  check("reader opens the book", (await waitFor(`document.querySelector('.reader__nav span')?.innerText.includes('${PAGES}')`)) === true);
  await go(`/vows?book=${downloadId}`, 7000);
  await ev(`(()=>{const sels=document.querySelectorAll('.vows-form select');const set=(el,v)=>{const p=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;p.call(el,v);el.dispatchEvent(new Event('change',{bubbles:true}))};set(sels[1],'5');return true})()`);
  await sleep(300);
  const hint = await ev(`document.querySelector('.vows-form__hint')?.innerText`);
  check("vow form previews 20 pages → 4 a day", /20 pages.*4 pages a day/.test(hint || ""), hint);
  await ev(`document.querySelector('.vows-form button[type=submit]').click()`);
  const active = await waitFor(`document.querySelector('.vow__today')?.innerText`);
  check("vow taken: Day 1 of 5 · pages 1–4", /Day 1 of 5 · today: pages 1–4/.test(active || ""), active);

  // 3. read today's portion in the reader
  const href = await ev(`document.querySelector('.vow .btn-primary')?.getAttribute('href')`);
  check("'Read today's portion' opens the reader at page 1", href === `/reader/${downloadId}?page=1`, href);
  await go(href, 7000);
  const banner = await waitFor(`document.querySelector('.reader__vow')?.innerText`);
  check("reader banner: today read up to page 4", /up to page 4/.test(banner || ""), banner);
  const pageNow = await ev(`document.querySelector('.reader__nav span')?.innerText`);
  check("reader started at page 1 (?page= wins over remembered page)", /^Page 1 of 20|1 \/ 20|1 of 20/.test(pageNow || "") || /\b1\b/.test(pageNow || ""), pageNow);
  // jump straight to the last page via a bookmark-like goTo isn't possible from UI; page forward
  let toast = "";
  for (let i = 0; i < 3; i++) {
    await ev(`[...document.querySelectorAll('.reader__nav button')].pop().click()`);
    await sleep(700);
    toast = (await ev(`document.querySelector('.reader__toast')?.innerText`)) || toast;
  }
  check("reaching page 4 → 'Today's portion is complete'", /portion is complete|ಭಾಗ ಪೂರ್ಣ/.test(toast), toast);
  const banner2 = await ev(`document.querySelector('.reader__vow')?.innerText`);
  check("banner turns to 'done'", /done|ಮುಗಿಯಿತು/.test(banner2 || ""), banner2);

  // 4. home shows it
  await go("/", 8000);
  const home = await waitFor(`document.querySelector('.today-vow')?.innerText`);
  check("home: today's vow card shows the portion done", /Vow Test Book/.test(home || "") && /done/.test(home || ""), home);

  // 5. stored state
  const vows = await ev(`JSON.parse(localStorage.getItem('CapacitorStorage.bbs_vows')||'[]')`);
  check("vow stored: maxPage 4, today ticked", vows[0]?.maxPage === 4 && vows[0]?.doneOn?.length === 1 && vows[0]?.total === PAGES, JSON.stringify(vows[0]));
  check("no JS errors", errors.length === 0, errors[0]);
} catch (e) {
  fail++;
  console.log("FAIL  exception:", e);
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
  await sleep(1500);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  await db.query(`DELETE FROM book_downloads WHERE customer_id = $1`, [cust.id]).catch((e) => console.log("cleanup downloads:", e.message));
  await db.query(`DELETE FROM customer_devices WHERE customer_id = $1`, [cust.id]).catch((e) => console.log("cleanup devices:", e.message));
  await db.query(`DELETE FROM order_items WHERE order_id = $1`, [order.id]);
  await db.query(`DELETE FROM orders WHERE id = $1`, [order.id]);
  await db.query(`DELETE FROM customers WHERE id = $1`, [cust.id]).catch((e) => console.log("cleanup customer:", e.message));
  await db.query(`DELETE FROM books WHERE id = $1`, [book.id]).catch((e) => console.log("cleanup book:", e.message));
  rmSync(abs, { force: true });
  await db.end();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
