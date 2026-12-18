// node test_safe.mjs
import assert from "node:assert";
import { safe } from "./mods/sidecard/safe.js";
const raw = (s) => /<(?!\/?u>)/.test(s); // any live `<` besides our <u>
const eq = (a, b) => assert.strictEqual(safe(a), b, a);
eq("`Array<string>` and `![x](y)` `]:`", "`Array<string>` and `![x](y)` `]:`");     // code is left alone
eq("1 < 2 <b>x</b>", "1 &lt; 2 &lt;b>x&lt;/b>");
eq("``a`<b>`` <i>", "``a`<b>`` &lt;i>");                                              // longer run pairs with the same length only
eq("`unclosed <img>", "`unclosed &lt;img>");
eq("[a](x)(file:///y)", "[a]&#40;x)(file:///y)"); eq("[a](x): f", "[a]&#40;x): f"); eq("[ok](https://a.com)", "[ok](https://a.com)");
eq("![i](http://e/a.png)", "&#33;[i](http://e/a.png)"); eq("[r]: javascript:x", "[r]&#58; javascript:x");
eq("++u++ and `++c++`", "<u>u</u> and `++c++`");
eq("`a\n\n<img src=x>`", "`a\n\n&lt;img src=x>`");     // span across a blank line: not trusted
eq("`a\n> <img src=x>`", "`a\n> &lt;img src=x>`"); eq("| `a | <img src=x>` |", "| `a | &lt;img src=x>` |");
eq("```\n<img>\n```", "```\n&lt;img>\n```");
eq("`a|` <img src=x> `", "`a|` &lt;img src=x> `"); eq("`a\n` <img src=x> `", "`a\n` &lt;img src=x> `"); eq("`ok <b>` and `a|b` <i> `", "`ok &lt;b>` and `a|b` &lt;i> `");
for (const t of ["`a|` <img src=x> `", "`a\n` <img src=x> `", "`a|` `<img src=x>`","`a\n\n<img src=x>`", "`a\n# h\n<img src=x>`", "| `a | <img src=x>` |", "`a\r\n\r\n<img src=x>`","\\`<img src=x>`", "\\`<img src=x>\\`", "`a\\`<img src=x>`", "`` ` `<img src=x> ``", "`<x>` <img src=x>", "\\<img src=x>", "\\\\<img src=x>", "```\n<img>\n``` <img src=x>", "`a` `<b>` `c <img src=x>"])
  assert.ok(!raw(safe(t)) || /^`+/.test(t) && !raw(safe(t).replace(/`+[^`]*`+/g, "")), t);
console.log("safe ok");
