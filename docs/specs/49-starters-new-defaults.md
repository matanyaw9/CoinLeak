# 49 Starter lists find the new default categories (wave 22 fix)

## Goal

Migration 0018 (spec 48 B) gave new profiles a new category tree. The
starter lists (spec 13) find their category by its seeded parent and name,
so on a new profile none match and nothing is offered. Old profiles still
have the old tree and must keep working. One Sonnet agent.

Read first: `AGENTS.md`, this spec, `src/core/rules/starters.ts`,
`starter-places.ts`, their tests, and
`src/core/db/migrations/0018_new_default_categories.sql`.

**Owns:** `src/core/rules/starters.ts`, `starter-places.ts`, their tests.

1. Each starter list names its places in order: the new tree's place
   first, then the old one. The first that exists (seeded name, any case,
   under the seeded parent, same kind) is used. A top level place (no
   parent) must work too.

   | List today (old parent > name)      | New place                       |
   |-------------------------------------|---------------------------------|
   | Groceries & Shop > Groceries        | Groceries > Supermarket         |
   | Eating out & Treats > Coffee & Cafes| Eating out > Restaurants & cafes|
   | Eating out & Treats > Restaurants   | Eating out > Restaurants & cafes|
   | Transportation > Fuel               | Transportation > Car            |
   | Transportation > Parking            | Transportation > Car            |
   | Transportation > Transport          | Transportation > Public transport|
   | Health & Family > Health            | Health (top level)              |
   | Home & Bills > Bills & Utilities    | Home > Bills & utilities        |
   | Home & Bills > Subscriptions        | Personal > Subscriptions        |
   | Savings & Investments > Investments | Investments (top level)         |
   | Savings & Investments > Savings     | Savings (top level)             |

   Two lists may now land in the same category; their names then go to
   that category's one list rule, as when a user picks both today.
2. Tests: on a fresh database (new tree) every list is offered and adds
   its rules to the new place; on an old tree database (the existing
   `oldDefaults` helper) the old places still work; a renamed category is
   still skipped. `npm run check` green.
3. Own worktree, branch `wave22/starters`. Conventional commits. No merge,
   no push. Report at most 20 lines to `.claude/shots/REPORT.md`.
