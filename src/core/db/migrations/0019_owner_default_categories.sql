-- The owner's default categories (spec 50, F104): a new profile starts with
-- the tree the owner built by hand, in place of spec 48 B's draft.
--
-- Same guard as 0018: only on a profile just made. No transactions (trashed
-- ones count), no rules, no budget anywhere (a category's monthly budget or
-- the total), and every category name one of the old defaults (0018's list)
-- or of 0018's tree. Any other profile keeps its categories as they are.

CREATE TEMP TABLE fresh_profile AS
SELECT 1 AS ok
WHERE NOT EXISTS (SELECT 1 FROM transactions)
  AND NOT EXISTS (SELECT 1 FROM rules)
  AND NOT EXISTS (SELECT 1 FROM categories WHERE monthly_budget IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'budgetTotal')
  AND NOT EXISTS (
    SELECT 1 FROM categories
    WHERE name COLLATE NOCASE NOT IN (
      -- 0018's list: the defaults before it
      'Groceries & Shop', 'Groceries', 'Local shop', 'Eating out & Treats', 'Restaurants', 'Coffee & Cafes',
      'Bars', 'Small treats', 'Shopping', 'Online shopping', 'Clothes & Shoes', 'Other shopping',
      'Transportation', 'Transport', 'Travel', 'Fuel', 'Parking', 'Taxi & rides', 'Tolls', 'Car repairs',
      'Car insurance', 'Car license & test', 'Lifestyle', 'Entertainment', 'Personal Care', 'Sports & Hobbies',
      'Vacation', 'Impulsive buying', 'Home & Bills', 'Bills & Utilities', 'Home', 'Insurance', 'Subscriptions',
      'Health & Family', 'Health', 'Education', 'Kids & Childcare', 'Pet Care', 'Work', 'Work equipment',
      'Work travel', 'Work meals', 'Courses & training', 'Money Movement', 'Cash & ATM', 'Transfers',
      'Gifts & Donations', 'Fees & Taxes', 'Salary', 'Freelance & Side Income', 'Investment Income',
      'Refunds & Reimbursements', 'Savings & Investments', 'Savings', 'Investments',
      -- 0018's own tree
      'Eating out', 'Fun', 'Personal', 'Family & gifts', 'Fees & taxes', 'Side income', 'Refunds',
      'Gifts received', 'Other income', 'Between my accounts', 'Cash withdrawals', 'Supermarket',
      'Local groceries', 'Specialty food', 'Restaurants & cafes', 'Delivery', 'Rent', 'Bills & utilities',
      'Arnona & building', 'Home & furniture', 'Public transport', 'Car', 'Taxis', 'Clothes & shoes',
      'Sports & hobbies', 'Personal care', 'Kids', 'Pets', 'Gifts & donations'
    )
  );

-- Home's chart picks name old category ids; they go with the old tree.
DELETE FROM settings WHERE key = 'homeCurveCategories' AND EXISTS (SELECT 1 FROM fresh_profile);
DELETE FROM categories WHERE EXISTS (SELECT 1 FROM fresh_profile);

-- Groups, income and transfer categories first, then what sits inside them.
-- Colors the owner left open are soft ones in the style of the rest.
INSERT INTO categories (parent_id, name, kind, emoji, color, sort_order)
SELECT NULL, c.name, c.kind, c.emoji, c.color, c.sort_order
FROM (
            SELECT 'Groceries & Shop' AS name, 'expense' AS kind, '🧺' AS emoji, '#8DBF7F' AS color, 1 AS sort_order
  UNION ALL SELECT 'Eating out & Treats', 'expense', '🍔', '#E7A875', 2
  UNION ALL SELECT 'Shopping', 'expense', '🛍️', '#DCB87A', 3
  UNION ALL SELECT 'Transportation', 'expense', '🚗', '#7D90CA', 4
  UNION ALL SELECT 'Lifestyle', 'expense', '✨', '#D692BF', 5
  UNION ALL SELECT 'Home & Bills', 'expense', '🏠', '#A4C386', 6
  UNION ALL SELECT 'Health & Family', 'expense', '🩷', '#65C1D1', 7
  UNION ALL SELECT 'Work', 'expense', '🧰', '#8FA6B8', 8
  UNION ALL SELECT 'Others', 'expense', '🔄', '#A2ABBB', 9
  UNION ALL SELECT 'Vacation', 'expense', '🏖️', '#6CC4C9', 10
  UNION ALL SELECT 'Salary', 'income', '💼', '#85B59A', 101
  UNION ALL SELECT 'Freelance & Side Income', 'income', '🧑‍💻', '#C0D582', 102
  UNION ALL SELECT 'Investment Income', 'income', '📈', '#7B85C9', 103
  UNION ALL SELECT 'Refunds & Reimbursements', 'income', '💵', '#7DC8B3', 104
  UNION ALL SELECT 'Miluim', 'income', '🪖', '#9DB88A', 105
  UNION ALL SELECT 'Savings & Investments', 'transfer', '🏦', '#8FB8C9', 51
) AS c
WHERE EXISTS (SELECT 1 FROM fresh_profile) AND NOT EXISTS (SELECT 1 FROM categories);

-- Level 2: what sits inside a group (Public Transport's own children come after).
INSERT INTO categories (parent_id, name, kind, emoji, color, sort_order)
SELECT p.id, c.name, c.kind, c.emoji, c.color, c.sort_order
FROM (
            SELECT 'Groceries & Shop' AS parent, 'Groceries' AS name, 'expense' AS kind, '🛒' AS emoji, '#81B482' AS color, 1 AS sort_order
  UNION ALL SELECT 'Groceries & Shop', 'Local shop', 'expense', '🏪', '#A6C98C', 2
  UNION ALL SELECT 'Groceries & Shop', 'Specialty food', 'expense', '🧀', '#A9BE78', 3
  UNION ALL SELECT 'Eating out & Treats', 'Restaurants', 'expense', '🍽️', '#E89B80', 2
  UNION ALL SELECT 'Eating out & Treats', 'Cafes', 'expense', '☕', '#A57B5B', 3
  UNION ALL SELECT 'Eating out & Treats', 'Bars', 'expense', '🍺', '#D9A05B', 4
  UNION ALL SELECT 'Eating out & Treats', 'Small treats', 'expense', '🍦', '#E8B4A0', 5
  UNION ALL SELECT 'Shopping', 'Online shopping', 'expense', '📦', '#C9A86A', 1
  UNION ALL SELECT 'Shopping', 'Clothes & Shoes', 'expense', '👟', '#D49A8A', 2
  UNION ALL SELECT 'Shopping', 'Other shopping', 'expense', '🏷️', '#DCB87A', 3
  UNION ALL SELECT 'Shopping', 'Tech', 'expense', '💻', '#9CB4D4', 4
  UNION ALL SELECT 'Transportation', 'Public Transport', 'expense', '🚌', '#65AFD2', 1
  UNION ALL SELECT 'Transportation', 'Fuel', 'expense', '⛽', '#8E9BD8', 3
  UNION ALL SELECT 'Transportation', 'Parking', 'expense', '🅿️', '#9AA8C4', 4
  UNION ALL SELECT 'Transportation', 'Taxi', 'expense', '🚕', '#7AA7D9', 5
  UNION ALL SELECT 'Transportation', 'Tolls', 'expense', '🛣️', '#6E86B8', 8
  UNION ALL SELECT 'Transportation', 'Car repairs', 'expense', '🔧', '#8A86C8', 9
  UNION ALL SELECT 'Transportation', 'Car insurance', 'expense', '☂️', '#7C9CC6', 10
  UNION ALL SELECT 'Transportation', 'Car license & test', 'expense', '📋', '#95A0CF', 11
  UNION ALL SELECT 'Lifestyle', 'Entertainment', 'expense', '🎬', '#E499A4', 2
  UNION ALL SELECT 'Lifestyle', 'Personal Care', 'expense', '💇', '#D5A4D7', 3
  UNION ALL SELECT 'Lifestyle', 'Sports & Hobbies', 'expense', '⚽', '#7BB36B', 4
  UNION ALL SELECT 'Lifestyle', 'Impulsive buying', 'expense', '⚡', '#E58FA0', 6
  UNION ALL SELECT 'Home & Bills', 'Bills & Utilities', 'expense', '🧾', '#B8A98F', 1
  UNION ALL SELECT 'Home & Bills', 'Home Rent', 'expense', '🛋️', '#D3A96F', 2
  UNION ALL SELECT 'Home & Bills', 'Insurance', 'expense', '🛡️', '#E59A99', 3
  UNION ALL SELECT 'Home & Bills', 'Subscriptions', 'expense', '🔁', '#AB9DDB', 4
  UNION ALL SELECT 'Health & Family', 'Health', 'expense', '🩺', '#75BCA3', 1
  UNION ALL SELECT 'Health & Family', 'Kids & Childcare', 'expense', '👶', '#E5D080', 3
  UNION ALL SELECT 'Health & Family', 'Pet Care', 'expense', '🐾', '#6EBFB5', 4
  UNION ALL SELECT 'Health & Family', 'Pharmacy', 'expense', '🧴', '#B7A6DC', 5
  UNION ALL SELECT 'Work', 'Work equipment', 'expense', '💻', '#8EA3C9', 1
  UNION ALL SELECT 'Work', 'Work travel', 'expense', '🧳', '#7FB2C2', 2
  UNION ALL SELECT 'Work', 'Work meals', 'expense', '🥪', '#C9B27F', 3
  UNION ALL SELECT 'Work', 'Courses & training', 'expense', '📚', '#A59BD3', 4
  UNION ALL SELECT 'Others', 'Cash & ATM', 'expense', '🏧', '#DBC27F', 1
  UNION ALL SELECT 'Others', 'Transfers', 'expense', '💸', '#A2AAC2', 2
  UNION ALL SELECT 'Others', 'Gifts & Donations', 'expense', '🎁', '#D67BAA', 3
  UNION ALL SELECT 'Others', 'Fees & Taxes', 'expense', '🏛️', '#C29B6F', 4
  UNION ALL SELECT 'Others', 'Interest', 'expense', '📉', '#B9A5C9', 5
  UNION ALL SELECT 'Others', 'Education', 'expense', '🎓', '#94A0DD', 6
  UNION ALL SELECT 'Vacation', 'Flight', 'expense', '✈️', '#64B8D2', 1
  UNION ALL SELECT 'Vacation', 'Hotel', 'expense', '🏨', '#E0A98A', 2
  UNION ALL SELECT 'Vacation', 'Attractions', 'expense', '🎢', '#C9A0D8', 3
) AS c
JOIN categories p ON p.name = c.parent AND p.parent_id IS NULL AND p.kind = 'expense'
WHERE EXISTS (SELECT 1 FROM fresh_profile);

-- Transfer kind: Savings and Investments inside their group.
INSERT INTO categories (parent_id, name, kind, emoji, color, sort_order)
SELECT p.id, c.name, 'transfer', c.emoji, c.color, c.sort_order
FROM (
            SELECT 'Savings' AS name, '🐷' AS emoji, '#86BFA8' AS color, 1 AS sort_order
  UNION ALL SELECT 'Investments', '📊', '#8E9BD0', 2
) AS c
JOIN categories p ON p.name = 'Savings & Investments' AND p.parent_id IS NULL AND p.kind = 'transfer'
WHERE EXISTS (SELECT 1 FROM fresh_profile);

-- Level 3: Bus and Train inside Public Transport.
INSERT INTO categories (parent_id, name, kind, emoji, color, sort_order)
SELECT p.id, c.name, 'expense', c.emoji, c.color, c.sort_order
FROM (
            SELECT 'Bus' AS name, '🚍' AS emoji, '#5BA4CC' AS color, 1 AS sort_order
  UNION ALL SELECT 'Train', '🚆', '#74BEDA', 2
) AS c
JOIN categories p ON p.name = 'Public Transport' AND p.kind = 'expense'
WHERE EXISTS (SELECT 1 FROM fresh_profile);

DROP TABLE fresh_profile;
