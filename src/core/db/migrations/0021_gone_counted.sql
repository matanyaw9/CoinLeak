-- Count a dropped charge anyway (spec 59). The bank stopped reporting a pending
-- row (`gone_at`), and the user says it was real: `gone_counted` makes it count
-- like any other row. It is the user's choice: a sync never sets it, and only
-- clears it when the bank reports the row again. Off for every existing row.
ALTER TABLE transactions ADD COLUMN gone_counted INTEGER NOT NULL DEFAULT 0
  CHECK (gone_counted IN (0, 1));
