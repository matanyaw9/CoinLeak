-- Shared expenses from Splitwise (spec 65).
--
-- 1. Money accounts get a fourth kind, 'shared': one per Splitwise group. It
--    never syncs. SQLite cannot change a CHECK in place, so `accounts` is
--    rebuilt with every row and id kept, as 0010 did.
--
-- 2. A shared row is an ordinary transaction whose amount is the user's share.
--    What Splitwise said about it sits beside it.
--
-- 3. An expense the user paid is matched to the bank, card or cash row it is.
--    That row then counts as the user's share, and the shared row is hidden.

PRAGMA defer_foreign_keys = ON;

CREATE TEMP TABLE saved_accounts AS SELECT * FROM accounts;

DROP TABLE accounts;

CREATE TABLE accounts (
  id             INTEGER PRIMARY KEY,
  provider       TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('bank', 'card', 'cash', 'shared')),
  account_number TEXT NOT NULL,
  name           TEXT,
  card_mode      TEXT CHECK (card_mode IN ('credit', 'debit')),
  balance        INTEGER,
  last_synced_at TEXT,
  created_at     TEXT NOT NULL,
  sync_enabled   INTEGER NOT NULL DEFAULT 1 CHECK (sync_enabled IN (0, 1)),
  UNIQUE (provider, account_number),
  CHECK ((kind = 'card') = (card_mode IS NOT NULL)),
  -- The cash wallet and shared groups never sync.
  CHECK (kind NOT IN ('cash', 'shared') OR sync_enabled = 0)
) STRICT;

INSERT INTO accounts (id, provider, kind, account_number, name, card_mode, balance, last_synced_at, created_at, sync_enabled)
SELECT id, provider, kind, account_number, name, card_mode, balance, last_synced_at, created_at, sync_enabled
FROM saved_accounts ORDER BY id;

DROP TABLE saved_accounts;

CREATE UNIQUE INDEX accounts_one_cash_wallet ON accounts (kind) WHERE kind = 'cash';

-- `me` is the name of the user's own column in the export. Nobody else's is kept.
CREATE TABLE shared_groups (
  account_id  INTEGER PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
  me          TEXT NOT NULL,
  -- Expenses before this day are left out: the bank history starts here.
  start_date  TEXT NOT NULL,
  imported_at TEXT NOT NULL
) STRICT;

-- `balance` is what the user is owed (above zero) or owes, in hundredths of
-- the currency. `rate` is shekels for one unit in ten-thousandths (4.2 is
-- 42000): `rate` typed by the user, which wins, and `auto_rate` from the
-- user's own card purchases at the time. Both null for ILS.
CREATE TABLE shared_currencies (
  account_id INTEGER NOT NULL REFERENCES shared_groups (account_id) ON DELETE CASCADE,
  currency   TEXT NOT NULL,
  balance    INTEGER NOT NULL,
  rate       INTEGER CHECK (rate > 0),
  auto_rate  INTEGER CHECK (auto_rate > 0),
  PRIMARY KEY (account_id, currency)
) STRICT;

-- The CoinLeak category for each of Splitwise's own. The name '' is where
-- the ones nobody chose for go.
CREATE TABLE shared_categories (
  name        TEXT PRIMARY KEY,
  category_id INTEGER REFERENCES categories (id) ON DELETE SET NULL
) STRICT;

CREATE INDEX shared_categories_category ON shared_categories (category_id);

-- Amounts in hundredths of `currency`. `paid` is null when the file cannot say.
CREATE TABLE shared_expenses (
  transaction_id INTEGER PRIMARY KEY REFERENCES transactions (id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('expense', 'payment')),
  category       TEXT NOT NULL,
  currency       TEXT NOT NULL,
  cost           INTEGER NOT NULL,
  net            INTEGER NOT NULL,
  paid           INTEGER,
  -- 'auto': CoinLeak may match it. 'ask': the user undid a match, so only they
  -- match it. 'own': the user said its payment is not in CoinLeak.
  matching       TEXT NOT NULL DEFAULT 'auto' CHECK (matching IN ('auto', 'ask', 'own'))
) STRICT;

-- The bank, card or cash row that is an expense or settle-up from the group.
-- `counted` is what that row counts as instead of its amount: minus the user's
-- share, or 0 for a settle-up.
CREATE TABLE shared_links (
  bank_id   INTEGER PRIMARY KEY REFERENCES transactions (id) ON DELETE CASCADE,
  shared_id INTEGER NOT NULL UNIQUE REFERENCES shared_expenses (transaction_id) ON DELETE CASCADE,
  counted   INTEGER NOT NULL
) STRICT;
