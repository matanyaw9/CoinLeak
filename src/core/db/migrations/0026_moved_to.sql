-- Spec 66: the day the user put a row on. `date` stays as the bank, the card or
-- Splitwise gave it, because syncs and card bills go by it. Null: not moved.
ALTER TABLE transactions ADD COLUMN moved_to TEXT;
