// Starter lists (spec 13): common Israeli chains per seeded category, in the
// Hebrew and English spellings banks and card companies print. Data only.
// Never added on their own: the Rules page offers them and the user picks.
// Short or common words are left out so a list does not catch other shops.

/** A seeded category: its seeded parent (null at top level), its seeded name and its kind. */
export interface StarterPlace {
  parent: string | null;
  category: string;
  kind: "expense" | "transfer";
}

export interface StarterData {
  /** Stable key; the window names the list. */
  key: string;
  /** Where the list goes: the owner's tree first (spec 50), then the places older trees had. The first that exists is used. */
  places: readonly StarterPlace[];
  names: readonly string[];
}

const car: StarterPlace = { parent: "Transportation", category: "Car", kind: "expense" };
const restaurantsAndCafes: StarterPlace = { parent: "Eating out", category: "Restaurants & cafes", kind: "expense" };

export const STARTER_LISTS: readonly StarterData[] = [
  {
    key: "supermarkets",
    places: [
      { parent: "Groceries & Shop", category: "Groceries", kind: "expense" },
      { parent: "Groceries", category: "Supermarket", kind: "expense" },
    ],
    names: [
      "שופרסל",
      "Shufersal",
      "רמי לוי",
      "Rami Levy",
      "יוחננוף",
      "Yochananof",
      "ויקטורי",
      "Victory",
      "טיב טעם",
      "Tiv Taam",
      "אושר עד",
      "Osher Ad",
      "יינות ביתן",
      "Yeinot Bitan",
      "חצי חינם",
      "Hatzi Hinam",
      "קרפור",
      "Carrefour",
      "AM:PM",
      "פרש מרקט",
      "Fresh Market",
      "מחסני השוק",
      "סופר יודה",
      "קשת טעמים",
      "סטופ מרקט",
    ],
  },
  {
    key: "cafes",
    places: [
      { parent: "Eating out & Treats", category: "Cafes", kind: "expense" },
      restaurantsAndCafes,
      { parent: "Eating out & Treats", category: "Coffee & Cafes", kind: "expense" },
    ],
    names: [
      "ארומה",
      "Aroma",
      "קופיקס",
      "Cofix",
      "קפה קפה",
      "Cafe Cafe",
      "לנדוור",
      "Landwer",
      "קפה גרג",
      "Cafe Greg",
      "ארקפה",
      "Arcaffe",
      "רולדין",
      "Roladin",
      "אילנס",
      "Ilan's",
    ],
  },
  {
    key: "restaurants",
    places: [{ parent: "Eating out & Treats", category: "Restaurants", kind: "expense" }, restaurantsAndCafes],
    names: [
      "מקדונלד",
      "McDonald",
      "בורגראנץ",
      "Burger Ranch",
      "דומינו'ס",
      "Domino's",
      "פיצה האט",
      "Pizza Hut",
      "ג'פניקה",
      "Japanika",
      "וולט",
      "Wolt",
      "תן ביס",
      "10bis",
      "KFC",
    ],
  },
  {
    key: "fuel",
    places: [{ parent: "Transportation", category: "Fuel", kind: "expense" }, car],
    names: ["Paz", "דלק", "Delek", "סונול", "Sonol", "דור אלון", "Dor Alon", "Ten Petrol"],
  },
  {
    key: "parking",
    places: [{ parent: "Transportation", category: "Parking", kind: "expense" }, car],
    names: [
      "פנגו",
      "Pango",
      "סלופארק",
      "סלו פארק",
      "Cellopark",
      "אחוזות החוף",
      "אחוזת החוף",
      "Ahuzot Hahof",
    ],
  },
  {
    key: "publicTransport",
    places: [
      { parent: "Transportation", category: "Public Transport", kind: "expense" },
      { parent: "Transportation", category: "Transport", kind: "expense" },
    ],
    names: [
      "רב-קו",
      "רב קו",
      "Rav-Kav",
      "Rav Kav",
      "רכבת ישראל",
      "Israel Railways",
      "אגד",
      "Egged",
      "מוביט",
      "Moovit",
      "Gett",
      "Yango",
    ],
  },
  {
    key: "pharmacies",
    places: [
      { parent: "Health & Family", category: "Health", kind: "expense" },
      { parent: null, category: "Health", kind: "expense" },
    ],
    names: [
      "סופר-פארם",
      "סופר פארם",
      "Super-Pharm",
      "Super Pharm",
      "גוד פארם",
      "Good Pharm",
      "ניו פארם",
      "New Pharm",
      "בי פארם",
      "Be Pharm",
      "מכבי פארם",
    ],
  },
  {
    key: "telecom",
    places: [
      { parent: "Home & Bills", category: "Bills & Utilities", kind: "expense" },
      { parent: "Home", category: "Bills & utilities", kind: "expense" },
    ],
    names: [
      "פרטנר",
      "Partner",
      "סלקום",
      "Cellcom",
      "פלאפון",
      "Pelephone",
      "בזק",
      "Bezeq",
      "HOT Mobile",
      "הוט מובייל",
      "גולן טלקום",
      "Golan Telecom",
      "אקספון",
      "Xfone",
    ],
  },
  {
    key: "streaming",
    places: [
      { parent: "Home & Bills", category: "Subscriptions", kind: "expense" },
      { parent: "Personal", category: "Subscriptions", kind: "expense" },
    ],
    names: [
      "Netflix",
      "נטפליקס",
      "Spotify",
      "ספוטיפיי",
      "Disney",
      "YouTube",
      "Apple.com/bill",
      "Amazon Prime",
      "Deezer",
      "Sting TV",
    ],
  },
  // Spec 33 (F76): money moved to or from investments and savings is neither
  // spending nor income, both ways. Full firm names and the banks' securities
  // and deposit wording only: no bare word a shop could carry ("פסגות" is
  // also a winery, "מור" and "מיטב" are common words).
  {
    key: "investments",
    places: [
      { parent: "Savings & Investments", category: "Investments", kind: "transfer" },
      { parent: null, category: "Investments", kind: "transfer" },
    ],
    names: [
      "מיטב טרייד",
      "Meitav Trade",
      "מיטב דש",
      "Meitav Dash",
      "אלטשולר שחם",
      "Altshuler Shaham",
      "פסגות ניירות ערך",
      "פסגות בית השקעות",
      "Psagot Securities",
      "אי.בי.אי",
      "IBI Investment House",
      "אקסלנס השקעות",
      "אקסלנס נשואה",
      "Excellence Investments",
      "מור בית השקעות",
      "More Investment House",
      "ילין לפידות",
      "Yelin Lapidot",
      "Interactive Brokers",
      "IBKR",
      "eToro",
      "איטורו",
      "קניית ני\"ע",
      "מכירת ני\"ע",
      "קניית ני״ע",
      "מכירת ני״ע",
      "ני\"ע-קניה",
      "ני\"ע-מכירה",
      "קניית ניירות ערך",
      "מכירת ניירות ערך",
    ],
  },
  {
    key: "savings",
    places: [
      { parent: "Savings & Investments", category: "Savings", kind: "transfer" },
      { parent: null, category: "Savings", kind: "transfer" },
    ],
    names: [
      "פיקדון",
      "פקדון",
      "פק\"מ",
      "פק״מ",
      "חשבון חיסכון",
      "חשבון חסכון",
      "תוכנית חיסכון",
      "תכנית חיסכון",
      "תוכנית חסכון",
      "חיסכון לכל ילד",
      "קופת גמל",
      "קופות גמל",
      "גמל להשקעה",
      "קרן השתלמות",
      "קרנות השתלמות",
      "Provident Fund",
      "Study Fund",
      "Savings Plan",
    ],
  },
];
