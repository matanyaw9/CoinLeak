// Which Splitwise line the user was on (spec 65), so they can stop and come back
// to it, also after closing the app. Answers are saved in the file by core; this
// is only a row number, kept in the window.

const KEY = "coinleak-splitwise-place";

export function readPlace(): { id: number; index: number } | null {
  try {
    const id = Number(localStorage.getItem(KEY));
    // Gone or answered since: the list starts from the top.
    return Number.isSafeInteger(id) && id > 0 ? { id, index: 0 } : null;
  } catch {
    return null;
  }
}

export function savePlace(id: number): void {
  try {
    localStorage.setItem(KEY, String(id));
  } catch {
    // Without it the list starts from the top.
  }
}
