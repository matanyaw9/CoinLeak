# 50 The owner's default categories (wave 22 fix)

## Goal

F104, owner 2026-12-05: the owner built the default categories by hand.
They replace the draft tree of spec 48 B for new profiles. One Sonnet
agent. Old migrations are never edited: this is a new migration 0019.

Read first: `AGENTS.md`, this spec,
`src/core/db/migrations/0018_new_default_categories.sql` and its test
`default-categories-migration.test.ts`, `src/core/demo/*`,
`src/core/rules/starter-places.ts` and `starters.ts` with their tests.

**Owns:** new `src/core/db/migrations/0019_owner_default_categories.sql`,
`default-categories-migration.test.ts`, `src/core/demo/*`,
`src/core/rules/starter-places.ts`, `starters.ts`, their tests, and any
test that only breaks on category names.

## The tree (name | emoji | color | sort order)

Colors marked `*` are a placeholder the owner left: pick a soft color in
the style of the others, different from its siblings. Interest's emoji
duplicates Transfers': pick another (for example 📉).

```
expense
  Groceries & Shop 🧺 #8DBF7F 1: Groceries 🛒 #81B482 1, Local shop 🏪 #A6C98C 2, Specialty food 🧀 #A9BE78 3
  Eating out & Treats 🍔 #E7A875 2: Restaurants 🍽️ #E89B80 2, Cafes ☕ #A57B5B 3, Bars 🍺 #D9A05B 4, Small treats 🍦 #E8B4A0 5
  Shopping 🛍️ #DCB87A 3: Online shopping 📦 #C9A86A 1, Clothes & Shoes 👟 #D49A8A 2, Other shopping 🏷️ #DCB87A 3, Tech 💻 * 4
  Transportation 🚗 #7D90CA 4: Public Transport 🚌 #65AFD2 1 (inside it: Bus 🚍 #5BA4CC 1, Train 🚆 #74BEDA 2),
    Fuel ⛽ #8E9BD8 3, Parking 🅿️ #9AA8C4 4, Taxi 🚕 * 5, Tolls 🛣️ #6E86B8 8, Car repairs 🔧 #8A86C8 9,
    Car insurance ☂️ #7C9CC6 10, Car license & test 📋 #95A0CF 11
  Lifestyle ✨ #D692BF 5: Entertainment 🎬 #E499A4 2, Personal Care 💇 #D5A4D7 3, Sports & Hobbies ⚽ #7BB36B 4, Impulsive buying ⚡ #E58FA0 6
  Home & Bills 🏠 #A4C386 6: Bills & Utilities 🧾 #B8A98F 1, Home Rent 🛋️ #D3A96F 2, Insurance 🛡️ #E59A99 3, Subscriptions 🔁 #AB9DDB 4
  Health & Family 🩷 #65C1D1 7: Health 🩺 #75BCA3 1, Kids & Childcare 👶 #E5D080 3, Pet Care 🐾 #6EBFB5 4, Pharmacy 🧴 * 5
  Work 🧰 #8FA6B8 8: Work equipment 💻 #8EA3C9 1, Work travel 🧳 #7FB2C2 2, Work meals 🥪 #C9B27F 3, Courses & training 📚 #A59BD3 4
  Others 🔄 #A2ABBB 9: Cash & ATM 🏧 #DBC27F 1, Transfers 💸 #A2AAC2 2, Gifts & Donations 🎁 #D67BAA 3, Fees & Taxes 🏛️ #C29B6F 4,
    Interest (new emoji) * 5, Education 🎓 #94A0DD 6
  Vacation 🏖️ * 10: Flight ✈️ #64B8D2 1, Hotel 🏨 * 2, Attractions 🎢 * 3
income (top level, no children)
  Salary 💼 #85B59A 101, Freelance & Side Income 🧑‍💻 #C0D582 102, Investment Income 📈 #7B85C9 103,
  Refunds & Reimbursements 💵 #7DC8B3 104, Miluim 🪖 * 105
transfer
  Savings & Investments 🏦 #8FB8C9 51: Savings 🐷 #86BFA8 1, Investments 📊 #8E9BD0 2
```

## Steps

1. Migration 0019 replaces all categories with this tree, with 0018's
   guard: only a profile just made (no transactions, trashed count; no
   rules; no budget anywhere), and every category name one of the old
   defaults (0018's list) or of 0018's tree. Clear `homeCurveCategories`
   when it replaces. Bus and Train sit at level 3 under Public Transport.
2. Tests: a fresh database has exactly this tree (update the 0018 test so
   it checks what 0018 alone did, by migrating to 18, and add 0019's);
   a profile with a transaction, a rule, a budget, or a renamed category
   keeps its categories.
3. Demo seed: every demo shop lands in this tree; most groups show
   spending; keep some uncategorized rows for the rule offer.
4. Starter lists: each list's first place becomes this tree's place, then
   the places it has today stay as fallbacks:
   Groceries & Shop > Groceries; Eating out & Treats > Cafes and >
   Restaurants; Transportation > Fuel, > Parking, > Public Transport;
   Health & Family > Health; Home & Bills > Bills & Utilities and >
   Subscriptions; Savings & Investments > Savings and > Investments. On a
   fresh database every list is offered.
5. `npm run check` green. Screenshot, light, Demo: the Categories page
   top (`COINLEAK_START_ROUTE=/categories`).
6. Own worktree, branch `wave22/owner-defaults`. Conventional commits. No
   merge, no push. Report at most 20 lines to `.claude/shots/REPORT.md`.
