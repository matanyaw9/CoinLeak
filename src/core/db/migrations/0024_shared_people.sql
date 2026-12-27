-- Who else was in a Splitwise expense (spec 65), so the user can tell what it
-- was: [{"name", "net"}] of the others, net as in the file. Shown only on the
-- Splitwise page; never in a log, a report or the CSV export.
ALTER TABLE shared_expenses ADD COLUMN people TEXT NOT NULL DEFAULT '[]';

-- The day the last imported file was made, so an older one is not taken for news.
ALTER TABLE shared_groups ADD COLUMN exported_on TEXT;
