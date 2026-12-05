-- "Paid with" (spec 55, F115): a label on a transaction saying how it was
-- paid (Cash, Bit, PayBox...). It is a label only: the row keeps its account
-- and every total stays as it is. Null means not set, for every existing row.
-- `paid_with_source` says who chose it: 'user' (never changed by a sync) or
-- 'auto' (guessed from the bank's text, or a cash row typed in).
ALTER TABLE transactions ADD COLUMN paid_with TEXT
  CHECK (paid_with IN ('cash', 'bit', 'paybox', 'card', 'transfer', 'standing_order', 'other'));
ALTER TABLE transactions ADD COLUMN paid_with_source TEXT
  CHECK (paid_with_source IN ('user', 'auto'));

-- Rows typed into the cash wallet before this were paid in cash.
UPDATE transactions SET paid_with = 'cash', paid_with_source = 'auto' WHERE source = 'manual';

-- A row typed into the cash wallet is paid in cash. A trigger, so every way
-- of adding one gets it.
CREATE TRIGGER transactions_manual_paid_with AFTER INSERT ON transactions
WHEN NEW.source = 'manual' AND NEW.paid_with IS NULL
BEGIN
  UPDATE transactions SET paid_with = 'cash', paid_with_source = 'auto' WHERE id = NEW.id;
END;
