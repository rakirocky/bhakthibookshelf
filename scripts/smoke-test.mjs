#!/usr/bin/env node
// Full smoke test — run before every deploy (local) and after it (prod).
//
//   node scripts/smoke-test.mjs                                   # http://localhost:3010
//   SMOKE_BASE=https://bhakthibookshelf.in node scripts/smoke-test.mjs
//   ADMIN_PHONE=... ADMIN_PASSWORD=... node scripts/smoke-test.mjs  # also checks the admin portal (read-only)
//
// Drives a real headless Chrome through the REAL buttons (never hand-made
// data): pages, Add to Cart → cart → checkout, Buy, a deleted book in the
// cart, wishlist, Kannada, phone width, the Android/iOS app modes and the
// admin portal. Creates no orders, accounts or DB rows. Needs Node 22+
// (global WebSocket) and Google Chrome/Chromium. Exits 1 on any failure.
//
// Not covered (do by hand before the client tests): a real Razorpay payment,
// downloading/reading a book on a real phone, emails arriving.
import { spawn, execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = (process.env.SMOKE_BASE ?? "http://localhost:3010").replace(/\/$/, "");
const results = [];
const pass = (name, detail = "") => results.push({ ok: true, name, detail });
const fail = (name, detail = "") => results.push({ ok: false, name, detail });
const warn = (name, detail = "") => results.push({ ok: true, warn: true, name, detail });
const check = (name, cond, detail = "") => (cond ? pass(name, detail) : fail(name, detail));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- 1. HTTP: every public page and API ---------------- */
async function http(path, init = {}) {
  const res = await fetch(BASE + path, { redirect: "manual", ...init });
  const body = await res.text();
  return { status: res.status, location: res.headers.get("location") ?? "", body };
}

const index = JSON.parse((await http("/api/books/search-index?all=1")).body);
check("books exist (search index)", Array.isArray(index) && index.length > 0, `${index.length} published`);
const book = index[0] ?? {};

for (const p of [
  "/", "/books", `/books/${book.slug}`, "/about", "/about-us", "/contact", "/subscribe", "/cart",
  "/festivals", "/wishlist", "/downloads", "/privacy-policy", "/terms-conditions",
  "/panchanga", "/panchanga?city=mysuru", "/japa", "/vows", "/gift", "/redeem",
  "/account/login", "/account/signup", "/account/forgot-password", "/robots.txt", "/sitemap.xml",
]) {
  const r = await http(p);
  check(`GET ${p} → 200`, r.status === 200, `got ${r.status}`);
}
for (const [p, to] of [["/checkout", "/account/required"], ["/account", "/account/required"], ["/admin", "/admin/login"]]) {
  const r = await http(p);
  check(`GET ${p} (logged out) → sign-in`, [302, 303, 307, 308].includes(r.status) && r.location.includes(to), `${r.status} → ${r.location}`);
}
{
  const h = await http("/api/health");
  check("API /api/health", h.status === 200 && h.body.includes("ok"), h.body.slice(0, 60));
  const a = await http("/api/announcements");
  check("API /api/announcements", a.status === 200 && Array.isArray(JSON.parse(a.body).announcements));
  const av = await http("/api/books/availability", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids: [String(book.id), 99999999] }),
  });
  const avj = JSON.parse(av.body);
  check("API availability: real book yes, missing book no",
    avj.books?.length === 1 && Number(avj.books[0].id) === Number(book.id), av.body.slice(0, 120));
  const del = await http("/api/customer/delete-account", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  check("API delete-account refuses without login", del.status === 401, `got ${del.status}`);
}

/* ---------------- 2. Real browser ---------------- */
const chrome = ["google-chrome", "chromium", "chromium-browser"]
  .map((c) => { try { return execSync(`which ${c}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return ""; } })
  .find(Boolean);
if (!chrome) { fail("Chrome found", "install google-chrome"); finish(); }

const port = 9500 + Math.floor(Math.random() * 400);
const profile = mkdtempSync(join(tmpdir(), "smoke-"));
const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
// Always close Chrome, also when a check crashes or the run is interrupted
// (Ctrl+C, closed terminal, timeout): one left behind on prod held ~400 MB
// for a month. "exit" also fires after an uncaught error.
process.on("exit", () => {
  if (proc.exitCode === null && proc.signalCode === null) {
    proc.kill();
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500); // let Chrome finish writing its profile
  }
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome still flushing — temp dir, harmless */ }
});
for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]]) process.on(sig, () => process.exit(code));
for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${port}/json/version`); break; } catch { await sleep(200); } }

async function openTab({ platform, width = 1280, height = 900, cookies = [], ua } = {}) {
  const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const waiting = new Map(); const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (waiting.has(d.id)) { waiting.get(d.id)(d.result ?? { error: d.error }); waiting.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description?.split("\n")[0] ?? d.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  if (ua) await send("Emulation.setUserAgentOverride", { userAgent: ua });
  for (const c of cookies) await send("Network.setCookie", { ...c, url: BASE });
  // "android-play" = an APK 1.9+ Play build (has the PlayBilling plugin)
  if (platform) {
    const os = platform === "android-play" ? "android" : platform;
    const plugins = platform === "android-play" ? `["PlayBilling"]` : "[]";
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>"${os}",isPluginAvailable:(n)=>${plugins}.includes(n)};` });
  }
  const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
  // Fixed wait for client code to settle, then keep waiting (up to 15 s) until
  // the new document has fully loaded — on a slow network 3.5 s wasn't always
  // enough and checks ran against a half-loaded page ("no header" flakes).
  const go = async (path, wait = 3500) => {
    errors.length = 0; await send("Page.navigate", { url: BASE + path }); await sleep(wait);
    for (let i = 0; i < 30 && (await ev("document.readyState")) !== "complete"; i++) await sleep(500);
  };
  const click = (re) => ev(`(()=>{const b=[...document.querySelectorAll('button,a')].find(b=>${re}.test(b.textContent.trim())&&b.offsetParent!==null);if(!b)return null;b.click();return b.textContent.trim()})()`);
  // Close the tab itself, not just the socket: tabs left open share the
  // site's localStorage and would interfere with the next check.
  const close = async () => { ws.close(); await fetch(`http://127.0.0.1:${port}/json/close/${tab.id}`).catch(() => {}); };
  return { send, ev, go, click, errors, close };
}

const pagesToScan = ["/", "/books", `/books/${book.slug}`, "/about", "/about-us", "/contact", "/cart", "/festivals", "/wishlist", "/account/login",
  "/panchanga", "/japa", "/vows", "/gift", "/redeem"];

// 2a. Desktop + phone: no JS errors, no broken images, no sideways scroll
for (const [label, width] of [["desktop", 1280], ["phone", 400]]) {
  const t = await openTab({ width });
  for (const p of pagesToScan) {
    await t.go(p);
    const s = await t.ev(`({
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      broken: [...document.images].filter(i => i.complete && i.naturalWidth === 0 && i.src).map(i => i.src.split('/').pop()).slice(0,3),
      header: !!document.querySelector('header'),
      text: document.body.innerText.length })`);
    const problems = [
      t.errors.length && `JS error: ${t.errors[0]}`,
      s?.overflow && "page scrolls sideways",
      s?.broken?.length && `broken image ${s.broken.join(",")}`,
      !s?.header && "no header",
      s?.text < 60 && "almost empty page",
    ].filter(Boolean);
    check(`${label} ${p} renders cleanly`, problems.length === 0, problems.join("; "));
  }
  await t.close();
}

const isSignIn = (u) => u.startsWith("/account/login") || u.startsWith("/account/required");

// 2a2. Book page shows no empty details ("Publisher -")
{
  const t = await openTab();
  await t.go(`/books/${book.slug}`);
  const empty = await t.ev(`[...document.querySelectorAll('.book-meta p')].filter(p => /^-?$/.test(p.innerText.split('\\n').slice(1).join('').trim())).map(p => p.querySelector('strong')?.innerText)`);
  check("book page hides empty details", Array.isArray(empty) && empty.length === 0, `empty: ${empty}`);
  await t.close();
}

// 2b. Add to Cart → cart → checkout, with the real buttons
{
  const t = await openTab();
  await t.go(`/books/${book.slug}`);
  await t.ev("localStorage.clear()");
  await t.go(`/books/${book.slug}`);
  const clicked = await t.click("/^add to cart$/i");
  await sleep(800);
  const cart = JSON.parse((await t.ev("localStorage.getItem('cart')")) ?? "[]");
  check("Add To Cart button adds the book", clicked && cart.length === 1 && cart[0].slug === book.slug, `clicked=${clicked} cart=${cart.length}`);
  await t.go("/cart");
  const c = await t.ev(`({ alert: document.querySelector('[role=alert]')?.innerText ?? null,
    empty: document.body.innerText.includes('currently empty'),
    title: document.body.innerText.includes(${JSON.stringify(book.title.trim())}) })`);
  check("cart keeps an available book (no 'no longer available')", !c.alert && !c.empty && c.title, JSON.stringify(c));
  await t.click("/proceed to checkout/i");
  await sleep(3500);
  const url = await t.ev("location.pathname + location.search");
  check("Proceed to Checkout → sign-in when logged out", isSignIn(url), url);
  check("cart survives the checkout redirect", JSON.parse((await t.ev("localStorage.getItem('cart')")) ?? "[]").length === 1);
  await t.close();
}

// 2c. Buy button (adds + goes to checkout)
{
  const t = await openTab();
  await t.go(`/books/${book.slug}`);
  await t.ev("localStorage.clear()");
  await t.go(`/books/${book.slug}`);
  const clicked = await t.click("/^download full book/i");
  await sleep(3500);
  const url = await t.ev("location.pathname");
  const cart = JSON.parse((await t.ev("localStorage.getItem('cart')")) ?? "[]");
  check("Buy button → checkout sign-in with the book in cart", clicked && isSignIn(url) && cart.length === 1, `clicked=${clicked} url=${url} cart=${cart.length}`);
  await t.close();
}

// 2d. A book deleted by the admin while in a cart: removed with a notice, the real one stays
{
  const t = await openTab();
  await t.go(`/books/${book.slug}`);
  await t.ev("localStorage.clear()");
  await t.go(`/books/${book.slug}`); // reload so the page forgets the old cart
  await t.click("/^add to cart$/i");
  await sleep(800);
  await t.ev(`(()=>{const c=JSON.parse(localStorage.getItem('cart'));c.push({id:"99999999",slug:"deleted-book",title:"Smoke Deleted Book",author:"",price:1,cover:null,quantity:1});localStorage.setItem('cart',JSON.stringify(c))})()`);
  await t.go("/cart");
  const alert = await t.ev("document.querySelector('[role=alert]')?.innerText ?? ''");
  const cart = JSON.parse((await t.ev("localStorage.getItem('cart')")) ?? "[]");
  check("deleted book removed from cart with notice, real book kept",
    alert.includes("Smoke Deleted Book") && cart.length === 1 && cart[0].slug === book.slug, `alert="${alert.slice(0, 60)}" cart=${cart.map((x) => x.slug)}`);
  await t.close();
}

// 2d2. Two tabs: adding in one tab updates the other (no stale overwrite)
{
  const a = await openTab();
  await a.go(`/books/${book.slug}`);
  await a.ev("localStorage.clear()");
  await a.go(`/books/${book.slug}`);
  const b = await openTab();
  await b.go(`/books/${book.slug}`);
  await b.click("/^add to cart$/i");
  await sleep(1000);
  const badge = await a.ev(`[...document.querySelectorAll('a[href="/cart"]')].map(e => e.innerText).join(" ")`);
  check("two tabs: a book added in one tab shows in the other", /\b1\b/.test(badge ?? ""), `other tab shows "${(badge ?? "").trim()}"`);
  await a.close(); await b.close();
}

// 2e. Wishlist heart
{
  const t = await openTab();
  await t.go(`/books/${book.slug}`);
  await t.ev("localStorage.clear()");
  await t.go(`/books/${book.slug}`);
  await t.ev("document.querySelector('.wishlist-btn')?.click()");
  await sleep(800);
  const w = JSON.parse((await t.ev("localStorage.getItem('wishlist')")) ?? "[]");
  check("wishlist heart saves the book", w.includes(book.slug), JSON.stringify(w));
  await t.close();
}

// 2e2. Footer categories = the Library's category chips, and each link opens its chip
{
  const t = await openTab();
  await t.go("/books");
  const chips = await t.ev(`[...document.querySelectorAll('.category-chips .category-chip')].slice(1).map(b => b.innerText.trim())`);
  await t.go("/"); // the footer is on the home page, not the Library
  const links = await t.ev(`[...document.querySelectorAll('footer a[href^="/books?category="]')].map(a => ({ text: a.innerText.trim(), href: a.getAttribute('href') }))`);
  check("footer lists every Library category", chips?.length > 0 && JSON.stringify(chips) === JSON.stringify(links.map((l) => l.text)),
    `library=[${chips}] footer=[${links.map((l) => l.text)}]`);
  const wrong = [];
  for (const l of links) {
    await t.go(l.href, 2500);
    const on = await t.ev(`document.querySelector('.category-chips .category-chip.is-on')?.innerText.trim()`);
    if (on !== l.text) wrong.push(`${l.text}→${on}`);
  }
  check("each footer category link opens that category", wrong.length === 0, wrong.join("; "));
  await t.close();
}

// 2e2b. Book-language chips (Library + Featured Books) filter books but keep the English interface
{
  const t = await openTab();
  const shown = `({ lang: document.documentElement.lang, on: document.querySelector('.language-chips .is-on')?.innerText.trim(),
    url: location.pathname + location.search,
    grid: [...document.querySelectorAll('.books-grid h3')].map(h => h.innerText.trim()) })`;
  const pick = (label) => t.ev(`[...document.querySelectorAll('.language-chips button')].find(b => b.innerText.trim() === ${JSON.stringify(label)})?.click() ?? 'missing'`);
  await t.go("/books");
  const all = await t.ev(shown);
  await pick("ಕನ್ನಡ");
  await sleep(800);
  const kn = await t.ev(shown);
  check("Library ಕನ್ನಡ chip: English interface, ?lang=Kannada, subset of books",
    all?.on === "All" && kn?.on === "ಕನ್ನಡ" && kn.lang === "en" && kn.url.includes("lang=Kannada") &&
      kn.grid.every((x) => all.grid.includes(x)) && t.errors.length === 0,
    `all=${all?.grid.length} kn=${kn?.grid.length} lang=${kn?.lang} url=${kn?.url} ${t.errors[0] ?? ""}`);
  await t.go("/");
  await pick("ಕನ್ನಡ");
  await sleep(500);
  const home = await t.ev(`({ lang: document.documentElement.lang, on: document.querySelector('.featured-books .language-chips .is-on')?.innerText.trim(), all: document.querySelector('.view-all-books a')?.getAttribute('href') })`);
  check("Featured Books ಕನ್ನಡ tab keeps English interface", home?.on === "ಕನ್ನಡ" && home.lang === "en" && home.all === "/books?lang=Kannada", JSON.stringify(home));
  await t.close();
}

// 2e3. Contact email: footer and Contact page agree (Play cross-checks it with the listing)
{
  const t = await openTab();
  const mail = `[...document.querySelectorAll('a[href^="mailto:"]')].map(a => a.getAttribute('href').slice(7).toLowerCase())`;
  await t.go("/");
  const footerMail = await t.ev(`document.querySelector('footer a[href^="mailto:"]')?.getAttribute('href').slice(7).toLowerCase() ?? null`);
  await t.go("/contact");
  const contact = await t.ev(mail);
  check("footer email matches the Contact page", !!footerMail && contact.includes(footerMail), `footer=${footerMail} contact=[${contact}]`);
  await t.close();
}

// 2e4. Delete-account URL (given to Play) sends a logged-out visitor to sign in, then back
{
  const r = await fetch(`${BASE}/account/delete-account`, { redirect: "manual" });
  const to = new URL(r.headers.get("location") ?? "/", BASE);
  check("delete-account URL → sign in, then back to it", r.status >= 300 && r.status < 400 && isSignIn(to.pathname) && to.searchParams.get("from") === "/account/delete-account", `${r.status} ${to.pathname}${to.search}`);
}

// 2f. Kannada interface (only if the admin has it switched on)
{
  const t = await openTab({ cookies: [{ name: "site_language", value: "kannada" }] });
  await t.go("/");
  const lang = await t.ev("document.documentElement.lang");
  if (lang === "kn") {
    const txt = await t.ev("document.querySelector('header')?.innerText ?? ''");
    check("Kannada interface renders", /[ಀ-೿]/.test(txt) && t.errors.length === 0, t.errors[0] ?? "");
  } else pass("Kannada interface", "switched off in admin — skipped");
  await t.close();
}

// 2f2. Share buttons stay on the website (hidden only inside the apps)
{
  const t = await openTab({ width: 1280 });
  await t.go("/");
  const shloka = await t.ev(`!!document.querySelector('.daily-shloka__share')?.getClientRects().length`);
  await t.go(`/books/${book.slug}`);
  const share = await t.ev(`!!document.querySelector('.share-book')?.getClientRects().length`);
  check("website: WhatsApp/Copy-link share buttons visible", shloka && share, `shloka=${shloka} book=${share}`);
  await t.close();
}

// 2g. App modes: neither app links out to the website (Play + App Store
// anti-steering); Android read-only unless the admin switch is on, iOS always.
const WEBSITE_LINKS = `[...document.querySelectorAll('a[href]')].filter(a => { try { const u = new URL(a.href);
  return u.host !== location.host && /bhakthibookshelf\\.in$/.test(u.host) && a.getClientRects().length > 0; } catch { return false } }).map(a => a.href)`;
for (const platform of ["android", "ios"]) {
  const t = await openTab({ platform, width: 520 });
  await t.go("/");
  // open the bottom-nav More sheet too — it used to carry a website link
  await t.ev(`document.querySelector('button.bottom-nav__item[aria-haspopup]')?.click()`);
  await new Promise((r) => setTimeout(r, 500));
  const s = await t.ev(`({ native: document.documentElement.hasAttribute('data-native'),
    ios: document.documentElement.hasAttribute('data-ios'),
    moreOpen: !!document.querySelector('.more-sheet__footer'),
    links: ${WEBSITE_LINKS} })`);
  check(`${platform} app: native mode, no link out to the website`, s.native && s.moreOpen && s.links.length === 0 && (platform !== "ios" || s.ios), JSON.stringify(s));
  // share buttons put a website link in the message — website only
  const shloka = await t.ev(`!!document.querySelector('.daily-shloka__share')?.getClientRects().length`);
  await t.go(`/books/${book.slug}`);
  const share = await t.ev(`!!document.querySelector('.share-book')?.getClientRects().length`);
  check(`${platform} app: no WhatsApp/Copy-link share buttons`, !shloka && !share, `shloka=${shloka} book=${share}`);
  // Android follows Admin → Settings → "Android app: allow buying"; iOS is always read-only.
  const buyingOn = platform === "android" && (await t.ev("document.documentElement.hasAttribute('data-app-commerce')"));
  await t.go("/cart", 4500);
  const where = await t.ev("location.pathname");
  if (buyingOn) {
    check("android app: buying allowed (admin switch ON) — cart opens", where === "/cart", where);
    await t.go("/subscribe", 4000);
    const note = await t.ev(`[...document.querySelectorAll('a[target=_blank][href*="/subscribe"]')].some(a => a.offsetParent !== null)`);
    check("android app, buying ON: no 'visit our website' on Subscribe", note === false, `visible=${note}`);
    warn("Android 'allow buying' is ON", "client's choice (2026-09-29) — Play Store review may reject Razorpay for e-books unless Play Billing / user choice billing is set up");
  } else {
    check(`${platform} app is read-only (/cart → /downloads)`, where === "/downloads", where);
  }
  await t.close();
}

// The headless "Play app" has only a stub bridge, so Capacitor reports the
// native plugin missing — expected here, the real APK has it.
const realErrors = (t) => t.errors.filter((e) => !/plugin is not implemented on web/.test(e));

// 2g2. Play Store build (Google Play Billing): prices + a Google Play "Buy"
// per book, no cart/Razorpay, Subscribe sells the plan — whatever the
// admin's "allow buying" switch says.
{
  // Until the products exist in Play Console the app hides prices, Buy and
  // the plan page (read-only behaviour); check whichever state is live.
  const live = await fetch(BASE + "/api/store/google/products").then((r) => r.json()).catch(() => ({}));
  const liveIds = live.productIds ?? [];
  const bookLive = liveIds.includes(`book_${book.id}`);
  const planLive = liveIds.some((id) => id.startsWith("plan_"));
  if (!liveIds.length) warn("Play products not live yet", "Play app hides prices/Buy/plan until products are created in Play Console");
  const t = await openTab({ platform: "android-play", width: 520 });
  await t.go("/books");
  // an earlier check may have left the ಕನ್ನಡ book-language chip on
  await t.ev(`[...document.querySelectorAll('.language-chips button')][0]?.click()`);
  await sleep(800);
  const lib = await t.ev(`({ store: document.documentElement.hasAttribute('data-store'), app: document.documentElement.hasAttribute('data-app'),
    prices: [...document.querySelectorAll('.books-grid .price')].filter(e => e.getClientRects().length).length,
    cards: document.querySelectorAll('.books-grid .price').length,
    cart: [...document.querySelectorAll('a[href="/cart"]')].some(a => a.getClientRects().length > 0),
    links: ${WEBSITE_LINKS} })`);
  check(`Play app: store mode, prices ${liveIds.length ? "shown" : "hidden (no products yet)"}, no cart, no website links`,
    lib.store && lib.app && lib.cards > 0 && lib.prices === (liveIds.length ? lib.cards : 0) && !lib.cart && lib.links.length === 0, JSON.stringify(lib));
  await t.go(`/books/${book.slug}`);
  const bp = await t.ev(`({ price: !!document.querySelector('.book-price')?.getClientRects().length,
    buttons: [...document.querySelectorAll('.book-actions a, .book-actions button')].filter(b => b.getClientRects().length).map(b => b.innerText.trim()) })`);
  check(bookLive ? "Play app book page (signed out): price + 'Sign in to buy', no Add to Cart / Razorpay buy"
      : "Play app book page (signed out, product not live): no price, 'Sign in' to read, no buy buttons",
    (bookLive
      ? bp.price && bp.buttons.some((b) => /sign in to buy|ಖರೀದಿಸಲು ಲಾಗಿನ್/i.test(b))
      : bp.price === (liveIds.length > 0) && bp.buttons.some((b) => /^sign in$|ಲಾಗಿನ್/i.test(b)) && !bp.buttons.some((b) => /buy|ಖರೀದಿ/i.test(b))) &&
      !bp.buttons.some((b) => /add to cart|download full book/i.test(b)) && realErrors(t).length === 0,
    JSON.stringify(bp) + (realErrors(t)[0] ?? ""));
  await t.go("/cart", 4500);
  check("Play app: /cart → /downloads", (await t.ev("location.pathname")) === "/downloads");
  await t.go("/subscribe", 4500);
  const sub = await t.ev(`({ path: location.pathname, signIn: [...document.querySelectorAll('a[href^="/account/login"]')].some(a => a.getClientRects().length > 0) })`);
  check(planLive ? "Play app: Subscribe page stays open (plan sold via Play)" : "Play app: /subscribe → /downloads (plan not live on Play yet)",
    planLive ? sub.path === "/subscribe" && sub.signIn : sub.path === "/downloads", JSON.stringify(sub));
  await t.close();
}

// 2g3. Guided tour: offered once on Home, every step points at a visible
// button with its card fully on screen, and it can be replayed from the menu.
for (const [label, opts, expected] of [
  ["desktop", { width: 1280, height: 800 }, 6],
  ["small laptop", { width: 1024, height: 640 }, 6],
  ["phone", { width: 360, height: 640 }, 5],
  ["android app", { width: 390, height: 780, platform: "android" }, null],
  ["Play app", { width: 390, height: 780, platform: "android-play" }, 5],
]) {
  const t = await openTab(opts);
  await t.go("/");
  await t.ev("localStorage.removeItem('bb_tour_seen')");
  await t.go("/", 6500);
  const invited = await t.ev(`(()=>{const b=document.querySelector('.tour-invite .tour-btn--main');if(!b)return false;b.click();return true})()`);
  const seen = [], bad = [];
  for (let i = 0; i < 10; i++) {
    await sleep(450); // spotlight glides to the next button
    const s = await t.ev(`(()=>{const c=document.querySelector('.tour__card'),h=document.querySelector('.tour__spot');if(!c||!h)return null;
      const k=c.getBoundingClientRect(),r=h.getBoundingClientRect();
      const on=[...document.querySelectorAll('[data-tour]')].some(e=>{const q=e.getBoundingClientRect();return q.width>0&&Math.abs(q.left-6-r.left)<2&&Math.abs(q.top-6-r.top)<2&&Math.abs(q.width+12-r.width)<2});
      const inside=k.left>=0&&k.top>=0&&k.right<=innerWidth+1&&k.bottom<=innerHeight+1;
      const apart=k.top>=r.bottom||k.bottom<=r.top;
      return {title:c.querySelector('h2').innerText,on,inside,apart,focus:document.activeElement===c}})()`);
    if (!s) break;
    seen.push(s.title);
    if (!s.on || !s.inside || !s.apart || !s.focus) bad.push(JSON.stringify(s));
    await t.ev("document.querySelector('.tour__card .tour-btn--main').click()");
  }
  check(`tour on ${label}: ${seen.length} steps, each on its button`, invited && bad.length === 0 && new Set(seen).size === seen.length &&
    (expected ? seen.length === expected : seen.length >= 5) && realErrors(t).length === 0,
    `invited=${invited} steps=[${seen}] ${bad[0] ?? ""} ${realErrors(t)[0] ?? ""}`);
  await t.go("/", 6500);
  const again = await t.ev("!!document.querySelector('.tour-invite')");
  // replay: footer link on desktop, More menu on small screens
  if (opts.width > 860) await t.ev("document.querySelector('.footer-tour').click()");
  else {
    await t.ev("document.querySelector('button.bottom-nav__item[aria-haspopup]').click()");
    await sleep(400);
    await t.ev("document.querySelector('button.more-sheet__link').click()");
  }
  await sleep(500);
  const replay = await t.ev("!!document.querySelector('.tour__card') && !document.querySelector('.more-sheet')");
  await t.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
  await sleep(200);
  const closed = await t.ev("!document.querySelector('.tour')");
  check(`tour on ${label}: not offered twice, replays from the menu, Esc closes`, !again && replay && closed, `again=${again} replay=${replay} closed=${closed}`);
  await t.close();
}

// 2g5. Daily devotion (2026-12-22): panchanga, japa counter, shloka image,
// parayana vows, gift a book / redeem. Leaves no data behind (the japa
// count is cleared again; nothing is bought or redeemed).
{
  const t = await openTab({ width: 400, height: 800 });
  await t.go("/panchanga");
  const p = await t.ev(`({ sankalpa: document.querySelector('.panchanga-card__sankalpa')?.innerText ?? '',
    angas: document.querySelectorAll('.panchanga-anga').length,
    until: [...document.querySelectorAll('.panchanga-anga__until')].map(e => e.innerText),
    times: [...document.querySelectorAll('.panchanga-times dd')].map(e => e.innerText),
    place: document.querySelector('.panchanga-card__place')?.innerText ?? '' })`);
  check("panchanga: sankalpa line, 5 angas with end times, sunrise/Rahu kala times, Bengaluru default",
    /ನಾಮ ಸಂವತ್ಸರ/.test(p.sankalpa) && p.angas === 5 && p.until.length === 4 && p.until.every((u) => /till \d{1,2}:\d\d [AP]M|\d{1,2}:\d\d [AP]M.* ವರೆಗೆ/.test(u)) &&
      p.times.filter((x) => /\d{1,2}:\d\d [AP]M/.test(x)).length >= 6 && /Bengaluru/.test(p.place) && t.errors.length === 0,
    JSON.stringify(p) + (t.errors[0] ?? ""));
  await t.go("/panchanga?city=mangaluru&date=2027-04-07");
  const u = await t.ev(`({ place: document.querySelector('.panchanga-card__place')?.innerText, tithi: document.querySelector('.panchanga-anga .panchanga-anga__en')?.innerText,
    sankalpa: document.querySelector('.panchanga-card__sankalpa-en')?.innerText })`);
  check("panchanga: city + date (Ugadi 2027, Mangaluru) = Chaitra Pratipada", /Mangaluru/.test(u.place) && u.tithi === "Pratipada" && /Chaitra/.test(u.sankalpa), JSON.stringify(u));
  const bad = await http("/panchanga?date=nonsense&city=nowhere&lat=999&lon=x");
  check("panchanga: junk query falls back to today/Bengaluru", bad.status === 200 && bad.body.includes("Bengaluru"));

  await t.go("/");
  const home = await t.ev(`({ strip: !!document.querySelector('.home-panchanga__card[href="/panchanga"]'),
    tools: [...document.querySelectorAll('.daily-tools a')].filter(a => a.getClientRects().length).map(a => a.getAttribute('href')) })`);
  check("home: today's panchanga strip + Panchanga/Japa/Vow/Gift tiles", home.strip && ["/panchanga", "/japa", "/vows", "/gift"].every((h) => home.tools.includes(h)), JSON.stringify(home));

  // shloka image (canvas → PNG)
  await t.ev("document.querySelector('.shloka-image__btn')?.click()");
  let img = null;
  for (let i = 0; i < 20 && !img; i++) {
    await sleep(300);
    img = await t.ev(`(()=>{const i=document.querySelector('.shloka-image__img');return i&&i.complete&&i.naturalWidth?[i.naturalWidth,i.naturalHeight]:null})()`);
  }
  check("home: shloka image for WhatsApp status is made (1080×1920)", img && img[0] === 1080 && img[1] === 1920, JSON.stringify(img));

  // japa: a full mala, survives a reload, undo
  await t.ev("localStorage.removeItem('bb_japa')");
  await t.go("/japa");
  await t.ev("(()=>{const b=document.querySelector('.japa-bead');for(let i=0;i<110;i++)b.click()})()");
  await sleep(400);
  const j1 = await t.ev(`({ bead: document.querySelector('.japa-bead__count')?.innerText, flash: document.querySelector('.japa-flash')?.innerText })`);
  await t.go("/japa");
  const j2 = await t.ev(`(()=>{const u=[...document.querySelectorAll('.japa-actions button')][0];u.click();return new Promise(r=>setTimeout(()=>r(JSON.parse(localStorage.getItem('bb_japa')||'{}')),300))})()`);
  check("japa: 110 quick taps = 1 mala + 2, mala message, kept after reload, undo",
    j1.bead === "2" && /complete|fulfilled|ಪೂರ್ಣ/i.test(j1.flash) && j2.total === 109 && j2.bead === 1, JSON.stringify({ j1, j2: { total: j2.total, bead: j2.bead } }));
  await t.ev("localStorage.removeItem('bb_japa')");

  // vows: a fresh browser has no saved books → explains what to do
  await t.go("/vows");
  const v = await t.ev(`({ empty: !!document.querySelector('.vows-empty'), links: [...document.querySelectorAll('.vows-empty a')].map(a => a.getAttribute('href')) })`);
  check("vows: empty state points to Downloads and Library", v.empty && v.links.includes("/downloads") && v.links.includes("/books"), JSON.stringify(v));

  // gift: signed out → sign-in link that returns to the gift page; redeem: bad code explained
  await t.go(`/gift?book=${book.slug}`);
  const g = await t.ev(`({ signIn: [...document.querySelectorAll('.gift-form a')].map(a => a.getAttribute('href')).find(h => h?.startsWith('/account/login')) ?? null,
    total: document.querySelector('.gift-total')?.innerText ?? '' })`);
  check("gift: signed out → 'Sign in' link back to this gift, total shown", g.signIn?.includes(encodeURIComponent("/gift?book=")) && /₹/.test(g.total), JSON.stringify(g));
  await t.go("/redeem?code=BB-2222-2222");
  const r = await t.ev(`document.querySelector('.redeem-error')?.innerText ?? ''`);
  check("redeem: unknown code is explained", /isn't right|ಸರಿಯಿಲ್ಲ/.test(r), r);
  const api = await http("/api/gift/redeem", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"code":"BB-2222-2222"}' });
  check("redeem API: signed out → 401", api.status === 401, String(api.status));
  await t.close();

  // apps: no gift buying (the store sells there)
  for (const platform of ["android", "android-play"]) {
    const a = await openTab({ platform, width: 390, height: 780 });
    await a.go("/");
    const s = await a.ev(`({ tile: [...document.querySelectorAll('.daily-tools a[href="/gift"]')].some(x => x.getClientRects().length),
      footer: [...document.querySelectorAll('footer a[href="/gift"], footer a[href="/redeem"]')].some(x => x.getClientRects().length),
      panchanga: !!document.querySelector('.home-panchanga__card')?.getClientRects().length })`);
    // the More menu (phone bottom bar)
    await a.ev(`document.querySelector('[data-tour="more"]')?.click()`);
    await sleep(500);
    s.more = await a.ev(`[...document.querySelectorAll('.more-sheet a[href="/gift"]')].some(x => x.getClientRects().length)`);
    s.moreJapa = await a.ev(`[...document.querySelectorAll('.more-sheet a[href="/japa"]')].some(x => x.getClientRects().length)`);
    await a.go(`/books/${book.slug}`);
    const bookGift = await a.ev(`!!document.querySelector('.gift-book-link')?.getClientRects().length`);
    await a.go("/gift", 4500);
    const where = await a.ev("location.pathname");
    check(`${platform} app: panchanga + japa shown; no gift tile/footer/More-menu/book-page gift link; /gift → home`,
      s.panchanga && s.moreJapa && !s.more && !s.tile && !s.footer && !bookGift && where === "/", JSON.stringify({ ...s, bookGift, where }));
    await a.close();
  }
}

// 2g4. Android phone browsers: "Get the app on Google Play" bar (not on
// desktop, not inside our apps, not on admin), closes and stays closed; the
// footer has the Play badge with a small direct-APK link under it.
// Uses /books, not "/": on the live host the service worker re-fetches "/"
// with the browser's real (desktop) user agent, ignoring the test's override.
{
  const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; vivo 1938) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
  const PLAY = "https://play.google.com/store/apps/details?id=com.bhakthibookshelf.app";
  const bar = `(()=>{const b=document.querySelector('.play-banner');if(!b||b.offsetParent===null)return null;const r=b.getBoundingClientRect();
    return {top:Math.round(r.top),h:Math.round(r.height),get:b.querySelector('.play-banner__get')?.href,text:b.innerText.replace(/\\s+/g,' ').trim(),
      overflow:document.documentElement.scrollWidth>innerWidth+1}})()`;
  const clear = (t) => t.send("Network.deleteCookies", { name: "bb_play_banner", url: BASE });

  for (const width of [320, 400]) {
    const t = await openTab({ width, height: 740, ua: ANDROID_UA });
    await clear(t);
    await t.go("/books");
    const b = await t.ev(bar);
    check(`Android phone ${width}px: Play bar on top, links to the listing, no sideways scroll`,
      b && b.top === 0 && b.get === PLAY && !b.overflow && t.errors.length === 0, JSON.stringify(b) + (t.errors[0] ?? ""));
    await t.close();
  }
  {
    const t = await openTab({ width: 400, height: 740, ua: ANDROID_UA });
    await clear(t);
    await t.go("/books");
    await t.ev("document.querySelector('.play-banner__close').click()");
    await sleep(300);
    const gone = !(await t.ev(bar));
    await t.go("/festivals");
    const stays = !(await t.ev(bar));
    check("Play bar: close hides it, and it stays hidden on the next page", gone && stays, `gone=${gone} stays=${stays}`);
    await clear(t);
    await t.close();
  }
  for (const [label, opts] of [["desktop", {}], ["Android app", { platform: "android", width: 390, height: 780, ua: ANDROID_UA }],
    ["Play app", { platform: "android-play", width: 390, height: 780, ua: ANDROID_UA }]]) {
    const t = await openTab(opts);
    await clear(t);
    await t.go("/books");
    const b = await t.ev(bar);
    check(`no Play bar on ${label}`, !b, JSON.stringify(b));
    await t.close();
  }
  {
    const t = await openTab({ width: 400, height: 740, ua: ANDROID_UA });
    await clear(t);
    await t.go("/reader");
    check("no Play bar on the reader", !(await t.ev(bar)));
    await t.close();
  }
  {
    const t = await openTab();
    await t.go("/");
    const f = await t.ev(`({badge:document.querySelector('.footer-play-badge')?.href,img:(()=>{const i=document.querySelector('.footer-play-badge img');return i&&i.complete&&i.naturalWidth>0})(),
      apk:document.querySelector('.footer-apk-link')?.getAttribute('href'),old:!!document.querySelector('.footer-app-buttons > a.footer-app-button')})`);
    // iPhone app on hold (owner, 2026-12-23): no "coming soon" button
    const ios = await t.ev(`/iphone|\\bios\\b|app store/i.test(document.querySelector('footer')?.innerText ?? 'app store')`);
    check("footer: no iPhone app button", ios === false, String(ios));
    check("footer: Google Play badge + small APK link", f.badge === PLAY && f.img && f.apk?.endsWith("/downloads/bhakthi-bookshelf.apk") && !f.old, JSON.stringify(f));
    await t.close();
  }
}

// 2h. Admin portal (read-only), when credentials are given
if (process.env.ADMIN_PHONE && process.env.ADMIN_PASSWORD) {
  const res = await fetch(BASE + "/api/admin/login", {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ phone: process.env.ADMIN_PHONE, password: process.env.ADMIN_PASSWORD }),
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  const kv = setCookie.map((c) => c.split(";")[0]).find((c) => c.includes("admin"));
  check("admin login", res.ok && !!kv, `status ${res.status}`);
  if (kv) {
    const [name, value] = kv.split("=");
    const t = await openTab({ cookies: [{ name, value }] });
    for (const p of ["/admin", "/admin/books", "/admin/orders", "/admin/customers", "/admin/reports",
      "/admin/subscriptions", "/admin/announcements", "/admin/festivals", "/admin/settings", "/admin/promoters",
      "/admin/newsletter", "/admin/contact-messages", "/admin/books/add"]) {
      await t.go(p);
      const where = await t.ev("location.pathname");
      check(`admin ${p} opens`, where === p && t.errors.length === 0, where !== p ? `redirected to ${where}` : t.errors[0] ?? "");
    }
    await t.close();
  }
} else {
  pass("admin portal", "skipped — set ADMIN_PHONE/ADMIN_PASSWORD to include it");
}

proc.kill();
await new Promise((r) => { proc.once("exit", r); setTimeout(r, 3000); });
try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome still flushing — temp dir, harmless */ }
finish();

function finish() {
  const bad = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.warn ? "WARN" : r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? `  — ${r.detail}` : ""}`);
  console.log(`\n${results.length - bad.length}/${results.length} passed against ${BASE}${bad.length ? `  —  ${bad.length} FAILED` : ""}`);
  process.exit(bad.length ? 1 : 0);
}
