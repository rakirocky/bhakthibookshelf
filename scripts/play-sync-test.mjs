// Admin book changes → Google Play products, against a FAKE Google that
// remembers its catalogue. Starts its own `next dev` (PORT, default 3997) and
// uses the real admin routes. LOCAL DATABASE ONLY: adds one throwaway book
// and deletes it. Never talks to the real Google or prod.
//
//   node --env-file=.env.local scripts/play-sync-test.mjs

import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { generateKeyPairSync } from "node:crypto";
import { SignJWT } from "jose";
import pg from "pg";

const PORT = Number(process.env.PORT_TEST || 3997);
const FAKE_PORT = 4998;
const BASE = `http://127.0.0.1:${PORT}`;
const FAKE = `http://127.0.0.1:${FAKE_PORT}`;
const PKG = "com.bhakthibookshelf.app";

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

/* ---------- fake Google ---------- */

const catalogue = new Map();
const writes = []; // every change the app sends
let broken = false; // Google down
let rejectId = ""; // one product Google refuses
const sa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const A = `/androidpublisher/v3/applications/${PKG}/`;

const fake = createServer(async (req, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  const send = (code, obj) => {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(obj ? JSON.stringify(obj) : undefined);
  };
  if (req.url === "/token") return send(200, { access_token: "fake", expires_in: 3600 });
  if (req.headers.authorization !== "Bearer fake") return send(401, { error: "auth" });
  if (broken) return send(503, { error: "down" });
  const url = new URL(req.url, FAKE);
  const body = raw ? JSON.parse(raw) : null;

  if (req.method === "GET" && url.pathname === A + "oneTimeProducts") {
    if (!catalogue.size) return send(204);
    // two pages, to prove paging is followed
    const all = [...catalogue.values()], half = Math.ceil(all.length / 2);
    return url.searchParams.get("pageToken")
      ? send(200, { oneTimeProducts: all.slice(half) })
      : send(200, { oneTimeProducts: all.slice(0, half), nextPageToken: "p2" });
  }
  const m = url.pathname.startsWith(A) && /^onetimeproducts\/([a-z0-9_]+)$/.exec(url.pathname.slice(A.length));
  if (req.method === "PATCH" && m) {
    const q = url.searchParams;
    if (!q.get("regionsVersion.version") || !q.get("updateMask")) return send(400, { error: "params" });
    if (m[1] === rejectId) return send(400, { error: "refused" });
    if (body.listings[0].title.length > 55) return send(400, { error: "title" });
    const old = catalogue.get(m[1]);
    if (!old && q.get("allowMissing") !== "true") return send(404, {});
    for (const o of body.purchaseOptions) {
      o.state = old?.purchaseOptions[0].state ?? "DRAFT"; // state can't be set by patch
    }
    catalogue.set(m[1], body);
    writes.push(["patch", m[1]]);
    return send(200, body);
  }
  if (req.method === "POST" && url.pathname === A + "oneTimeProducts/-/purchaseOptions:batchUpdateStates") {
    if (!body.requests.length || body.requests.length > 100) return send(400, { error: "batch size" });
    for (const r of body.requests) {
      const on = r.activatePurchaseOptionRequest, x = on ?? r.deactivatePurchaseOptionRequest;
      const p = catalogue.get(x?.productId);
      if (!p || x.purchaseOptionId !== "buy" || x.packageName !== PKG) return send(400, { error: "bad state request" });
      p.purchaseOptions[0].state = on ? "ACTIVE" : "INACTIVE";
      writes.push([on ? "activate" : "deactivate", x.productId]);
    }
    return send(200, {});
  }
  return send(404, { error: "nf " + req.method + req.url });
});
await new Promise((r) => fake.listen(FAKE_PORT, "127.0.0.1", r));

const state = (id) => catalogue.get(id)?.purchaseOptions[0].state;
const rupees = (id) => {
  const p = catalogue.get(id)?.purchaseOptions[0].regionalPricingAndAvailabilityConfigs[0].price;
  return p && Number(p.units) + (p.nanos ?? 0) / 1e9;
};
const until = async (fn, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) { if (fn()) return true; await sleep(100); }
  return false;
};

/* ---------- app ---------- */

const db = new pg.Pool({
  host: process.env.DB_HOST, port: Number(process.env.DB_PORT), database: process.env.DB_NAME,
  user: process.env.DB_USER, password: process.env.DB_PASSWORD,
});
const jwt = await new SignJWT({ adminId: 1, phone: "0", name: "Sync test" })
  .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("1h")
  .sign(new TextEncoder().encode(process.env.ADMIN_SESSION_SECRET));
const cookie = `admin_session=${jwt}`;

let next, log = "";
async function start(activate) {
  next = spawn("node_modules/.bin/next", ["dev", "-p", String(PORT)], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      GOOGLE_PLAY_SERVICE_ACCOUNT_FILE: "",
      GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({
        client_email: "t@fake", private_key: sa.privateKey.export({ type: "pkcs8", format: "pem" }),
      }),
      GOOGLE_PLAY_API_BASE: `${FAKE}/androidpublisher/v3`,
      GOOGLE_OAUTH_TOKEN_URL: `${FAKE}/token`,
      GOOGLE_PLAY_SYNC_ACTIVATE: activate ? "1" : "",
    },
  });
  next.stdout.on("data", (d) => (log += d));
  next.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 90; i++) {
    try { await fetch(BASE + "/api/store/google/products"); return; } catch { await sleep(1000); }
  }
  throw new Error("next dev did not start");
}
const stop = async () => {
  if (!next || next.exitCode !== null) return;
  const gone = new Promise((r) => next.once("exit", r));
  next.kill("SIGTERM");
  await gone;
  await sleep(1500);
};
const api = async (method, path, body, auth = true) => {
  const r = await fetch(BASE + path, {
    method, headers: { "Content-Type": "application/json", ...(auth ? { Cookie: cookie } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const SYNC = "/api/admin/books/play-sync";
const bookForm = (x = {}) => ({
  title: "PLAY SYNC TEST " + "x".repeat(60), author: "", description: "", price: 49, cover_image: "", sample_pdf: "",
  full_pdf: "", featured: false, published: true, language: "English", category: null, ...x,
});

let bookId;
try {
  const { rows: pub } = await db.query("SELECT id FROM books WHERE published");
  const total = pub.length;
  const some = `book_${pub[0].id}`;

  console.log("\n-- sales OFF (today) --");
  await start(false);
  const anon = await api("POST", SYNC, null, false);
  check("sync needs an admin login", anon.status === 401, `got ${anon.status}`);
  const s0 = await api("GET", SYNC);
  check("status on an empty Play: everything pending, nothing sent", s0.data.pending === total && writes.length === 0, JSON.stringify(s0));
  const r0 = await api("POST", SYNC);
  check("first sync creates every published book", r0.data.created === total && catalogue.size === total && r0.data.errors.length === 0, JSON.stringify(r0));
  check("all stay DRAFT — nothing on sale", [...catalogue.keys()].every((k) => state(k) === "DRAFT") && !writes.some((w) => w[0] === "activate"));
  writes.length = 0;
  const r1 = await api("POST", SYNC);
  check("second sync changes nothing", writes.length === 0 && r1.data.created + r1.data.updated === 0, JSON.stringify(r1));

  catalogue.set("plan_1", { productId: "plan_1", listings: [], purchaseOptions: [{ purchaseOptionId: "buy", state: "ACTIVE" }] });
  const made = await api("POST", "/api/admin/books", bookForm());
  bookId = Number(made.data.id);
  const pid = `book_${bookId}`;
  check("Add Book → product appears by itself as DRAFT at ₹49", made.status === 200 && (await until(() => catalogue.has(pid))) && state(pid) === "DRAFT" && rupees(pid) === 49, JSON.stringify(made));
  check("long title cut to Play's limit", catalogue.get(pid)?.listings[0].title.length <= 55);
  const full = { ...made.data };
  const edit = (x) => api("PUT", `/api/admin/books/${bookId}`, Object.assign(full, x));
  await edit({ price: 59.5 });
  check("price change → Play price ₹59.50", await until(() => rupees(pid) === 59.5), `is ${rupees(pid)}`);
  await edit({ title: "ಕನ್ನಡ ಪುಸ್ತಕ" });
  check("title change (Kannada) → Play title", await until(() => catalogue.get(pid).listings[0].title === "ಕನ್ನಡ ಪುಸ್ತಕ"));

  console.log("\n-- Google down --");
  broken = true;
  const t0 = Date.now();
  const down = await edit({ price: 70 });
  check("book still saves while Google is down", down.status === 200 && Number(down.data.price) === 70, `${down.status} ${Date.now() - t0}ms`);
  const downSync = await api("POST", SYNC);
  check("Sync button reports the problem", downSync.status === 502 && !!downSync.data.message, JSON.stringify(downSync));
  broken = false;
  await api("POST", SYNC);
  check("next sync repairs the missed price", rupees(pid) === 70, `is ${rupees(pid)}`);

  console.log("\n-- sales ON (after approval) --");
  await stop();
  await start(true);
  rejectId = pid;
  await db.query("UPDATE books SET price = 80 WHERE id = $1", [bookId]);
  writes.length = 0;
  const part = await api("POST", SYNC);
  check("one refused book is reported, all others go on sale", part.data.errors?.length === 1 && part.data.activated === total && state(some) === "ACTIVE", JSON.stringify(part));
  check("refused book is NOT sold at the old price", state(pid) === "DRAFT", state(pid));
  rejectId = "";
  await api("POST", SYNC);
  check("retry: fixed price and on sale", rupees(pid) === 80 && state(pid) === "ACTIVE");
  const list = await api("GET", "/api/store/google/products");
  check("app's Buy list includes the book", list.data.productIds?.includes(pid));
  await edit({ price: 80, published: false });
  check("unpublish → off sale", await until(() => state(pid) === "INACTIVE"), state(pid));
  await edit({ published: true });
  check("publish again → back on sale", await until(() => state(pid) === "ACTIVE"), state(pid));
  // 5 quick price changes, last one must win
  await Promise.all([1, 2, 3, 4].map((n) => api("PUT", `/api/admin/books/${bookId}`, { ...full, price: 90 + n })));
  await edit({ price: 99 });
  await api("POST", SYNC);
  check("rapid edits: the last price wins", rupees(pid) === 99, `is ${rupees(pid)}`);
  const page = await fetch(BASE + "/admin/books", { headers: { Cookie: cookie } });
  const html = await page.text();
  check("admin Books page shows the Google Play panel", page.status === 200 && html.includes("Sync to Google Play"), `got ${page.status}`);
  await api("DELETE", `/api/admin/books/${bookId}`);
  check("delete → off sale, product kept for past buyers", await until(() => state(pid) === "INACTIVE") && catalogue.has(pid), state(pid));
  bookId = null;

  console.log("\n-- safety stop --");
  for (let i = 0; i < 25; i++) {
    catalogue.set(`book_${9000000 + i}`, { productId: `book_${9000000 + i}`, listings: [], purchaseOptions: [{ purchaseOptionId: "buy", state: "ACTIVE" }] });
  }
  writes.length = 0;
  const guard = await api("POST", SYNC);
  check("25 books vanishing at once → nothing taken off sale, error shown", !writes.some((w) => w[0] === "deactivate") && /Stopped/.test(guard.data.errors?.join()), JSON.stringify(guard));
  check("Lifetime plan never touched", state("plan_1") === "ACTIVE" && catalogue.get("plan_1").listings.length === 0);
} catch (e) {
  fail++;
  console.error("ERROR", e);
} finally {
  if (bookId) await db.query("DELETE FROM books WHERE id = $1", [bookId]);
  await stop();
  await db.end();
  fake.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("\n--- server log (tail) ---\n" + log.split("\n").slice(-50).join("\n"));
process.exit(fail ? 1 : 0);
