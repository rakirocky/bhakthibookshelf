import "server-only";

import { randomInt } from "node:crypto";

import { db } from "../db/db";

/**
 * Gift codes (migration 038). A PAID gift order gets one code per copy;
 * redeeming a code puts the book in the redeemer's library (ownership
 * queries in OrderRepository include redeemed codes of PAID gift orders).
 */

// no 0/O, 1/I/L — easy to read aloud and type from a printed card
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function newGiftCode(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `BB-${s.slice(0, 4)}-${s.slice(4)}`;
}

/** Normalises what a person typed: case, spaces, missing dashes. */
export function normaliseGiftCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[^0-9A-Z]/g, "");
  const body = raw.startsWith("BB") ? raw.slice(2) : raw;
  if (body.length !== 8 || [...body].some((c) => !ALPHABET.includes(c))) return null;
  return `BB-${body.slice(0, 4)}-${body.slice(4)}`;
}

export interface GiftCodeRow {
  code: string;
  book_id: number | null;
  book_title: string | null;
  redeemed_at: string | null;
  redeemed_by_name: string | null;
}

export interface GiftOrderSummary {
  id: number;
  order_number: string;
  payment_status: string;
  total_amount: string;
  created_at: string;
  gift_occasion: string | null;
  gift_from: string | null;
  gift_message: string | null;
  book_id: number | null;
  book_title: string;
  book_slug: string | null;
  cover_image: string | null;
  quantity: number;
  redeemed: number;
}

export type RedeemResult =
  | { ok: true; book: { id: number; slug: string; title: string } }
  | { ok: false; reason: "invalid" | "used" | "unpaid" | "book_gone" | "already_owned" | "own_code_used" };

export class GiftService {
  /**
   * Creates the missing codes for a PAID gift order (idempotent: safe to
   * call from verify, webhook and every page view — the order row is
   * locked while counting). Returns nothing for other orders.
   */
  static async ensureCodes(orderId: number): Promise<void> {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const { rows: orders } = await client.query(
        `SELECT id FROM orders WHERE id = $1 AND is_gift AND payment_status = 'PAID' FOR UPDATE`,
        [orderId]
      );
      if (orders.length === 0) {
        await client.query("ROLLBACK");
        return;
      }
      const { rows: items } = await client.query(
        `SELECT oi.book_id, oi.book_title, oi.quantity,
           (SELECT COUNT(*)::int FROM gift_codes g WHERE g.order_id = oi.order_id AND g.book_id IS NOT DISTINCT FROM oi.book_id) AS have
         FROM order_items oi WHERE oi.order_id = $1`,
        [orderId]
      );
      for (const item of items) {
        for (let i = item.have; i < Number(item.quantity); i++) {
          // retry on the (astronomically rare) duplicate code
          for (let attempt = 0; ; attempt++) {
            const code = newGiftCode();
            const res = await client.query(
              `INSERT INTO gift_codes (code, order_id, book_id, book_title)
               VALUES ($1, $2, $3, $4) ON CONFLICT (code) DO NOTHING`,
              [code, orderId, item.book_id, item.book_title]
            );
            if (res.rowCount === 1) break;
            if (attempt > 5) throw new Error("could not generate a unique gift code");
          }
        }
      }
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  static async codesForOrder(orderId: number): Promise<GiftCodeRow[]> {
    const { rows } = await db.query(
      `SELECT g.code, g.book_id, g.book_title, g.redeemed_at,
         c.name AS redeemed_by_name
       FROM gift_codes g
       LEFT JOIN customers c ON c.id = g.redeemed_by
       WHERE g.order_id = $1
       ORDER BY g.id`,
      [orderId]
    );
    return rows;
  }

  /** One gift order of this customer, by order number (null if not theirs). */
  static async orderForCustomer(orderNumber: string, customerId: number) {
    const { rows } = await db.query(
      `SELECT o.id, o.order_number, o.payment_status, o.total_amount, o.created_at,
         o.gift_occasion, o.gift_from, o.gift_message,
         oi.book_id, oi.book_title, b.slug AS book_slug, b.cover_image, oi.quantity
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id
       LEFT JOIN books b ON b.id = oi.book_id
       WHERE o.order_number = $1 AND o.customer_id = $2 AND o.is_gift
       LIMIT 1`,
      [orderNumber, customerId]
    );
    return (rows[0] as Omit<GiftOrderSummary, "redeemed"> | undefined) ?? null;
  }

  /** The customer's gift orders, newest first. */
  static async ordersForCustomer(customerId: number): Promise<GiftOrderSummary[]> {
    const { rows } = await db.query(
      `SELECT o.id, o.order_number, o.payment_status, o.total_amount, o.created_at,
         o.gift_occasion, o.gift_from, o.gift_message,
         oi.book_id, oi.book_title, b.slug AS book_slug, b.cover_image, oi.quantity,
         (SELECT COUNT(*)::int FROM gift_codes g WHERE g.order_id = o.id AND g.redeemed_at IS NOT NULL) AS redeemed
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id
       LEFT JOIN books b ON b.id = oi.book_id
       WHERE o.customer_id = $1 AND o.is_gift
       ORDER BY o.created_at DESC
       LIMIT 50`,
      [customerId]
    );
    return rows;
  }

  /** What a code is for, without using it (the /redeem preview). */
  static async lookup(code: string) {
    const { rows } = await db.query(
      `SELECT g.code, g.redeemed_at, g.redeemed_by, o.payment_status, o.gift_from, o.gift_occasion, o.gift_message,
         b.id AS book_id, b.slug, b.title, b.cover_image, b.published
       FROM gift_codes g
       JOIN orders o ON o.id = g.order_id
       LEFT JOIN books b ON b.id = g.book_id
       WHERE g.code = $1`,
      [code]
    );
    return (rows[0] as
      | {
          code: string;
          redeemed_at: string | null;
          redeemed_by: number | null;
          payment_status: string;
          gift_from: string | null;
          gift_occasion: string | null;
          gift_message: string | null;
          book_id: number | null;
          slug: string | null;
          title: string | null;
          cover_image: string | null;
          published: boolean | null;
        }
      | undefined) ?? null;
  }

  /** Uses a code for this customer. One transaction, code row locked. */
  static async redeem(code: string, customerId: number): Promise<RedeemResult> {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `SELECT g.id, g.redeemed_by, g.book_id, o.payment_status, b.slug, b.title
         FROM gift_codes g
         JOIN orders o ON o.id = g.order_id
         LEFT JOIN books b ON b.id = g.book_id
         WHERE g.code = $1
         FOR UPDATE OF g`,
        [code]
      );
      const g = rows[0];
      const fail = async (reason: Exclude<RedeemResult, { ok: true }>["reason"]): Promise<RedeemResult> => {
        await client.query("ROLLBACK");
        return { ok: false, reason };
      };
      if (!g) return fail("invalid");
      if (g.redeemed_by != null) return fail(Number(g.redeemed_by) === customerId ? "own_code_used" : "used");
      if (g.payment_status !== "PAID") return fail("unpaid");
      if (!g.book_id || !g.slug) return fail("book_gone");

      // Already owns it (bought, subscribed copy doesn't count): keep the
      // code unused so it can go to someone else.
      const { rows: owned } = await client.query(
        `SELECT 1 FROM orders o JOIN order_items oi ON oi.order_id = o.id
          WHERE o.customer_id = $1 AND o.payment_status = 'PAID' AND NOT o.is_gift AND oi.book_id = $2
         UNION ALL
         SELECT 1 FROM gift_codes x JOIN orders xo ON xo.id = x.order_id AND xo.payment_status = 'PAID'
          WHERE x.redeemed_by = $1 AND x.book_id = $2
         LIMIT 1`,
        [customerId, g.book_id]
      );
      if (owned.length > 0) return fail("already_owned");

      await client.query(
        `UPDATE gift_codes SET redeemed_by = $2, redeemed_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [g.id, customerId]
      );
      await client.query("COMMIT");
      return { ok: true, book: { id: Number(g.book_id), slug: g.slug, title: g.title } };
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }
}
