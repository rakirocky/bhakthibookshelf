import "server-only";

import { after } from "next/server";

import { db } from "../db/db";
import { getSellableBooks } from "../repositories/bookRepository";
import {
  bookProductId,
  clearPlayProductsCache,
  isGooglePlayConfigured,
  parseProductId,
  PLAY_PACKAGE,
  playApi,
} from "./googlePlayService";

/**
 * Keeps Google Play's one-time products equal to the published books:
 *   new book / new title / new price  → product created or updated
 *   unpublished or deleted book       → product deactivated (never deleted:
 *                                       past buyers keep their purchase)
 *
 * Every run compares the whole catalogue and changes only what differs, so
 * a run that failed (Google down, worker restarted) is repaired by the next
 * admin save or by the Sync button. Only book_<id> products are touched —
 * the lifetime plan and anything made by hand in Play Console are not.
 *
 * Products are put ON SALE only when GOOGLE_PLAY_SYNC_ACTIVATE=1. Without
 * it new products stay DRAFT, so nothing sells before the payments profile
 * is verified.
 */

const PURCHASE_OPTION = "buy";
const LANGUAGE = "en-IN";
const REGION = "IN";
const REGIONS_VERSION = "2022/02";
const TITLE_MAX = 55; // Play limit
const TIMEOUT_MS = 20_000;
const BATCH = 100; // Google's limit per state-change request
// One save takes at most one book off sale. Far more than that means the
// book list is wrong (empty table, wrong database) — stop, don't delist.
const MAX_DEACTIVATIONS = 20;

type Money = { currencyCode?: string; units?: string; nanos?: number };
type PlayProduct = {
  productId: string;
  listings?: { languageCode?: string; title?: string; description?: string }[];
  purchaseOptions?: {
    purchaseOptionId?: string;
    state?: string;
    regionalPricingAndAvailabilityConfigs?: {
      regionCode?: string;
      price?: Money;
      availability?: string;
    }[];
  }[];
};

type WantedProduct = { productId: string; title: string; paise: number };

type Plan = {
  books: number;
  create: WantedProduct[];
  update: WantedProduct[];
  activate: string[];
  deactivate: string[];
};

export type PlaySyncReport = {
  books: number;
  onSale: boolean;
  created: number;
  updated: number;
  activated: number;
  deactivated: number;
  errors: string[];
};

export type PlaySyncStatus = {
  books: number;
  onSale: boolean;
  /** changes still to be sent; 0 = Google Play matches the site */
  pending: number;
};

const salesEnabled = () => process.env.GOOGLE_PLAY_SYNC_ACTIVATE === "1";

const productsPath = (name: string) =>
  `/applications/${encodeURIComponent(PLAY_PACKAGE)}/${name}`;

async function call(path: string, init?: RequestInit) {
  const res = await playApi(path, {
    ...init,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Google ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {}; // empty list = 204, no body
}

async function listProducts(): Promise<Map<string, PlayProduct>> {
  const all = new Map<string, PlayProduct>();
  let pageToken = "";
  do {
    const qs = new URLSearchParams({ pageSize: "1000" });
    if (pageToken) qs.set("pageToken", pageToken);
    const data = await call(productsPath(`oneTimeProducts?${qs}`));
    for (const p of (data.oneTimeProducts ?? []) as PlayProduct[]) {
      all.set(p.productId, p);
    }
    pageToken = data.nextPageToken ?? "";
  } while (pageToken);
  return all;
}

const buyOption = (p: PlayProduct) =>
  p.purchaseOptions?.find((o) => o.purchaseOptionId === PURCHASE_OPTION);

function matches(p: PlayProduct, want: WantedProduct) {
  const title = p.listings?.find((l) => l.languageCode === LANGUAGE)?.title;
  const price = buyOption(p)?.regionalPricingAndAvailabilityConfigs?.find(
    (c) => c.regionCode === REGION
  )?.price;
  const paise =
    Number(price?.units ?? 0) * 100 + Math.round((price?.nanos ?? 0) / 1e7);
  return title === want.title && paise === want.paise;
}

async function buildPlan(): Promise<Plan> {
  const products = await listProducts();
  const books = await getSellableBooks();

  const wanted = new Map<string, WantedProduct>();
  for (const b of books) {
    const title = b.title.trim().slice(0, TITLE_MAX).trim();
    const paise = Math.round(b.price * 100);
    if (!title || !(paise > 0)) continue; // a free book can't be a Play product
    const productId = bookProductId(b.id);
    wanted.set(productId, { productId, title, paise });
  }

  const plan: Plan = {
    books: books.length,
    create: [],
    update: [],
    activate: [],
    deactivate: [],
  };
  for (const want of wanted.values()) {
    const existing = products.get(want.productId);
    if (!existing) plan.create.push(want);
    else if (!matches(existing, want)) plan.update.push(want);

    const active = existing && buyOption(existing)?.state === "ACTIVE";
    if (salesEnabled() && !active) plan.activate.push(want.productId);
  }
  for (const p of products.values()) {
    if (parseProductId(p.productId)?.kind !== "book") continue;
    if (!wanted.has(p.productId) && buyOption(p)?.state === "ACTIVE") {
      plan.deactivate.push(p.productId);
    }
  }
  return plan;
}

async function upsertProduct({ productId, title, paise }: WantedProduct) {
  const qs = new URLSearchParams({
    allowMissing: "true",
    "regionsVersion.version": REGIONS_VERSION,
    updateMask: "listings,purchaseOptions",
  });
  // patch really is lowercase "onetimeproducts" in Google's API
  await call(productsPath(`onetimeproducts/${productId}?${qs}`), {
    method: "PATCH",
    body: JSON.stringify({
      packageName: PLAY_PACKAGE,
      productId,
      listings: [
        {
          languageCode: LANGUAGE,
          title,
          description: "Digital book from Bhakthi Bookshelf",
        },
      ],
      purchaseOptions: [
        {
          purchaseOptionId: PURCHASE_OPTION,
          buyOption: { legacyCompatible: true },
          regionalPricingAndAvailabilityConfigs: [
            {
              regionCode: REGION,
              price: {
                currencyCode: "INR",
                units: String(Math.floor(paise / 100)),
                nanos: (paise % 100) * 1e7,
              },
              availability: "AVAILABLE",
            },
          ],
        },
      ],
    }),
  });
}

async function setStates(productIds: string[], active: boolean) {
  const key = active
    ? "activatePurchaseOptionRequest"
    : "deactivatePurchaseOptionRequest";
  for (let i = 0; i < productIds.length; i += BATCH) {
    await call(
      productsPath("oneTimeProducts/-/purchaseOptions:batchUpdateStates"),
      {
        method: "POST",
        body: JSON.stringify({
          requests: productIds.slice(i, i + BATCH).map((productId) => ({
            [key]: {
              packageName: PLAY_PACKAGE,
              productId,
              purchaseOptionId: PURCHASE_OPTION,
            },
          })),
        }),
      }
    );
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function runSync(): Promise<PlaySyncReport> {
  // One run at a time across both pm2 workers. The book list is read after
  // the lock is held, so an older run can never overwrite a newer price.
  const lock = await db.connect();
  try {
    await lock.query("SELECT pg_advisory_lock(hashtext('play-catalogue-sync'))");

    const plan = await buildPlan();
    const report: PlaySyncReport = {
      books: plan.books,
      onSale: salesEnabled(),
      created: 0,
      updated: 0,
      activated: 0,
      deactivated: 0,
      errors: [],
    };

    const failed = new Set<string>();
    for (const [kind, list] of [
      ["created", plan.create],
      ["updated", plan.update],
    ] as const) {
      for (const product of list) {
        try {
          await upsertProduct(product);
          report[kind]++;
        } catch (e) {
          // one bad book must not hold back the others
          failed.add(product.productId);
          report.errors.push(`${product.productId}: ${message(e)}`);
        }
      }
    }

    // never sell at a price we couldn't send
    const activate = plan.activate.filter((id) => !failed.has(id));
    try {
      await setStates(activate, true);
      report.activated = activate.length;
    } catch (e) {
      report.errors.push(`activate: ${message(e)}`);
    }

    if (plan.deactivate.length > MAX_DEACTIVATIONS) {
      report.errors.push(
        `Stopped: ${plan.deactivate.length} books would be taken off sale at once. Check the book list.`
      );
    } else {
      try {
        await setStates(plan.deactivate, false);
        report.deactivated = plan.deactivate.length;
      } catch (e) {
        report.errors.push(`deactivate: ${message(e)}`);
      }
    }

    clearPlayProductsCache();
    console.log("[play-sync]", JSON.stringify(report));
    return report;
  } finally {
    await lock
      .query("SELECT pg_advisory_unlock(hashtext('play-catalogue-sync'))")
      .catch(() => {});
    lock.release();
  }
}

// Saves made while a run is going share one follow-up run.
let running: Promise<PlaySyncReport> | null = null;
let queued: Promise<PlaySyncReport> | null = null;

export function syncPlayCatalogue(): Promise<PlaySyncReport> {
  if (!running) {
    running = runSync().finally(() => {
      running = null;
    });
    return running;
  }
  queued ??= running
    .catch(() => {})
    .then(() => {
      queued = null;
      return syncPlayCatalogue();
    });
  return queued;
}

/** Read-only: how far Google Play is from the site right now. */
export async function getPlaySyncStatus(): Promise<PlaySyncStatus> {
  const plan = await buildPlan();
  const changed = new Set([
    ...plan.create.map((p) => p.productId),
    ...plan.update.map((p) => p.productId),
    ...plan.activate,
    ...plan.deactivate,
  ]);
  return { books: plan.books, onSale: salesEnabled(), pending: changed.size };
}

/** For admin book routes: the save answers at once, Google follows. */
export function syncPlayCatalogueAfterResponse() {
  if (!isGooglePlayConfigured()) return;
  after(async () => {
    try {
      await syncPlayCatalogue();
    } catch (error) {
      console.error("[play-sync] failed:", error);
    }
  });
}
