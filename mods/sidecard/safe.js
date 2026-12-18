// Makes untrusted text safe for TextView.markdown: no raw HTML or autolinks, no images, links only to http(s), no reference definitions.
// Nothing is deleted (deleting can join neighbours into a new link); dangerous syntax is broken with entities, which stay inert after any
// number of backslashes. Code spans are literal in markdown, so inside a one-line span nothing is touched (entities would show as text there).
// ++x++ becomes <u>x</u>. Code spans are paired like CommonMark does (a backtick run closes at the next run of the same length).
const clean = (t) => t.replace(/</g, "&lt;").replace(/!(?=\[)/g, "&#33;").replace(/\]\(\s*(?!https?:\/\/)/g, "]&#40;").replace(/\]:/g, "]&#58;")
  .replace(/\+\+(?=\S)(.+?)(?<=\S)\+\+/g, "<u>$1</u>");

export const safe = (x) => {
  const s = String(x);
  if (/\\`/.test(s)) return clean(s); // an escaped backtick makes pairing parser-dependent: treat everything as text
  let out = "", text = "", i = 0;
  while (i < s.length) {
    if (s[i] !== "`") { text += s[i++]; continue; }
    let j = i; while (s[j] === "`") j++;
    const n = j - i; let k = j, close = -1;
    while ((k = s.indexOf("`", k)) >= 0) { let e = k; while (s[e] === "`") e++; if (e - k === n) { close = k; break; } k = e; }
    // Only a one-line span without `|` is trusted as code: a newline can be a block boundary (blank line, #, >, list, fence) and a
    // table row splits cells on `|` even inside backticks, so the parser may not see a span there. Anything else stays text.
    // If one is ambiguous, pairing can no longer be trusted anywhere (the parser may pair the remaining backticks differently): escape it all.
    if (close >= 0 && /[\n\r|]/.test(s.slice(j, close))) return clean(s);
    if (close < 0) { text += s.slice(i, j); i = j; continue; } // no closing run: literal backticks
    out += clean(text) + s.slice(i, close + n); text = ""; i = close + n;
  }
  return out + clean(text);
};
