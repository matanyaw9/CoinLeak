// Reads CSV text into rows of fields: quotes, commas and line breaks inside
// quotes, a BOM, any line ends. Knows nothing about whose file it is.

/** Every line that is not empty. Null when a quote is never closed or is followed by more text. */
export function readCsv(text: string): string[][] | null {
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
      if (at < text.length && !",\r\n".includes(text[at] as string)) return null;
    } else {
      const start = at;
      while (at < text.length && !",\r\n".includes(text[at] as string)) at++;
      field = text.slice(start, at);
    }
    row.push(field);

    if (text[at] === ",") {
      at++;
      // A comma at the very end still starts one more, empty, field.
      if (at < text.length) continue;
      row.push("");
    }
    if (text[at] === "\r" && text[at + 1] === "\n") at++;
    at++;
    if (row.length > 1 || row[0] !== "") rows.push(row);
    row = [];
  }
  return rows;
}
