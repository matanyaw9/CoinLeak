-- 1: a Splitwise expense nobody's payment is behind (spec 65), such as roommates
-- evening out the rent. All the user is owed for it counts as less spending.
-- Goes with matching = 'own': the Splitwise row is the transaction.
ALTER TABLE shared_expenses ADD COLUMN money_back INTEGER NOT NULL DEFAULT 0 CHECK (money_back IN (0, 1));
