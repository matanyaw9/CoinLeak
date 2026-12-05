// The Demo profile's made-up world: its money accounts, the shops its cards
// pay, and the rules a person might have after a few months. All invented;
// only ordinary chain names, no real person, account or statement.

import type { ScrapedAccount } from "@shared/types";

export type DemoAccount = "bank" | "joint" | "everyday" | "online" | "old";

export const ACCOUNTS: Record<DemoAccount, Omit<ScrapedAccount, "transactions">> = {
  bank: { provider: "discount", accountNumber: "0000-123456", balance: 2_345_600 },
  // A second bank account, quiet: interest and fees. Its balance check shows a gap (spec 24).
  joint: { provider: "discount", accountNumber: "0000-778899", balance: 812_340 },
  everyday: { provider: "visaCal", accountNumber: "4821", balance: null },
  online: { provider: "visaCal", accountNumber: "7390", balance: null },
  // A card the user stopped syncing: its rows stay, it shows under Removed.
  old: { provider: "isracard", accountNumber: "5512", balance: null },
};

/** One kind of everyday card purchase: how often a month, and for how much (shekels). */
export interface Spend {
  category: string;
  /** The rule's name, when it is not the category's. */
  rule?: string;
  shops: string[];
  perMonth: [number, number];
  shekels: [number, number];
}

export const CARD_SPENDS: Spend[] = [
  { category: "Supermarket", shops: ["שופרסל דיל", "רמי לוי שיווק השקמה", "יוחננוף", "ויקטורי", "AM:PM"], perMonth: [7, 9], shekels: [58, 640] },
  { category: "Small treats", rule: "Coffee", shops: ["קפה קפה", "ארומה אספרסו בר", "קופיקס", "לנדוור"], perMonth: [8, 12], shekels: [14, 52] },
  { category: "Restaurants & cafes", rule: "Restaurants", shops: ["הבורגר הבא", "פיצה שמש"], perMonth: [2, 3], shekels: [62, 340] },
  { category: "Delivery", shops: ["WOLT", "תן ביס"], perMonth: [2, 4], shekels: [48, 160] },
  { category: "Car", rule: "Fuel", shops: ["פז אפליקציה", "דלק מוטורס", "סונול"], perMonth: [2, 3], shekels: [120, 360] },
  { category: "Car", rule: "Parking", shops: ["פנגו", "אחוזות החוף"], perMonth: [1, 3], shekels: [12, 48] },
  { category: "Small treats", rule: "Bars", shops: ["בירה בר", "הבר השכונתי"], perMonth: [0, 2], shekels: [48, 180] },
  { category: "Public transport", shops: ["רב-קו אונליין", "מוביט"], perMonth: [1, 3], shekels: [30, 110] },
  { category: "Clothes & shoes", shops: ["ZARA", "קסטרו", "H&M", "ACE"], perMonth: [1, 3], shekels: [79, 520] },
  { category: "Health", shops: ["סופר-פארם", "בי פארם"], perMonth: [1, 2], shekels: [24, 230] },
  { category: "Entertainment", shops: ["סינמה סיטי", "יס פלאנט"], perMonth: [0, 2], shekels: [62, 280] },
  { category: "Personal care", shops: ["מספרת השכונה"], perMonth: [0, 1], shekels: [80, 180] },
  { category: "Pets", shops: ["חיות ושות"], perMonth: [0, 1], shekels: [55, 190] },
];

/** A rule written with names; the seeder turns names into ids. */
export interface DemoRule {
  name: string;
  category?: string;
  exclude?: boolean;
  enabled?: boolean;
  join?: "all" | "any";
  contains?: string[];
  startsWith?: string[];
  equals?: string[];
  regex?: string;
  account?: DemoAccount;
  direction?: "in" | "out";
}

// One list rule per kind of shop, plus a few with several conditions, an
// exclude rule, and one switched off.
export const RULES: DemoRule[] = [
  { name: "Salary", category: "Salary", equals: ["משכורת"], account: "bank", direction: "in" },
  { name: "Savings transfers", exclude: true, startsWith: ["העברה לחשבון חיסכון"] },
  { name: "Rent", category: "Rent", equals: ["שכר דירה"] },
  { name: "Bills", category: "Bills & utilities", contains: ["פלאפון", "חברת החשמל", "מי אביבים", "הראל ביטוח"] },
  { name: "Arnona", category: "Arnona & building", contains: ["עיריית"] },
  { name: "Streaming", category: "Subscriptions", regex: "netflix|spotify|apple\\.com" },
  { name: "Bank fees", category: "Fees & taxes", startsWith: ["עמלת"] },
  { name: "Cash", category: "Cash withdrawals", startsWith: ["משיכת מזומן"] },
  { name: "Savings deposit", category: "Savings", contains: ["פיקדון"] },
  { name: "Investing", category: "Investments", contains: ["מיטב טרייד"] },
  { name: "Side jobs", category: "Side income", startsWith: ["העברה מלקוח"] },
  { name: "Online shopping", category: "Online shopping", join: "any", contains: ["ALIEXPRESS", "AMAZON", "ETSY"] },
  { name: "Furniture", category: "Home & furniture", contains: ["איקאה"] },
  ...CARD_SPENDS.map((s) => ({ name: s.rule ?? s.category, category: s.category, contains: s.shops })),
  { name: "Fuel on the everyday card", category: "Car", startsWith: ["פז"], account: "everyday" },
  { name: "Bit transfers", category: "Gifts & donations", startsWith: ["העברה ב-BIT"], direction: "out", enabled: false },
];
