-- What the user decided about paybacks (spec 65).
--
-- `by_hand`: the user picked this settle-up for the line, so it may be of another
-- amount. A link CoinLeak made ends when the amounts stop agreeing. Nothing
-- says who made the links from before this, so they are kept as the user's.
ALTER TABLE shared_links ADD COLUMN by_hand INTEGER NOT NULL DEFAULT 0 CHECK (by_hand IN (0, 1));
UPDATE shared_links SET by_hand = 1;

-- Bank, card or cash rows the user said are not a payback: never linked by CoinLeak.
CREATE TABLE shared_freed (
  bank_id INTEGER PRIMARY KEY REFERENCES transactions (id) ON DELETE CASCADE
) STRICT;
