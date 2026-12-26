-- 1: the user said every expense of this name in the group is money back
-- (spec 65), so new ones in a later import are too. Asked each time, never assumed.
ALTER TABLE shared_expenses ADD COLUMN back_rule INTEGER NOT NULL DEFAULT 0 CHECK (back_rule IN (0, 1));
