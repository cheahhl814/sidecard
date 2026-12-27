// Everything that needs no gpui: answers and their checks, number formats, chart scales, table sorting, readable colours. Tested by test_logic.mjs.

export const matches = (c, v) => c.equals !== undefined ? JSON.stringify(v) === JSON.stringify(c.equals) : c.in ? [].concat(v ?? []).some((x) => c.in.includes(x)) : c.not !== undefined ? JSON.stringify(v) !== JSON.stringify(c.not) : true;
export const isEmpty = (f, v) => v == null || v === "" || (Array.isArray(v) && !v.length) || (f.kind === "rating" && !v)
  || (f.kind === "grid" && f.rows.some((r) => !v?.[r])) || (f.kind === "datetime" && !(v && v.includes(" ")));

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/, URL_RE = /^https?:\/\/[^\s/]+\S*$/i, DATE = /^\d{4}-\d{2}-\d{2}$/;
// What is wrong with one answer, in words for the person, or null. A number box holding text answers with that text, so it is caught here.
export const problem = (f, v) => {
  if (f.kind === "edit_table") return tableProblem(f, v);
  if (isEmpty(f, v)) return f.required ? "Required" : null;
  if (f.kind === "number") return typeof v === "string" ? "Not a number" : (f.min != null && v < f.min) || (f.max != null && v > f.max) ? `Must be ${f.min ?? "…"} to ${f.max ?? "…"}` : null;
  if (f.kind === "date" && f.range && !(v[0] && v[1])) return "Pick an end date";
  const r = f.rules;
  if (!r) return null;
  const s = String(v).trim();
  const bad = (r.email && !EMAIL.test(s) && "Not an email address") || (r.url && !URL_RE.test(s) && "Not a web address (https://…)")
    || (r.minLength != null && s.length < r.minLength && `At least ${r.minLength} characters (now ${s.length})`)
    || (r.maxLength != null && s.length > r.maxLength && `At most ${r.maxLength} characters (now ${s.length})`)
    || (r.pattern && !new RegExp(r.pattern).test(s) && "Not in the expected format");
  return bad ? r.message ?? bad : null;
};
const tableProblem = (f, rows) => {
  if (f.required && !rows?.length) return "Add at least one row";
  for (const [i, row] of (rows ?? []).entries()) for (const c of f.columns) {
    const v = row[c.key], at = `Row ${i + 1}, ${c.label ?? c.key}`;
    if (v == null || v === "") { if (c.required) return `${at}: required`; continue; }
    if (c.type === "number" && typeof v !== "number") return `${at}: not a number`;
    if (c.type === "url" && !URL_RE.test(v)) return `${at}: not a web address`;
    if (c.type === "date" && !DATE.test(v)) return `${at}: not a date (YYYY-MM-DD)`;
  }
  return null;
};
// The notes to send, { id: text }: written ones only, and only for fields whose answer is sent too. Null when there are none.
export const notesFor = (data, texts) => { const out = Object.entries(texts).map(([id, s]) => [id, s.trim()]).filter(([id, s]) => s && id in data); return out.length ? Object.fromEntries(out) : null; };
// A heading for "YYYY-MM-DD HH:MM" in a list: Today, Yesterday, "22 Dec", or "22 Dec 2025" in another year.
export const dayLabel = (when, now = new Date()) => {
  const [y, m, d] = when.slice(0, 10).split("-").map(Number), ago = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(y, m - 1, d)) / 86400000);
  return ago === 0 ? "Today" : ago === 1 ? "Yesterday" : `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]}${y === now.getFullYear() ? "" : ` ${y}`}`;
};
// The columns that do not fit in `have` px, by name.
export const cutOff = (names, widths, have) => { let x = 0; return names.filter((_, i) => (x += widths[i]) > have + 1); };
// A box's text as a number: null when blank, the text itself when it is not one.
export const toNumber = (s) => { const x = s.trim(); return x === "" ? null : Number.isFinite(Number(x)) ? Number(x) : x; };
// Range picking: the first click starts a range, the second ends it (either order), a third starts again.
export const pickRange = (cur, day) => (!cur || cur[1] || !cur[0] ? [day, null] : day < cur[0] ? [day, cur[0]] : [cur[0], day]);

const short = (n, d = 1) => String(Number(n.toFixed(d)));
const scaled = (v, base, units) => { let i = 0, n = Math.abs(v); while (i < units.length - 1 && Number(n.toFixed(1)) >= base) { n /= base; i++; } return `${v < 0 ? "-" : ""}${short(n)}${units[i]}`; };
// The JavaScript engine has no Intl, so the formats are spelled out. No format: the number as written.
export const fmt = (v, format) => {
  if (v == null) return "–";
  if (typeof v !== "number" || !format) return String(v);
  if (format === "comma") { const [a, b] = String(Math.abs(v)).split("."); return (v < 0 ? "-" : "") + a.replace(/\B(?=(\d{3})+$)/g, ",") + (b ? `.${b}` : ""); }
  if (format === "compact") return scaled(v, 1000, ["", "K", "M", "B", "T"]);
  if (format === "bytes") return scaled(v, 1024, [" B", " KB", " MB", " GB", " TB"]);
  if (format === "percent") return `${short(v * 100)}%`;
  if (format === "ms") { const a = Math.abs(v), g = v < 0 ? "-" : "", s = Math.round(a / 1000);
    return a < 1000 ? `${g}${short(a)} ms` : a < 59950 ? `${g}${short(a / 1000)} s` : s < 3600 ? `${g}${Math.floor(s / 60)}m ${s % 60}s` : `${g}${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`; }
  return String(v);
};
// Which way a change went, and whether that is good: { text, tone }. Coloured only when the spec says which way is good.
const judge = (dir, goodWhen) => (!dir || !["up", "down"].includes(goodWhen) ? null : (dir > 0) === (goodWhen === "up") ? "success" : "danger");
export const change = (f) => {
  if (f.delta != null) { const n = parseFloat(String(f.delta).replace("−", "-")); return { text: String(f.delta), tone: judge(Math.sign(n) || 0, f.goodWhen) }; }
  if (f.previous == null || typeof f.value !== "number") return null;
  const d = f.value - f.previous, size = f.previous ? fmt(Math.abs(d / f.previous), "percent") : fmt(Math.abs(d), f.format);
  return { text: d ? `${d > 0 ? "▲" : "▼"} ${size} from ${fmt(f.previous, f.format)}` : `No change from ${fmt(f.previous, f.format)}`, tone: judge(Math.sign(d), f.goodWhen) };
};
export const signed = (v, format, goodWhen) => ({ text: typeof v === "number" ? `${v > 0 ? "▲ " : v < 0 ? "▼ " : ""}${fmt(Math.abs(v), format)}` : fmt(v), tone: judge(Math.sign(v) || 0, goodWhen) });

// Charts: `data: [{label, value}]` (one series) and `labels` + `series: [{name, values}]` (several) become the same thing.
export const chartData = (f) => f.series ? { labels: f.labels, series: f.series }
  : { labels: f.data.map((d) => d.label), series: [{ name: f.label ?? "", values: f.data.map((d) => d.value), colors: f.data.map((d) => d.color) }] };
// Round axis limits around the data, always including zero, and the tick values between them.
export const scale = (values, n = 4) => {
  const v = values.filter((x) => typeof x === "number"); let lo = Math.min(0, ...v), hi = Math.max(0, ...v);
  if (lo === hi) hi = 1;
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find((m) => m * mag >= raw * 0.999) * mag;
  const a = Math.floor(lo / step + 1e-9), b = Math.ceil(hi / step - 1e-9);
  return { lo: a * step + 0, hi: b * step + 0, ticks: Array.from({ length: b - a + 1 }, (_, i) => Number(((a + i) * step).toPrecision(12))) };
};
// Runs of present values as [index, value], so a null leaves a gap in a line.
export const runs = (values) => values.reduce((out, v, i) => { if (v == null) out.push([]); else out[out.length - 1].push([i, v]); return out; }, [[]]).filter((r) => r.length);
// At most `max` slices; the smallest of the rest are added up as "Other".
export const slices = (data, max = 8) => {
  if (data.length <= max) return data;
  const keep = new Set([...data].sort((a, b) => b.value - a.value).slice(0, max - 1));
  return [...data.filter((d) => keep.has(d)), { label: "Other", value: data.filter((d) => !keep.has(d)).reduce((a, d) => a + d.value, 0), other: true }];
};

export const column = (c) => (typeof c === "string" ? { label: c } : c);
const key = (v) => (Array.isArray(v) ? v[v.length - 1] : v);
// Numbers by size, "9 ms" before "10 ms", anything else by text; blanks always last.
export const compare = (a, b, dir = 1) => {
  a = key(a); b = key(b);
  const ea = a == null || a === "", eb = b == null || b === "";
  if (ea || eb) return ea - eb;
  if (typeof a === "number" && typeof b === "number") return (a - b) * dir;
  a = String(a); b = String(b);
  const na = /^-?\d+(\.\d+)?/.exec(a), nb = /^-?\d+(\.\d+)?/.exec(b);
  if (na && nb && Number(na[0]) !== Number(nb[0])) return (Number(na[0]) - Number(nb[0])) * dir;
  const la = a.toLowerCase(), lb = b.toLowerCase();
  return (la < lb ? -1 : la > lb ? 1 : 0) * dir;
};
// The rows to draw for a table's state { sort: [column, 1 | -1] | null, q, page }. Totals cover every matching row, not just this page.
export const tableView = (f, st) => {
  const cols = f.columns.map(column), q = (st.q ?? "").trim().toLowerCase(), size = f.pageSize ?? 25;
  let rows = q ? f.rows.filter((r) => r.some((v) => !Array.isArray(v) && String(v ?? "").toLowerCase().includes(q))) : [...f.rows];
  if (st.sort) rows = rows.map((r, i) => [r, i]).sort((x, y) => compare(x[0][st.sort[0]], y[0][st.sort[0]], st.sort[1]) || x[1] - y[1]).map((x) => x[0]);
  const totals = f.totals ? cols.map((c, i) => { const n = rows.map((r) => r[i]).filter((v) => typeof v === "number"), how = f.totals[c.label], sum = n.reduce((a, b) => a + b, 0);
    return !how || !n.length ? null : Number((how === "average" ? sum / n.length : sum).toPrecision(12)); }) : null;
  const pages = Math.max(1, Math.ceil(rows.length / size)), page = Math.min(st.page ?? 0, pages - 1);
  return { rows: rows.slice(page * size, (page + 1) * size), count: rows.length, page, pages, totals };
};

// Contrast (WCAG). `readable` moves a colour towards the text colour until it stands out from the background by `min`.
const rgb = (h) => (/^#[0-9a-f]{6}$/i.test(h) ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) : null);
const lum = (c) => { const [r, g, b] = c.map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export const isDark = (bg) => !rgb(bg) || lum(rgb(bg)) < 0.18;
export const readable = (c, bg, min = 4.5) => {
  if (!rgb(c) || !rgb(bg)) return c;
  const a = rgb(c), to = isDark(bg) ? 255 : 0;
  for (let k = 0; k <= 1.001; k += 0.05) { const h = "#" + a.map((v) => Math.round(v + (to - v) * k).toString(16).padStart(2, "0")).join(""); if (contrast(h, bg) >= min) return h; }
  return to ? "#ffffff" : "#000000";
};
// Series colours, in an order checked for colour-blind separation between neighbours; one set per background.
const SERIES = { light: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"], dark: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"] };
export const palette = (bg) => SERIES[isDark(bg) ? "dark" : "light"];
