-- Import a bank's or card's own file (spec 72).
--
-- 1. `transactions.source` gets a third value, 'file': a row read from such a
--    file. SQLite cannot change a CHECK in place, so the column is made again.
--    The cash trigger of 0020 reads it, so it is dropped and made again too.
--
-- 2. `file_layouts` remembers, per header row, which column holds what and
--    which account the file is of.

DROP TRIGGER transactions_manual_paid_with;

ALTER TABLE transactions ADD COLUMN source_new TEXT NOT NULL DEFAULT 'sync' CHECK (source_new IN ('sync', 'manual', 'file'));
UPDATE transactions SET source_new = source WHERE source <> 'sync';
ALTER TABLE transactions DROP COLUMN source;
ALTER TABLE transactions RENAME COLUMN source_new TO source;

CREATE TRIGGER transactions_manual_paid_with AFTER INSERT ON transactions
WHEN NEW.source = 'manual' AND NEW.paid_with IS NULL
BEGIN
  UPDATE transactions SET paid_with = 'cash', paid_with_source = 'auto' WHERE id = NEW.id;
END;

-- `hash` is of the header row's cell texts; `mapping` is the choice as JSON.
CREATE TABLE file_layouts (
  hash       TEXT PRIMARY KEY,
  mapping    TEXT NOT NULL,
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  saved_at   TEXT NOT NULL
) STRICT;
