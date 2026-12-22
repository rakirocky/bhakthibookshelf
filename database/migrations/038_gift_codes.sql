-- Gift a book: a customer buys N copies of a book as gift codes (for a
-- housewarming, upanayana, wedding, pooja...). The purchase is a normal
-- order (invoice, GST number, emails, promoter credit, reports all
-- unchanged) flagged is_gift, so it does NOT put the book in the buyer's
-- own library. Each copy becomes one gift_codes row once the order is
-- PAID; whoever redeems a code at /redeem gets the book in their library.

ALTER TABLE orders ADD COLUMN IF NOT EXISTS is_gift BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_occasion VARCHAR(40);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_from VARCHAR(80);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_message VARCHAR(300);

CREATE TABLE IF NOT EXISTS gift_codes (
    id BIGSERIAL PRIMARY KEY,
    code VARCHAR(20) NOT NULL UNIQUE,
    order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    -- the book can later be deleted by admin; the code then can't be used
    book_id BIGINT REFERENCES books(id) ON DELETE SET NULL,
    book_title VARCHAR(255),
    redeemed_by BIGINT REFERENCES customers(id) ON DELETE SET NULL,
    redeemed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS gift_codes_order_idx ON gift_codes (order_id);
CREATE INDEX IF NOT EXISTS gift_codes_redeemed_by_idx ON gift_codes (redeemed_by);
