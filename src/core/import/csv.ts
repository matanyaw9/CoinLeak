// Reads CSV text into rows of fields: quotes, commas and line breaks inside
// quotes, a BOM, any line ends. Knows nothing about whose file it is.

/**
 * Every line that is not empty, or with `keepEmpty` every line, so a row's place
 * is its line number. Null when a quote is never closed or is followed by more text.
 */
export function readCsv(text: string, delimiter = ",", keepEmpty = false): string[][] | null {
  const ends = `${delimiter}\r\n`;
  const rows: string[][] = [];
  let row: string[] = [];
  let at = text.startsWith("\uFEFF") ? 1 : 0;

  while (at < text.length) {
    let field = "";
    if (text[at] === '"') {
      at++;
      for (;;) {
        const quote = text.indexOf('"', at);
        if (quote === -1) return null;
        field += text.slice(at, quote);
        at = quote + 1;
        // A doubled quote is one quote in the text; a single one ends the field.
        if (text[at] !== '"') break;
        field += '"';
        at++;
      }
      if (at < text.length && !ends.includes(text[at] as string)) return null;
    } else {
      const start = at;
      while (at < text.length && !ends.includes(text[at] as string)) at++;
      field = text.slice(start, at);
    }
    row.push(field);

    if (text[at] === delimiter) {
      at++;
      // A delimiter at the very end still starts one more, empty, field.
      if (at < text.length) continue;
      row.push("");
    }
    if (text[at] === "\r" && text[at + 1] === "\n") at++;
    at++;
    if (keepEmpty || row.length > 1 || row[0] !== "") rows.push(row);
    row = [];
  }
  return rows;
}
