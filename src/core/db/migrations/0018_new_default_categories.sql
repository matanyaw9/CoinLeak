-- New default categories (spec 48, F104): a new profile starts with the
-- owner's tree of names (two levels, plus the income and transfer kinds).
--
-- Only on a profile just made: no transactions (trashed ones count), no
-- rules, no budget anywhere (a category's monthly budget or the total), and
-- every category name still one the defaults after 0017 have. Any other
-- profile keeps its categories as they are.

CREATE TEMP TABLE fresh_profile AS
SELECT 1 AS ok
WHERE NOT EXISTS (SELECT 1 FROM transactions)
  AND NOT EXISTS (SELECT 1 FROM rules)
  AND NOT EXISTS (SELECT 1 FROM categories WHERE monthly_budget IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'budgetTotal')
  AND NOT EXISTS (
    SELECT 1 FROM categories
    WHERE name COLLATE NOCASE NOT IN (
      'Groceries & Shop', 'Groceries', 'Local shop', 'Eating out & Treats', 'Restaurants', 'Coffee & Cafes',
      'Bars', 'Small treats', 'Shopping', 'Online shopping', 'Clothes & Shoes', 'Other shopping',
      'Transportation', 'Transport', 'Travel', 'Fuel', 'Parking', 'Taxi & rides', 'Tolls', 'Car repairs',
      'Car insurance', 'Car license & test', 'Lifestyle', 'Entertainment', 'Personal Care', 'Sports & Hobbies',
      'Vacation', 'Impulsive buying', 'Home & Bills', 'Bills & Utilities', 'Home', 'Insurance', 'Subscriptions',
      'Health & Family', 'Health', 'Education', 'Kids & Childcare', 'Pet Care', 'Work', 'Work equipment',
      'Work travel', 'Work meals', 'Courses & training', 'Money Movement', 'Cash & ATM', 'Transfers',
      'Gifts & Donations', 'Fees & Taxes', 'Salary', 'Freelance & Side Income', 'Investment Income',
      'Refunds & Reimbursements', 'Savings & Investments', 'Savings', 'Investments'
    )
  );

-- Home's chart picks name old category ids; they go with the old tree.
DELETE FROM settings WHERE key = 'homeCurveCategories' AND EXISTS (SELECT 1 FROM fresh_profile);
DELETE FROM categories WHERE EXISTS (SELECT 1 FROM fresh_profile);

-- Groups, income and transfer categories first, then what sits inside the groups.
INSERT INTO categories (parent_id, name, kind, emoji, color, sort_order)
SELECT NULL, c.name, c.kind, c.emoji, c.color, c.sort_order
FROM (
            SELECT 'Groceries' AS name, 'expense' AS kind, '🧺' AS emoji, '#8DBF7F' AS color, 1 AS sort_order
  UNION ALL SELECT 'Eating out', 'expense', '🍔', '#E7A875', 2
  UNION ALL SELECT 'Home', 'expense', '🏠', '#A4C386', 3
  UNION ALL SELECT 'Transportation', 'expense', '🚗', '#7D90CA', 4
  UNION ALL SELECT 'Shopping', 'expense', '🛍️', '#DCB87A', 5
  UNION ALL SELECT 'Fun', 'expense', '🎉', '#D692BF', 6
  UNION ALL SELECT 'Personal', 'expense', '🧴', '#B49AD6', 7
  UNION ALL SELECT 'Health', 'expense', '🩺', '#75BCA3', 8
  UNION ALL SELECT 'Family & gifts', 'expense', '👪', '#E6C47A', 9
  UNION ALL SELECT 'Fees & taxes', 'expense', '🏛️', '#C29B6F', 10
  UNION ALL SELECT 'Salary', 'income', '💼', '#85B59A', 101
  UNION ALL SELECT 'Side income', 'income', '🧑‍💻', '#C0D582', 102
  UNION ALL SELECT 'Refunds', 'income', '💵', '#7DC8B3', 103
  UNION ALL SELECT 'Gifts received', 'income', '🎀', '#E0A9C0', 104
  UNION ALL SELECT 'Other income', 'income', '💰', '#A9C98A', 105
  UNION ALL SELECT 'Savings', 'transfer', '🐷', '#86BFA8', 51
  UNION ALL SELECT 'Investments', 'transfer', '📊', '#8E9BD0', 52
  UNION ALL SELECT 'Between my accounts', 'transfer', '🔀', '#8FB8C9', 53
  UNION ALL SELECT 'Cash withdrawals', 'transfer', '🏧', '#DBC27F', 54
) AS c
WHERE EXISTS (SELECT 1 FROM fresh_profile) AND NOT EXISTS (SELECT 1 FROM categories);

INSERT INTO categories (parent_id, name, kind, emoji, color, sort_order)
SELECT p.id, c.name, 'expense', c.emoji, c.color, c.sort_order
FROM (
            SELECT 'Groceries' AS parent, 'Supermarket' AS name, '🛒' AS emoji, '#81B482' AS color, 1 AS sort_order
  UNION ALL SELECT 'Groceries', 'Local groceries', '🏪', '#A6C98C', 2
  UNION ALL SELECT 'Groceries', 'Specialty food', '🧀', '#A9BE78', 3
  UNION ALL SELECT 'Eating out', 'Restaurants & cafes', '🍽️', '#E89B80', 1
  UNION ALL SELECT 'Eating out', 'Delivery', '🛵', '#E8B07A', 2
  UNION ALL SELECT 'Eating out', 'Small treats', '🍦', '#E8B4A0', 3
  UNION ALL SELECT 'Home', 'Rent', '🔑', '#9CBF7C', 1
  UNION ALL SELECT 'Home', 'Bills & utilities', '🧾', '#B8A98F', 2
  UNION ALL SELECT 'Home', 'Arnona & building', '🏢', '#C2B08A', 3
  UNION ALL SELECT 'Home', 'Home & furniture', '🛋️', '#D3A96F', 4
  UNION ALL SELECT 'Transportation', 'Public transport', '🚌', '#65AFD2', 1
  UNION ALL SELECT 'Transportation', 'Car', '🚙', '#8E9BD8', 2
  UNION ALL SELECT 'Transportation', 'Taxis', '🚕', '#7A8FD4', 3
  UNION ALL SELECT 'Shopping', 'Clothes & shoes', '👟', '#D49A8A', 1
  UNION ALL SELECT 'Shopping', 'Online shopping', '📦', '#C9A86A', 2
  UNION ALL SELECT 'Shopping', 'Other shopping', '🏷️', '#D8C08A', 3
  UNION ALL SELECT 'Fun', 'Entertainment', '🎬', '#E499A4', 1
  UNION ALL SELECT 'Fun', 'Vacation', '🏖️', '#6CC4C9', 2
  UNION ALL SELECT 'Fun', 'Sports & hobbies', '⚽', '#7BB36B', 3
  UNION ALL SELECT 'Personal', 'Personal care', '💇', '#D5A4D7', 1
  UNION ALL SELECT 'Personal', 'Subscriptions', '🔁', '#AB9DDB', 2
  UNION ALL SELECT 'Personal', 'Education', '🎓', '#94A0DD', 3
  UNION ALL SELECT 'Family & gifts', 'Kids', '👶', '#E5D080', 1
  UNION ALL SELECT 'Family & gifts', 'Pets', '🐾', '#6EBFB5', 2
  UNION ALL SELECT 'Family & gifts', 'Gifts & donations', '🎁', '#D67BAA', 3
) AS c
JOIN categories p ON p.name = c.parent AND p.parent_id IS NULL AND p.kind = 'expense'
WHERE EXISTS (SELECT 1 FROM fresh_profile);

DROP TABLE fresh_profile;
