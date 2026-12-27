// Sidecard: a form pane an agent fires from the shell (`sidecard ask spec.json`). Props: { spec: "/abs/spec.json", show, terminal, saved, past }, or { history: true } for the History panel.
// `saved`: the card's copy in the history. `past`: a card reopened from there ("ask" or "show"), which can be sent to the agent it was opened beside.
// Spec: { title, description?, fields | pages:[{title, fields}], actions?, live? }. Answers -> <spec>.result.json { action, cancelled, data, notes? };
// on a `show` card an action is typed into the agent's terminal instead. The spec rules live in bin/sidecard (`sidecard check`), so they are not repeated here.
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, Button, Radio, Checkbox, Popover, EditorState, Editor, Tabs, Tab, Switch, Progress, ProgressTrack, ProgressIndicator, Accordion, AccordionItem, AccordionHeader, AccordionPanel, AccordionTrigger, TextView, InputState, Input, TextareaState, Textarea, CalendarState, SliderState, Slider, SliderTrack, SliderIndicator, SliderThumb } from "gpui-base";
import { theme, props, readTextFile, writeTextFile, run, checking, settings, exec, home, agents } from "herdr";
import { startComment, renderComment, tellAgent } from "./comment.js";
import { startHistory, renderHistory, SAMPLE } from "./history.js";
import { chart, spark } from "./charts.js";
import { change, column, contrast, cutOff, fmt, isDark, matches, notesFor, palette, pickRange, problem, readable, signed, tableView, toNumber } from "./logic.js";
import { safe } from "./safe.js"; // markdown sanitiser for untrusted text
// Local spacing and radius scale (the same names as gpui-base's tokens, which a mod cannot read: theme() only returns colors).
const SP = { xs: 4, sm: 8, md: 12, lg: 16 }, R = { sm: 4, md: 6, lg: 8, full: 999 };
// Color roles: `tone` (info | success | warning | danger | note) on an info callout, a section bar or a progress bar; table cells that are exactly a status word get a badge.
const ICONS = { info: "ℹ", success: "✓", warning: "⚠", danger: "✕", note: "✦" };
// The theme's colors, moved just far enough from the background to be read: `dim` text and status colors reach 4.5:1 in light and dark themes alike.
let cached = [];
const look = () => {
  const r = theme(), k = [r.surface, r.accent, r.dim, r.done, r.working].join();
  if (cached[0] === k) return cached[1];
  const bg = r.surface ?? r.background, ink = (c) => readable(c, bg, 5.2), accent = readable(r.accent, bg, 3);
  const t = { ...r, background: bg, dim: readable(r.dim, bg), muted: readable(r.muted, bg), accent, ring: readable(r.ring ?? r.foreground, bg, 3),
    accent_foreground: /^#[0-9a-f]{6}$/i.test(r.accent_foreground ?? "") && contrast(r.accent_foreground, accent) >= 4.5 ? r.accent_foreground : isDark(accent) ? "#ffffff" : "#000000",
    tones: { info: ink(r.done), success: ink(r.ansi2), warning: ink(r.working), danger: ink(r.blocked), note: ink(r.ansi5) } };
  cached = [k, t];
  return t;
};
const STATUS = { ok: "success", pass: "success", passed: "success", success: "success", done: "success", yes: "success", active: "info", running: "info",
  fail: "danger", failed: "danger", error: "danger", no: "danger", blocked: "danger", warn: "warning", warning: "warning", pending: "warning", slow: "warning" };
const tint = (c, a) => (/^#[0-9a-f]{6}$/i.test(c) ? c + a : c); // c + alpha as #rrggbbaa; a non-hex theme color is returned as is
const FADE = { duration: 150, easing: "ease-out" };

const DISPLAY = new Set(["info", "section", "image", "chart", "progress", "table", "metric", "steps", "code", "video"]);
const CONTAINERS = new Set(["row", "card"]); // layout only: hold `fields`, have no answer
const STEP = { done: ["✓", "success"], active: ["●", "info"], pending: ["○", null], failed: ["✗", "danger"] };
// A YouTube link or bare 11-character id; only the id is kept, so the browser is only ever sent to youtube.com.
export const ytId = (u) => { const m = String(u ?? "").match(/^[\w-]{11}$|(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})/); return m ? m[1] ?? m[0] : null; };
const CLI = () => `${home()}/.local/bin/sidecard`;
const ACTIONS = [{ id: "submit", label: "Submit", primary: true }, { id: "cancel", label: "Cancel" }];
// The editor knows languages by file extension.
const LANG = { javascript: "js", typescript: "js", ts: "js", tsx: "js", jsx: "js", python: "py", rust: "rs", golang: "go", shell: "bash", sh: "bash", zsh: "bash", yml: "yaml", toml: "yaml", jsonc: "json" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// Web-mercator: lat/lng <-> OSM tile coordinates at zoom z (one tile = 256px)
const proj = (lat, lng, z) => [((lng + 180) / 360) * 2 ** z, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z];
const unproj = (x, y, z) => [(Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI, (x / 2 ** z) * 360 - 180];
const pad = (n) => String(n).padStart(2, "0");

const top = (s) => (s.pages ? s.pages.flatMap((p) => p.fields ?? []) : s.fields ?? []);
const nodes = (list) => list.flatMap((f) => (CONTAINERS.has(f.kind) ? [f, ...nodes(f.fields ?? [])] : [f]));
// Leaf fields only. `_up` collects the containers' showIf, so hiding a card hides (and drops) what is in it.
const leaves = (list, up) => list.flatMap((f) => { if (CONTAINERS.has(f.kind)) return leaves(f.fields ?? [], f.showIf ? [...up, f.showIf] : up); f._up = up; return [f]; });
export const allFields = (s) => leaves(top(s), []);
const FIXTURE = { title: "Check", pages: [{ title: "P1", fields: [
  { id: "a", kind: "choice", label: "A", options: [{ label: "x", recommended: true }], other: true, note: true },
  { id: "dd", kind: "dropdown", label: "D", options: ["p", "q"] }, { id: "ic", kind: "image_choice", label: "I", options: [{ label: "i", image: "x.png" }] },
  { id: "n", kind: "number", label: "N", min: 0, max: 5 }, { id: "r", kind: "rating", label: "R", default: 3 }, { id: "sc", kind: "scale", label: "S", minLabel: "lo", maxLabel: "hi" },
  { id: "sl", kind: "slider", label: "Sl", min: 0, max: 10, default: 4 }, { id: "d", kind: "datetime", label: "D" }, { id: "t", kind: "time", label: "T" },
  { id: "rk", kind: "ranking", label: "Rk", options: ["a", "b"] }, { id: "g", kind: "grid", label: "G", rows: ["r1"], cols: ["c1", "c2"] }] },
  { title: "P2", fields: [{ id: "ch", kind: "chart", label: "C", type: "bar", data: [{ label: "a", value: 3 }, { label: "b", value: 5 }] },
    { id: "ch2", kind: "chart", label: "C2", type: "hbar", data: [{ label: "a", value: 3 }] }, { id: "ch3", kind: "chart", label: "C3", type: "stack", data: [{ label: "a", value: 3 }, { label: "b", value: 1 }] },
    { id: "ch4", kind: "chart", label: "C4", type: "line", data: [{ label: "a", value: -1 }, { label: "b", value: 4 }] }, { id: "ch5", kind: "chart", label: "C5", type: "pie", data: [{ label: "a", value: 3 }, { label: "b", value: 0 }] },
    { id: "ch6", kind: "chart", label: "C6", type: "area", stacked: true, labels: ["x", "y"], series: [{ name: "s", values: [1, 2] }, { name: "u", values: [2, null] }], references: [{ label: "T", value: 2 }] },
    { id: "ch7", kind: "chart", label: "C7", type: "bar", labels: ["x", "y"], series: [{ name: "s", values: [1, -2] }, { name: "u", values: [2, 3] }] },
    { id: "et", kind: "edit_table", label: "E", addRows: true, columns: [{ key: "a" }, { key: "n", type: "number" }, { key: "d", type: "date" }, { key: "s", type: "select", options: ["p"] }, { key: "c", type: "checkbox" }], rows: [{ a: "x", n: 1 }] },
    { id: "dr", kind: "date", label: "R", range: true, default: ["2026-01-02", "2026-01-05"] }, { id: "im2", kind: "image_choice", label: "I2", multi: true, options: [{ label: "i", image: "x.png" }] },
    { id: "im", kind: "image", label: "Im", src: "x.png" }, { id: "se", kind: "section", label: "Sec" }, { id: "pr", kind: "progress", label: "P", value: 0.5 },
    { id: "m", kind: "multi", label: "M", options: ["a"], showIf: { id: "a", equals: "x" } }, { id: "ta", kind: "textarea", label: "T" }, { id: "ck", kind: "checkbox", label: "C" },
    { kind: "row", fields: [{ kind: "card", label: "Card", fields: [{ id: "mt", kind: "metric", label: "M", value: 3, unit: "ms", previous: 2, goodWhen: "down", trend: [1, 2, 3] }] },
      { id: "st", kind: "steps", steps: [{ label: "a", status: "done", detail: "d" }, { label: "b" }] }] },
    { id: "yt", kind: "video", label: "V", url: "https://youtu.be/dQw4w9WgXcQ" },
    { id: "tb", kind: "table", label: "T", columns: ["a", { label: "b", kind: "bar" }, { label: "c", kind: "delta" }, { label: "d", kind: "sparkline" }], rows: [["x", 1, 2, [1, 2]], ["y", 2, -1, [2]]], search: true, totals: { b: "sum" }, pageSize: 1 }, { id: "cd", kind: "code", label: "Code", value: "one\ntwo" }, { id: "cd2", kind: "code", label: "Code", language: "js", value: "let a = 1" }] }] };

export default class Sidecard extends View {
  init(p, cx) {
    this.path = p?.spec ?? props()?.spec; this.show = Boolean(p?.show ?? props()?.show); this.terminal = p?.terminal ?? props()?.terminal ?? null;
    this.saved = p?.saved ?? props()?.saved ?? null; this.past = p?.past ?? props()?.past ?? null;
    this.hist = p?.history ?? props()?.history ? startHistory(cx) : checking() ? startHistory(cx, SAMPLE) : null;
    if (this.hist && !checking()) return;
    // Opened without a spec (the "Comment on selection" palette entry): comment mode.
    this.comment = !this.path && !checking() ? startComment() : null;
    if (this.comment) return;
    this.made = new Set(); this.spec = null; this.err = ""; this.done = null; this.raw = null; this.page = 0; this.dd = null; this.acc = {};
    this.mp = {}; this.pick = {}; this.other = {}; this.text = {}; this.val = {}; this.cal = {}; this.sl = {}; this.tm = {};
    this.fw = {}; this.tb = {}; this.ed = {}; this.code = {}; this.fh = {}; this.nt = {}; this.tried = false; this.note = ""; this.draft = null;
    if (checking()) { this.spec = { ...FIXTURE, pages: [{ title: "All", fields: allFields(FIXTURE) }, { title: "Two", fields: [] }] }; this.build(cx); this.tried = this.late = this.nt.a.open = true; return; }
    this.load(cx);
    cx.timer.every(1500, (cx) => { if (this.done || (this.past && this.spec)) return; // a past card does not change
      if (this.show || this.spec?.live) this.load(cx); if (!this.show) this.saveDraft(cx); });
  }

  load(cx) {
    cx.spawn(async (cx) => {
      const raw = await readTextFile(this.path).catch(() => null);
      if (raw === this.raw) return;
      this.raw = raw;
      // One copy of the spec rules: the CLI's. It also checks who can write the file, and what it prints is what is drawn; `raw` only tells that the file changed.
      let s = null, err = "";
      try {
        const r = await exec(CLI(), ["load", this.path, ...(this.saved && !this.past ? [this.saved] : [])]);
        if (r.code !== 0) err = JSON.parse(r.stdout || "{}").error ?? (r.stderr || "could not check the spec").trim();
        else s = JSON.parse(r.stdout);
      } catch (e) { err = `Cannot check the spec: ${String(e?.message ?? e).trim()}`; }
      if (s) err = await this.localize(s);
      if (raw !== this.raw) return; // a newer reread started while images were copying
      this.err = err;
      if (s) { const first = !this.spec; this.spec = s; this.build(cx); if (first && (!this.show || this.past)) await this.loadDraft(); }
      cx.notify();
    });
  }

  // A form someone is filling in survives a reload of this mod or the app: its answers are kept beside the private copy of the spec, which the CLI deletes once answered.
  saveDraft(cx) {
    if (!this.spec || this.saving || this.draft === null) return;
    const text = JSON.stringify({ page: this.page, vals: Object.fromEntries(allFields(this.spec).filter((f) => !DISPLAY.has(f.kind)).map((f) => [f.id, this.one(f)])), notes: this.noteTexts() });
    if (text === this.draft) return;
    this.saving = true;
    cx.spawn(async () => { try { await writeTextFile(`${this.path}.draft.json`, text, this.draft || null); this.draft = text; } catch { this.draft = await readTextFile(`${this.path}.draft.json`).catch(() => "") ?? ""; } this.saving = false; });
  }
  async loadDraft() {
    const done = this.past ? await readTextFile(`${this.path}.result.json`).catch(() => null) : null; // a card from the history shows its answers
    this.answered = Boolean(done);
    const text = done ?? await readTextFile(`${this.path}.draft.json`).catch(() => null);
    this.draft = text ?? ""; // "": no draft yet
    if (!text) return;
    try { const d = JSON.parse(text); d.vals ??= d.data ?? {}; for (const f of allFields(this.spec)) if (f.id in d.vals) this.put(f, d.vals[f.id]); for (const [id, s] of Object.entries(d.notes ?? {})) if (s && this.nt[id]) { this.nt[id].st.set_value(s); this.nt[id].open = true; } this.page = d.page ?? 0; } catch { /* an unreadable draft is ignored */ }
  }

  // Images a live card gained since it opened still have their original paths: copy them where the app can read them.
  async localize(s) {
    let err = "";
    const fix = async (holder, key) => {
      if (!holder[key] || String(holder[key]).startsWith("data/sidecard/")) return;
      try {
        const r = await exec(CLI(), ["asset", holder[key]]);
        if (r.code !== 0) throw new Error(r.stdout || r.stderr);
        holder[key] = r.stdout.trim();
      } catch (e) { err = `Cannot load image ${holder[key]}: ${String(e?.message ?? e).trim()}`; }
    };
    for (const f of allFields(s)) {
      if (f.kind === "map") {
        if (!this.mp[f.id]) try {
          const places = [f.center ?? f.markers[0], ...(f.markers ?? [])].map((m) => typeof m === "string" ? m : m.at);
          const r = await exec(CLI(), ["geo", JSON.stringify(places)]);
          if (r.code !== 0) throw new Error(r.stdout || r.stderr);
          const [[lat, lng], ...pins] = JSON.parse(r.stdout), z = f.zoom ?? 14, [x, y] = proj(lat, lng, z);
          this.mp[f.id] = { x, y, z, pins: f.markers ? pins : [], tiles: {}, wait: new Set(), drag: null, moved: false, last: 0 };
        } catch (e) { err = `Cannot load map: ${String(e?.message ?? e).trim()}`; }
        continue;
      }
      if (f.kind === "video" && ytId(f.url)) f.src = `https://img.youtube.com/vi/${ytId(f.url)}/mqdefault.jpg`;
      await fix(f, "src");
      for (const o of f.options ?? []) if (typeof o === "object") await fix(o, "image");
    }
    return err;
  }

  // Inputs and defaults are made once per id; live reloads re-run this, so fields added later work too.
  build(cx) {
    nodes(top(this.spec)).forEach((f, i) => { f._k = f.id ?? `c${i}`; }); // containers have no id: a stable key to measure them by
    for (const f of allFields(this.spec)) {
      const opts = (f.options ?? []).map((o) => (typeof o === "string" ? { label: o } : o)); f.options = opts;
      if (f.kind === "code" && f.language) this.highlight(f);
      if (f.note && !this.nt[f.id]) { const st = TextareaState.new({ placeholder: "Your note" }); st.set_auto_grow(2, 8); st.on("change", (_e, cx) => cx.notify()); this.nt[f.id] = { st, open: false }; }
      if (this.made.has(f.id)) continue;
      this.made.add(f.id);
      const changed = (_e, cx) => cx.notify();
      if (f.kind === "text" || f.kind === "number") { const i = InputState.new({ placeholder: f.placeholder ?? "" }); i.on("change", changed); this.text[f.id] = i; }
      if (f.kind === "textarea") { const i = TextareaState.new({ placeholder: f.placeholder ?? "" }); i.set_auto_grow(2, 8); i.on("change", changed); this.text[f.id] = i; }
      if (["choice", "multi"].includes(f.kind) && f.other) { const i = InputState.new({ placeholder: "Other…" }); i.on("change", (_e, cx) => { if (f.kind === "choice" && i.value()) this.pick[f.id].clear(); cx.notify(); }); this.other[f.id] = i; }
      if (f.kind === "slider") { const s = SliderState.new({ min: f.min ?? 0, max: f.max ?? 100, step: f.step ?? 1, value: f.default ?? f.min ?? 0 }); s.on("change", changed); this.sl[f.id] = s; }
      if (f.kind === "date" || f.kind === "datetime") this.cal[f.id] = CalendarState.new();
      if (f.kind === "table") { const q = InputState.new({ placeholder: "Search" }); q.on("change", (_e, cx) => { this.tb[f.id].page = 0; cx.notify(); }); this.tb[f.id] = { q, sort: null, page: 0 }; }
      if (f.kind === "map") this.fh[f.id] = cx.focus_handle();
      const first = ["choice", "image_choice"].includes(f.kind) ? opts.filter((o) => o.recommended).map((o) => o.label) : [];
      this.put(f, f.default ?? (f.kind === "checkbox" ? false : f.kind === "ranking" ? opts.map((o) => o.label) : f.kind === "grid" ? {} : f.kind === "edit_table" ? f.rows ?? [] : f.multi ? first : first[0] ?? null));
    }
  }

  // Puts an answer into a field's controls: its default at first, a saved draft later. The inverse of `one`.
  put(f, v) {
    switch (f.kind) {
      case "choice": case "multi": case "dropdown": case "image_choice": {
        const list = [].concat(v ?? []), known = list.filter((x) => f.options.some((o) => o.label === x)), extra = list.find((x) => !known.includes(x));
        this.pick[f.id] = new Set(known); if (extra != null) this.other[f.id]?.set_value(String(extra)); break; }
      case "text": case "textarea": case "number": if (v != null) this.text[f.id].set_value(String(v)); break;
      case "slider": if (v != null) this.sl[f.id].set_value(v); break;
      case "time": this.tm[f.id] = this.parseTime(f, v); break;
      case "datetime": this.tm[f.id] = this.parseTime(f, v); // falls through: the date half
      case "date": { const d = f.range ? v : v ? String(v).slice(0, 10) : null; this.val[f.id] = d; const day = f.range ? d?.[0] : d; if (day) this.cal[f.id].set_value(day); break; }
      case "edit_table": this.ed[f.id] = (v ?? []).map((row) => this.row(f, row)); break;
      case "map": if (v && this.mp[f.id]) this.mp[f.id].pins = v.map((p) => [p.lat, p.lng]); break;
      default: if (!DISPLAY.has(f.kind)) this.val[f.id] = Array.isArray(v) ? [...v] : v;
    }
  }
  // One editable row: typed cells hold an input, the others their value. `k` keeps ids stable when rows above are deleted.
  row(f, row) {
    const c = {}, cal = {}; // a calendar cannot be created while drawing, so each date cell gets its own here
    for (const col of f.columns) {
      if (col.type === "date") { cal[col.key] = CalendarState.new(); if (row[col.key]) cal[col.key].set_value(row[col.key]); }
      if (["date", "select", "checkbox"].includes(col.type)) { c[col.key] = row[col.key] ?? (col.type === "checkbox" ? false : null); continue; }
      const i = InputState.new({ placeholder: "" }); if (row[col.key] != null) i.set_value(String(row[col.key])); i.on("change", (_e, cx) => cx.notify()); c[col.key] = i;
    }
    this.rows = (this.rows ?? 0) + 1;
    return { k: this.rows, c, cal };
  }
  highlight(f) {
    const v = String(f.value), old = this.code[f.id];
    if (old) { if (old.v !== v) { old.st.set_value(v); old.v = v; } return; }
    const t = theme(), st = EditorState.new({ language: LANG[f.language.toLowerCase()] ?? f.language.toLowerCase(), readonly: true, value: v, font_family: settings().font_family, font_size: 12, line_numbers: v.includes("\n"), folding: false,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
    this.code[f.id] = { st, v };
  }

  // Time model per field: fmt "12"|"24", hh as displayed (1-12 or 0-23), mm 0-59, ap "AM"|"PM". Answer is always 24-hour "HH:MM".
  parseTime(f, v) {
    const fmt = String(f.format ?? "12") === "24" ? "24" : "12";
    const m = /(\d{1,2}):(\d{2})\s*$/.exec(String(v ?? ""));
    const tm = { fmt, hh: null, mm: null, ap: "AM" };
    if (m) { const h = Number(m[1]); tm.mm = Number(m[2]); tm.ap = h >= 12 ? "PM" : "AM"; tm.hh = fmt === "24" ? h : h % 12 || 12; }
    return tm;
  }
  h24(tm) { return tm.hh == null ? null : tm.fmt === "24" ? tm.hh : (tm.hh % 12) + (tm.ap === "PM" ? 12 : 0); }
  timeStr(id) { const tm = this.tm[id], h = this.h24(tm); return h == null || tm.mm == null ? null : `${pad(h)}:${pad(tm.mm)}`; }
  setFmt(tm, fmt) {
    if (tm.fmt === fmt) return;
    const h = this.h24(tm);
    tm.fmt = fmt;
    if (h != null) { tm.ap = h >= 12 ? "PM" : "AM"; tm.hh = fmt === "24" ? h : h % 12 || 12; }
  }

  one(f) {
    const o = this.other[f.id]?.value().trim();
    switch (f.kind) {
      case "choice": return o || [...this.pick[f.id]][0] || null;
      case "dropdown": return [...this.pick[f.id]][0] ?? null;
      case "image_choice": return f.multi ? [...this.pick[f.id]] : [...this.pick[f.id]][0] ?? null;
      case "multi": return [...this.pick[f.id], ...(o ? [o] : [])];
      case "text": case "textarea": return this.text[f.id].value();
      case "number": return toNumber(this.text[f.id].value());
      case "slider": return this.sl[f.id].value();
      case "edit_table": return this.ed[f.id].map((r) => Object.fromEntries(f.columns.map((col) => { const x = r.c[col.key]; return [col.key, x?.value ? (col.type === "number" ? toNumber(x.value()) : x.value().trim()) : x]; })));
      case "time": return this.timeStr(f.id);
      case "datetime": { const d = this.val[f.id], tt = this.timeStr(f.id); return d && tt ? `${d} ${tt}` : d ?? null; }
      case "map": return (this.mp[f.id]?.pins ?? []).map(([lat, lng]) => ({ lat: +lat.toFixed(6), lng: +lng.toFixed(6) }));
      default: return this.val[f.id];
    }
  }
  shown(f, vals) { return [...(f._up ?? []), f.showIf].every((c) => !c || matches(c, vals[c.id])); }
  collect() {
    const vals = {};
    for (const f of allFields(this.spec)) if (!DISPLAY.has(f.kind)) vals[f.id] = this.one(f);
    const data = {};
    for (const f of allFields(this.spec)) if (!DISPLAY.has(f.kind) && this.shown(f, vals)) data[f.id] = vals[f.id];
    return data;
  }

  noteTexts() { return Object.fromEntries(allFields(this.spec).filter((f) => f.note && this.nt[f.id]).map((f) => [f.id, this.nt[f.id].st.value()])); }

  problems(data) {
    return allFields(this.spec).filter((f) => f.id in data).map((f) => ({ f, msg: problem(f, data[f.id]) })).filter((p) => p.msg);
  }

  finish(action, cx) {
    const cancelled = action === "cancel" && !this.show;
    let data, notes, bad;
    try { data = this.collect(); notes = notesFor(data, this.noteTexts()); bad = cancelled ? [] : this.problems(data); } catch (e) { this.err = `Internal error: ${e?.message ?? e}`; cx.notify(); return; }
    this.err = "";
    if (bad.length) {
      this.tried = true; // from here on each field shows its own problem, and loses it as soon as it is fixed
      if (this.spec.pages) { const pi = this.spec.pages.findIndex((p) => leaves(p.fields, []).some((f) => f.id === bad[0].f.id)); if (pi >= 0) this.page = pi; }
      cx.notify(); return;
    }
    if (this.show) return this.tell(action, data, notes, cx);
    this.done = "Sending…"; cx.notify();
    cx.spawn(async (cx) => {
      // Read the pane's id first: the CLI deletes the folder as soon as it has the answer.
      const pane = (await readTextFile(`${this.path}.pane`).catch(() => null))?.trim();
      try { await writeTextFile(`${this.path}.result.json`, JSON.stringify({ action, cancelled, data, ...(notes && { notes }) }, null, 2) + "\n", null); }
      catch (e) { this.done = null; this.err = `Could not write the answer: ${e?.message ?? e}`; cx.notify(); return; }
      // `sidecard ask` deletes the .pane file once it has read the answer. Still there after 3 s: nobody was waiting any more.
      let taken = cancelled || !pane;
      for (let i = 0; i < 12 && !taken; i++) { await cx.sleep(250); taken = await readTextFile(`${this.path}.pane`).then((x) => x === null, () => true); }
      if (!taken) return this.unread(cx);
      this.done = pane ? "Sent" : "Sent. You can close this pane"; cx.notify();
      await cx.sleep(600);
      if (pane) run("pane.close", { pane }); // never "the focused pane": that may be someone's terminal
    });
  }

  // The answer is saved but its agent had stopped waiting. A form in the history turns into the reopened card it would be from there, with its Send button.
  unread(cx) {
    this.late = true; this.done = null;
    if (this.path.includes("/sidecard/history/")) { this.past = "ask"; this.show = true; this.saved = this.path; this.answered = true; }
    else this.done = "Not collected";
    cx.notify();
  }
  // Keeps what was sent from a card in its history entry; answers it replaces stay under `earlier`.
  async record(action, data, notes) {
    if (!this.saved) return;
    const file = `${this.saved}.result.json`, old = await readTextFile(file).catch(() => null);
    const { earlier = [], ...last } = old ? JSON.parse(old) : {}, same = (x) => JSON.stringify([x.data, x.notes ?? null, this.past === "ask" || x.action]);
    const now = { action, cancelled: false, data, ...(notes && { notes }) };
    if (old && !last.cancelled && same(last) === same(now)) return;
    await writeTextFile(file, JSON.stringify({ ...now, ...(old && { earlier: [last, ...earlier] }) }, null, 2) + "\n", old);
    this.answered = true;
  }
  get cardId() { return this.saved?.split("/").at(-2) ?? ""; }

  // A button on a live card: typed into the agent's terminal as the person's message, with the card's answers if it has any.
  tell(id, data, notes, cx) {
    const a = (this.spec.actions ?? []).find((x) => x.id === id) ?? { label: "answers" }, title = this.spec.title ?? "card";
    const from = this.past ? ` from history (${this.cardId})` : "", what = this.past === "ask" ? "the person sends you this past form and its answers" : `button "${id}": ${a.message ?? a.label}`;
    if (this.telling) return;
    this.telling = true; this.note = "Sending…"; cx.notify();
    const answers = (Object.keys(data).length ? `\n${JSON.stringify(data)}` : "") + (notes ? `\nNotes: ${JSON.stringify(notes)}` : "");
    cx.spawn(async (cx) => {
      const err = await tellAgent(this.terminal, `Sidecard "${title}"${from}, ${what}${answers}${this.past ? `\nFull card: sidecard get ${this.cardId}` : ""}`);
      if (!err) await this.record(id, data, notes).catch(() => {}); // sent already: a failure to keep it must not look like a failure to send
      this.telling = false; this.err = err ?? ""; this.note = err ? "" : `Sent: ${a.message ?? a.label}`; if (!err) this.tried = this.late = false;
      cx.notify();
      await cx.sleep(4000); this.note = ""; cx.notify();
    });
  }

  render(cx) {
    if (this.comment) return renderComment(this.comment, cx);
    if (this.hist && !checking()) return renderHistory(this.hist, look());
    const t = look(), TONE = t.tones, s = this.spec;
    const vals = s ? Object.fromEntries(allFields(s).filter((f) => !DISPLAY.has(f.kind)).map((f) => [f.id, this.one(f)])) : {};
    const errs = s && this.tried ? Object.fromEntries(this.problems(this.collect()).map((p) => [p.f.id, p.msg])) : {}, bad = Object.keys(errs);
    const set = (id, v) => (_e, cx) => { this.val[id] = v; cx.notify(); };
    // Everything clickable is a Button, Radio or Checkbox, so Tab reaches it, Enter or Space presses it and a screen reader names it. They draw nothing themselves.
    const ring = (x) => x.border_color(t.ring);
    const press = (id, name, on) => Button.new(id).accessibility_label(String(name)).justify_start().cursor_pointer().focus(ring).on_click(on);
    const btn = (id, label, on, primary) => press(id, label, on).px(12).py(5).rounded(6).border_1().border_color(primary ? t.accent : t.border).text_size(12)
      .when(primary, (x) => x.bg(t.accent).text_color(t.accent_foreground).font_semibold())
      .hover((x) => x.bg(primary ? tint(t.accent, "dd") : t.hover)).child(label);
    const chip = (id, label, on, click, name, off) => press(id, name ?? label, click).selected(on).px(8).py(3).rounded(5).border_1().border_color(on ? t.accent : t.border).bg(on ? t.accent : t.background)
      .text_color(on ? t.accent_foreground : t.foreground).text_size(11.5).disabled(Boolean(off)).when(Boolean(off), (x) => x.opacity(0.4)).when(!on && !off, (x) => x.hover((y) => y.bg(t.hover))).child(label);
    const dot = (on, multi) => div().flex_none().w(14).h(14).rounded(multi ? R.sm : 7).border_2().border_color(on ? t.accent : t.dim).bg(on ? t.accent : t.background)
      .flex().items_center().justify_center().text_size(9).text_color(t.accent_foreground).when(on && multi, (x) => x.child("✓"));
    // Draws `draw(w)` at the width it really has (at most `want`): the pane, a card or half a row. Measured after layout, so a resized pane redraws.
    const fit = (id, want, al, draw) => { const have = this.fw[id];
      return h_flex().id(`fit-${id}`).w_full().min_w(0).overflow_hidden().when(al === "center", (x) => x.justify_center()).when(al === "right", (x) => x.justify_end())
        .on_size_change((z, cx) => { if (z.width >= 1 && Math.abs((this.fw[id] ?? 0) - z.width) > 1) { this.fw[id] = z.width; cx.notify(); } })
        .child(draw(Math.floor(Math.min(want ?? Infinity, have ?? 260)))); };
    const box = (st, Cmp) => Cmp.new(st).px(8).py(5).rounded(6).border_1().border_color(t.border).text_size(12).text_color(t.foreground);
    // read-only text is a selectable TextView so it can be selected and copied; ids only need to be unique within a render, and html (t) and markdown (m) views use separate prefixes so a reused number never carries the other kind's state
    let tn = 0;
    const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>").replace(/ {2}/g, "&nbsp; ");
    // A TextView does not inherit its parent's color, so it is set here.
    const sel = (x, color = t.foreground) => TextView.html(`t${tn++}`, esc(x)).selectable(true).text_color(color);
    // rich text: markdown (# headers, **bold**, *italic*, ~~strike~~, `code`, links, lists, quotes) plus ++underline++
    const md = (x, color = t.foreground) => TextView.markdown(`m${tn++}`, safe(x)).selectable(true).scrollable(false).w_full().text_color(color);
    const sub = (txt) => div().text_size(11).child(sel(txt, t.dim));

    const calendar = (id, c, cur, pick) => {
      const grid = c.month_days()[0], [from, to] = Array.isArray(cur) ? cur : [cur, null];
      const first = grid[0][0], start = new Date(`${first}T00:00:00Z`).getUTCDay();
      return v_flex().gap(4).p(8).rounded(8).border_1().border_color(t.border).bg(t.background).w(266).flex_none()
        .child(h_flex().items_center().child(chip(`${id}-pm`, "‹", false, (_e, cx) => { c.prev_month(); cx.notify(); }, "Previous month"))
          .child(div().flex_1().text_center().text_size(12).font_semibold().child(`${MONTHS[c.month() - 1]} ${c.year()}`))
          .child(chip(`${id}-nm`, "›", false, (_e, cx) => { c.next_month(); cx.notify(); }, "Next month")))
        .child(h_flex().children([0, 1, 2, 3, 4, 5, 6].map((i) => div().w(34).text_center().text_size(10).text_color(t.dim).child(DAYS[(start + i) % 7]))))
        .children(grid.map((week) => h_flex().children(week.map((day) => {
          const inMonth = Number(day.slice(5, 7)) === c.month(), on = day === from || day === to, mid = to && day > from && day < to;
          return press(`${id}-${day}`, day, (_e, cx) => { pick(day); cx.notify(); }).selected(on).w(34).h(28).rounded(mid ? 0 : 5).justify_center().text_size(11.5)
            .bg(on ? t.accent : mid ? tint(t.accent, "33") : t.background).text_color(on ? t.accent_foreground : inMonth ? t.foreground : t.dim).hover((x) => x.bg(on ? t.accent : t.hover))
            .border_1().border_color(day === c.today() || on ? t.accent : mid ? tint(t.accent, "00") : t.background).child(String(Number(day.slice(8))));
        }))));
    };
    // A surface floating over the form under its trigger. Popover closes it on Escape or a press elsewhere; `content` is only built while open.
    const drop = (key, trigger, content) => { const open = this.dd === key;
      return Popover.new(`po-${key}`).trigger(trigger).open(open).on_open_change((o, cx) => { this.dd = o ? key : this.dd === key ? null : this.dd; cx.notify(); })
        .when(open, (x) => x.content(div().mt(3).child(content()))); };
    const trig = (key, text, name, empty) => Button.new(key).accessibility_label(name).px(10).py(6).gap(8).rounded(6).border_1().border_color(this.dd === key ? t.accent : t.border).bg(t.background).cursor_pointer().text_size(12).focus(ring)
      .hover((x) => x.bg(t.hover)).child(div().flex_1().min_w(0).truncate().line_height("18px").when(Boolean(empty), (x) => x.text_color(t.dim)).child(text)).child(div().flex_none().text_size(10).text_color(t.dim).child("▾"));
    // A drop-down list, or a grid of `cols` short values. `items`: [{ value, label }].
    const menu = (key, name, cur, items, pick, w, cols) => drop(key, trig(key, cur, `${name}: ${cur}`, !items.some((i) => i.label === cur)).w(w), () => {
      const item = (it, i) => { const on = it.label === cur; return press(`${key}-${i}`, it.label, (_e, cx) => { pick(it.value); this.dd = null; cx.notify(); }).selected(on).set_position(i + 1, items.length).rounded(4).text_size(12).border_1().border_color(on ? t.accent : t.popover)
        .bg(on ? t.accent : t.popover).text_color(on ? t.accent_foreground : t.foreground).hover((y) => y.bg(on ? t.accent : t.raised ?? t.hover)); };
      const list = cols ? h_flex().flex_wrap().w(cols * 34 + 8).p(3).gap(2).children(items.map((it, i) => item(it, i).w(32).h(26).justify_center().child(it.label)))
        : v_flex().id(`${key}-l`).min_w(Math.max(w, 72)).max_w(420).max_h(260).overflow_y_scrollbar().p(3).gap(1).children(items.map((it, i) => item(it, i).px(8).py(4).child(it.label)));
      return list.rounded(6).border_1().border_color(t.border).bg(t.popover).shadow_lg(); });
    const timePicker = (f) => { const tm = this.tm[f.id], k = (x) => `${f.id}-${x}`, step = f.minuteStep ?? 1;
      const hours = tm.fmt === "24" ? Array.from({ length: 24 }, (_, i) => i) : Array.from({ length: 12 }, (_, i) => i + 1);
      const mins = Array.from({ length: Math.ceil(60 / step) }, (_, i) => i * step);
      const str = this.timeStr(f.id);
      return v_flex().gap(4)
        .child(h_flex().gap(8).items_start()
          .child(menu(k("fmt"), "Clock", tm.fmt === "12" ? "12-hour" : "24-hour", [{ value: "12", label: "12-hour" }, { value: "24", label: "24-hour" }], (v) => this.setFmt(tm, v), 104))
          .child(menu(k("hh"), "Hour", tm.hh == null ? "Hour" : pad(tm.hh), hours.map((h) => ({ value: h, label: pad(h) })), (v) => { tm.hh = v; if (tm.mm == null) tm.mm = 0; }, 76, 6))
          .child(div().pt(6).text_size(13).child(":"))
          .child(menu(k("mm"), "Minute", tm.mm == null ? "Min" : pad(tm.mm), mins.map((m) => ({ value: m, label: pad(m) })), (v) => { tm.mm = v; if (tm.hh == null) tm.hh = tm.fmt === "24" ? 0 : 12; }, 76, 10))
          .when(tm.fmt === "12", (x) => x.child(menu(k("ap"), "AM or PM", tm.ap, [{ value: "AM", label: "AM" }, { value: "PM", label: "PM" }], (v) => { tm.ap = v; }, 72))))
        .child(sub(str ? `Answer: ${str} (24-hour)` : "No time chosen")); };

    const badge = (v, tone) => div().px(SP.sm).py(1).rounded(R.full).bg(tint(TONE[tone], "26")).text_color(TONE[tone]).text_size(11).font_semibold().child(String(v));
    // Click a header to sort (up, down, as given); optional search box, totals row and pages. Long tables are paged, not scrolled: rows wrap, so their heights differ.
    const table = (f) => {
      const st = this.tb[f.id], cols = f.columns.map(column), v = tableView(f, { sort: st.sort, page: st.page, q: f.search ? st.q.value() : "" }), accent = palette(t.background)[0];
      const right = cols.map((c, i) => ["bar", "delta"].includes(c.kind) || (f.rows.length > 0 && f.rows.every((r) => r[i] == null || typeof r[i] === "number")));
      const peak = cols.map((c, i) => c.kind === "bar" ? Math.max(...f.rows.map((r) => Math.abs(r[i] ?? 0)), 1e-9) : 0);
      const valw = cols.map((c, i) => c.kind === "bar" ? Math.max(...f.rows.map((r) => fmt(r[i], c.format).length), 1) * 7.6 + 2 : 0); // one width for the numbers, so every bar has the same track
      // column width follows content: longest cell (header counted), clamped, as a share of the row
      const w1 = (x, c) => { if (c?.kind === "sparkline") return 12; const s = typeof x === "number" ? fmt(x, c?.format) : String(x ?? ""); return s.replace(/[*_~`+]/g, "").length * (s.includes("`") ? 1.9 : 1) + (c?.kind === "bar" ? 8 : c?.kind === "delta" ? 2 : 0); }; // markdown marks take no room; code is wider
      const wt = cols.map((c, i) => Math.min(44, Math.max(right[i] ? 4 : 8, w1(c.label) + 2, ...f.rows.map((r) => w1(r[i], c))))), tot = wt.reduce((a, b) => a + b, 0);
      const cell = (x, i) => { const c = cols[i];
        if (c.kind === "sparkline") return x?.length ? spark(x, 64, 18, accent) : "–";
        if (c.kind === "delta") { const d = signed(x, c.format, c.goodWhen); return sel(d.text, TONE[d.tone]); }
        if (c.kind === "bar") return h_flex().gap(6).items_center().child(div().flex_1().min_w(0).h(6).rounded(3).bg(t.hover).child(div().h(6).rounded(3).bg(accent).w(`${(Math.abs(x ?? 0) / peak[i]) * 100}%`))).child(div().w(valw[i]).flex_none().child(sel(fmt(x, c.format))));
        const k = STATUS[String(x).trim().toLowerCase()];
        return k ? h_flex().child(badge(x, k)) : typeof x === "number" ? sel(fmt(x, c.format)) : md(x ?? ""); };
      const wrapCell = (i, role) => div().role(role).w(`${(wt[i] / tot) * 100}%`).flex_none().min_w(0).px(8).py(4).text_size(12.5).whitespace_normal().when(right[i], (x) => x.text_right());
      const sort = (i) => (_e, cx) => { const [c, d] = st.sort ?? []; st.sort = c !== i ? [i, 1] : d === 1 ? [i, -1] : null; st.page = 0; cx.notify(); };
      const head = h_flex().role("row").items_center().bg(tint(t.accent, "26")).children(cols.map((c, i) => { const d = st.sort?.[0] === i ? st.sort[1] : 0;
        return wrapCell(i, "column_header").px(3).py(2).child(press(`${f.id}-h${i}`, `Sort by ${c.label}${d ? d > 0 ? ", now ascending" : ", now descending" : ""}`, sort(i)).w_full().min_w(0).px(4).py(2).gap(4).rounded(4).border_1().border_color(tint("#000000", "00"))
          .when(right[i], (x) => x.justify_end()).hover((x) => x.bg(t.hover)).tooltip(`${c.label} · click to sort`).child(div().min_w(0).truncate().font_semibold().child(c.label)).when(Boolean(d), (x) => x.child(div().flex_none().text_size(9).child(d > 0 ? "▲" : "▼")))); }));
      const row = (r, ri) => h_flex().role("row").items_start().border_t(1).border_color(t.border).when(ri % 2 === 1, (y) => y.bg(tint(t.accent, "0d"))).children(cols.map((_, i) => wrapCell(i, "cell").child(cell(r[i], i))));
      const total = v.totals && h_flex().role("row").border_t(1).border_color(t.dim).bg(t.hover).children(cols.map((c, i) => wrapCell(i, "cell").font_semibold().child(v.totals[i] != null ? sel(`${f.totals[c.label] === "average" ? "avg " : ""}${fmt(v.totals[i], c.format)}`) : i === 0 ? "Total" : "")));
      const turn = (d) => (_e, cx) => { st.page = v.page + d; cx.notify(); };
      return v_flex().w_full().gap(6).when(Boolean(f.search), (x) => x.child(box(st.q, Input)))
        .child(v_flex().role("table").accessibility_label(f.label ?? "Table").rounded(6).border_1().border_color(t.border).overflow_hidden().child(head).children(v.rows.map(row))
          .when(!v.rows.length, (x) => x.child(div().border_t(1).border_color(t.border).p(10).text_size(12).text_color(t.dim).child(st.q.value() ? "No rows match" : "No rows"))).when(Boolean(total), (x) => x.child(total)))
        .when(v.pages > 1, (x) => x.child(h_flex().gap(8).items_center().child(chip(`${f.id}-pp`, "‹", false, turn(-1), "Previous page", v.page === 0)).child(chip(`${f.id}-np`, "›", false, turn(1), "Next page", v.page >= v.pages - 1))
          .child(sub(`Page ${v.page + 1} of ${v.pages} · ${v.count} rows`))));
    };

    // Rows the person can correct, and add or delete with `addRows`. Answer: the rows as objects.
    const editTable = (f) => {
      const rows = this.ed[f.id], w = f.columns.map((c) => c.width ?? { checkbox: 64, number: 80, date: 108, select: 120 }[c.type] ?? 150), all = w.reduce((a, b) => a + b, 0);
      return fit(f.id, undefined, "left", (have) => { const k = Math.max(1, (have - 2 - (f.addRows ? 30 : 0)) / all); // spread over the pane; a narrower pane scrolls sideways
        const cell = (r, c, i) => { const id = `${f.id}-${r.k}-${c.key}`, x = r.c[c.key], at = div().w(w[i] * k).flex_none().p(3), name = `${c.label ?? c.key}, row ${rows.indexOf(r) + 1}`, put = (v) => { r.c[c.key] = v; };
          if (c.type === "checkbox") return at.flex().justify_center().child(Checkbox.new(id).accessibility_label(name).checked(Boolean(x)).cursor_pointer().rounded(5).border_1().border_color(t.background).focus(ring).on_change((v, cx) => { put(v); cx.notify(); }).child(dot(Boolean(x), true)));
          if (c.type === "select") return at.child(menu(id, name, x || "Select…", c.options.map((o) => ({ value: o, label: o })), put, w[i] * k - 6));
          if (c.type === "date") return at.child(drop(id, trig(id, x || "Date…", `${name}: ${x ?? "no date"}`, !x).w(w[i] * k - 6), () => calendar(id, r.cal[c.key], x, (d) => { put(d); this.dd = null; })));
          return at.child(box(x, Input).accessibility_label(name)); };
        const more = cutOff(f.columns.map((c) => c.label ?? c.key), w.map((x) => x * k), have - 2);
        return v_flex().w(have).gap(6).child(v_flex().id(`${f.id}-x`).w(have).overflow_x_scrollbar().rounded(6).border_1().border_color(t.border)
          .child(h_flex().min_w(all * k + (f.addRows ? 30 : 0)).bg(tint(t.accent, "26")).children(f.columns.map((c, i) => div().w(w[i] * k).flex_none().px(8).py(4).truncate().text_size(12).font_semibold().when(c.type === "checkbox", (x) => x.text_center()).child(`${c.label ?? c.key}${c.required ? " *" : ""}`))))
          .children(rows.map((r) => h_flex().min_w(all * k + (f.addRows ? 30 : 0)).items_center().border_t(1).border_color(t.border).children(f.columns.map((c, i) => cell(r, c, i)))
            .when(Boolean(f.addRows), (x) => x.child(press(`${f.id}-${r.k}-del`, `Delete row ${rows.indexOf(r) + 1}`, (_e, cx) => { this.ed[f.id] = rows.filter((y) => y !== r); cx.notify(); }).w(24).h(22).flex_none().justify_center().rounded(4).border_1().border_color(t.background).text_size(12).text_color(t.dim).hover((y) => y.bg(t.hover).text_color(TONE.danger)).child("✕")))))
          .when(!rows.length, (x) => x.child(div().p(10).text_size(12).text_color(t.dim).child("No rows"))))
          .when(more.length > 0, (x) => x.child(sub(`Scroll the table sideways for ${more.join(", ")} →`)))
          .when(Boolean(f.addRows), (x) => x.child(h_flex().child(chip(`${f.id}-add`, "+ Add row", false, (_e, cx) => { rows.push(this.row(f, {})); cx.notify(); })))); });
    };

    // Draggable, zoomable OpenStreetMap: tiles are fetched by `sidecard tiles` and laid out as absolutely placed images.
    const map = (f, w) => {
      const m = this.mp[f.id]; if (!m) return sub("Loading map…");
      const h = f.height ?? 240, x0 = m.x - w / 512, y0 = m.y - h / 512, n = 2 ** m.z;
      const [tx0, tx1, ty0, ty1] = [Math.floor(x0), Math.floor(x0 + w / 256), Math.max(0, Math.floor(y0)), Math.min(n - 1, Math.floor(y0 + h / 256))];
      const need = [];
      for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) if (!m.tiles[`${m.z}/${x}/${y}`] && !m.wait.has(`${m.z}/${x}/${y}`)) need.push(`${m.z}/${x}/${y}`);
      if (need.length) { need.forEach((k) => m.wait.add(k)); const z = m.z;
        cx.spawn(async (cx) => {
          const r = await exec(CLI(), ["tiles", String(z), String(tx0), String(tx1), String(ty0), String(ty1)]).catch(() => null);
          try { Object.assign(m.tiles, JSON.parse(r?.stdout || "{}")); } catch {}
          cx.notify();
        }); }
      const tiles = [];
      for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) { const p = m.tiles[`${m.z}/${x}/${y}`];
        tiles.push(div().absolute().left((x - x0) * 256).top((y - y0) * 256).w(256).h(256).when(Boolean(p), (d) => d.child(image(p).w(256).h(256)))); }
      const zoom = (d, at) => { const z = Math.max(2, Math.min(18, m.z + d)); if (z === m.z) return; const k = 2 ** (z - m.z); m.x *= k; m.y *= k; m.z = z; };
      const where = () => { const [lat, lng] = unproj(m.x, m.y, m.z); return [lat, lng]; };
      const surface = div().id(`map-${f.id}`).relative().w(w).h(h).overflow_hidden().rounded(6).bg("#ddd").cursor_pointer().border_1().border_color(t.border).focus(ring).track_focus(this.fh[f.id]).tab_index(0)
        .accessibility_label(`Map, ${m.pins.length} pins. Arrow keys move, plus and minus zoom, Enter drops a pin in the middle.`)
        .on_key_down((e, cx) => { const go = { left: [-0.25, 0], right: [0.25, 0], up: [0, -0.25], down: [0, 0.25] }[e.key];
          if (go) { m.x += go[0]; m.y += go[1]; } else if (e.key === "enter") m.pins.push(where()); else if (["=", "+"].includes(e.key)) zoom(1); else if (e.key === "-") zoom(-1); else return;
          cx.stop_propagation(); cx.notify(); })
        .on_mouse_down("left", (e) => { m.drag = { px: e.position.x, py: e.position.y, x: m.x, y: m.y, at: e.local_position }; m.moved = false; })
        .on_mouse_move((e, cx) => { if (!m.drag) return; if (e.pressed_button !== "left") { m.drag = null; return; }
          const dx = e.position.x - m.drag.px, dy = e.position.y - m.drag.py;
          if (Math.abs(dx) + Math.abs(dy) > 4) m.moved = true; if (m.moved) { m.x = m.drag.x - dx / 256; m.y = m.drag.y - dy / 256; cx.notify(); } })
        .on_mouse_up("left", (e, cx) => { const at = m.drag?.at ?? e.local_position;
          if (m.drag && !m.moved && at) { const [lat, lng] = unproj(x0 + at.x / 256, y0 + at.y / 256, m.z); m.pins.push([lat, lng]); }
          m.drag = null; cx.notify(); })
        .on_scroll_wheel((e, cx) => { const now = Date.now(); if (now - m.last < 250 || !e.delta.y) return; m.last = now; zoom(e.delta.y < 0 ? 1 : -1); cx.notify(); })
        .children(tiles)
        .children(m.pins.map(([lat, lng], i) => { const [px, py] = proj(lat, lng, m.z);
          return div().id(`pin-${f.id}-${i}`).absolute().left((px - x0) * 256 - 7).top((py - y0) * 256 - 14).w(14).h(14).rounded(7).bg("#e03131").border_2().border_color("#ffffff"); }))
        .child(div().absolute().right(0).bottom(0).px(4).bg("#ffffffcc").text_size(9).text_color("#333333").child("© OpenStreetMap contributors"));
      const [lat, lng] = m.pins.length ? m.pins[m.pins.length - 1] : where();
      const link = () => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=${m.z}/${lat}/${lng}`;
      return v_flex().w(w).gap(5).child(surface).child(h_flex().gap(6).items_center().flex_wrap()
        .child(chip(`${f.id}-in`, "+", false, (_e, cx) => { zoom(1); cx.notify(); }, "Zoom in")).child(chip(`${f.id}-out`, "−", false, (_e, cx) => { zoom(-1); cx.notify(); }, "Zoom out"))
        .child(chip(`${f.id}-clear`, "Clear pins", false, (_e, cx) => { m.pins = []; cx.notify(); }))
        .child(chip(`${f.id}-open`, "Open in OpenStreetMap", false, (_e, cx) => { cx.open_url(link()); }))
        .child(sub(`${m.pins.length} pin${m.pins.length === 1 ? "" : "s"}`)))
        .child(sub("Drag to pan · scroll or +/− to zoom · click to drop a pin"));
    };

    // A section that folds, on the headless Accordion: `collapsible: true` on any field with a label (`collapsed: true` starts it shut).
    const fold = (key, title, body, open) => Accordion.new(`acc-${key}`).w_full().rounded(R.lg).border_1().border_color(t.border).overflow_hidden().child(AccordionItem.new().open(open)
      .header(AccordionHeader.new(AccordionTrigger.new(`acc-t-${key}`).border_1().border_color(t.background).focus(ring).on_change((o, cx) => { this.acc[key] = o; cx.notify(); }).cursor_pointer().w_full()
        .child(h_flex().px(SP.md).py(SP.sm).gap(SP.sm).items_center().hover((x) => x.bg(t.hover))
          .child(div().w(12).flex_none().text_size(10).text_color(t.dim).child(open ? "▾" : "▸")).child(div().flex_1().min_w(0).text_size(12.5).font_semibold().child(sel(title))))).aria_level(3))
      .panel(AccordionPanel.new().child(div().p(SP.md).border_t(1).border_color(t.border).child(body))));
    // `note: true` on a question: a link that opens a box for whatever the answer alone cannot say. Removing the note clears it.
    const noteBox = (f) => { const n = this.nt[f.id], name = f.label ?? f.id;
      const flip = (_e, cx) => { n.open = !n.open; if (n.open) n.st.focus(); else n.st.set_value(""); cx.notify(); };
      const link = h_flex().child(press(`note-${f.id}`, n.open ? `Remove the note on ${name}` : `Add a note to ${name}`, flip).ml(-5).px(4).py(1).rounded(5).border_1().border_color(t.background).text_size(11).text_color(t.dim).hover((x) => x.bg(t.hover)).child(n.open ? "Remove note" : "+ Add a note"));
      return v_flex().gap(4).when(n.open, (x) => x.child(box(n.st, Textarea))).child(link); };
    const field = (f) => {
      if (f.collapsible && f.label) { const key = f.id ?? f.label; return fold(key, f.label, field({ ...f, collapsible: false, label: undefined, required: false }), this.acc[key] ?? !f.collapsed); }
      if (f.note && this.nt[f.id]) return v_flex().gap(5).child(field({ ...f, note: false })).child(noteBox(f));
      const inside = () => f.fields.filter((c) => this.shown(c, vals));
      if (f.kind === "row") { const kids = inside(); // side by side while each gets 110px, else stacked
        return fit(f._k, undefined, "left", (w) => (w / Math.max(1, kids.length) < 110 ? v_flex() : h_flex().items_start()).w(w).gap(12).children(kids.map((c) => (w / Math.max(1, kids.length) < 110 ? div().w_full() : div().flex_1().min_w(0)).child(field(c))))); }
      if (f.kind === "card") return v_flex().gap(12).p(12).rounded(8).border_1().border_color(t.border)
        .when(Boolean(f.label), (x) => x.child(div().text_size(13).font_semibold().child(f.label))).children(inside().map(field));
      const label = div().text_size(12).font_semibold().child(sel(`${f.label ?? ""}${f.required ? " *" : ""}`));
      // `align`: left | center | right for the title, hint and body; media (image, video, chart, map) default to center
      const al = f.align ?? (["image", "video", "chart", "map"].includes(f.kind) ? "center" : "left");
      const head = [...(f.label || f.required ? [label] : []), ...(f.hint ? [div().text_size(11).child(al === "left" ? md(f.hint, t.muted) : sel(f.hint, t.muted))] : [])];
      const wrap = (...kids) => v_flex().gap(5).when(al === "center", (x) => x.items_center()).when(al === "right", (x) => x.items_end()).children(head).children(kids)
        .when(Boolean(errs[f.id]), (x) => x.child(div().id(`err-${f.id}`).role("alert").accessibility_label(errs[f.id]).text_size(11.5).text_color(TONE.danger).child(`⚠ ${errs[f.id]}`)));
      switch (f.kind) {
        case "table": return wrap(table(f));
        case "metric": { const d = change(f), num = typeof f.value === "number" ? fmt(f.value, f.format) : String(f.value);
          return v_flex().gap(2).when(Boolean(f.label), (x) => x.child(sub(f.label)))
            .child(h_flex().gap(4).items_end().child(div().text_size(24).font_semibold().child(sel(num))).when(Boolean(f.unit), (x) => x.child(div().pb(4).child(sub(f.unit)))))
            .when(Boolean(d), (x) => x.child(div().text_size(11).child(sel(d.text, TONE[d.tone] ?? t.muted))))
            .when(Boolean(f.trend?.length), (x) => x.child(fit(f.id, 160, "left", (w) => spark(f.trend, w, 28, palette(t.background)[0])))); }
        case "steps": return wrap(...f.steps.map((s) => { const [mark, color] = STEP[s.status] ?? STEP.pending;
          return h_flex().gap(8).items_start().child(div().w(14).flex_none().text_size(12).text_color(color ? TONE[color] : t.dim).child(mark))
            .child(v_flex().flex_1().min_w(0).child(div().text_size(12).whitespace_normal().child(md(s.label))).when(Boolean(s.detail), (x) => x.child(div().text_size(11).child(md(s.detail, t.muted))))); }));
        case "code": { const ed = this.code[f.id], lines = String(f.value).split("\n").length;
          return wrap(ed ? div().w_full().h(Math.min(420, lines * 18 + 18)).rounded(6).border_1().border_color(t.border).overflow_hidden().child(Editor.new(ed.st).size_full())
            : v_flex().w_full().p(8).rounded(6).border_1().border_color(t.border).bg(t.hover).font_family(settings().font_family).text_size(11.5).child(sel(f.value)),
            h_flex().child(chip(`${f.id}-copy`, "Copy", false, (_e, cx) => { cx.write_to_clipboard(String(f.value)); }))); }
        case "section": return h_flex().pt(SP.sm).gap(SP.sm).items_center().child(div().w(3).h(16).flex_none().rounded(R.full).bg(TONE[f.tone] ?? TONE.info)).child(div().text_size(15).font_semibold().child(f.label ?? ""));
        case "info": { const tn = TONE[f.tone], body = div().text_size(13).whitespace_normal().child(md(f.value ?? ""));
          return tn ? h_flex().gap(SP.sm).items_start().p(SP.md).rounded(R.lg).border_1().border_color(tint(tn, "55")).bg(tint(tn, "1a"))
            .child(div().w(16).flex_none().text_size(14).font_semibold().text_color(tn).child(ICONS[f.tone])).child(v_flex().flex_1().min_w(0).gap(2).children(head).child(body))
            : v_flex().gap(2).children(head).child(body); }
        case "image": { const want = f.width ?? 360, h = f.height ?? 200;
          return wrap(fit(f.id, want, al, (w) => image(f.src).w(w).h(Math.round(h * w / want)).rounded(6))).when(Boolean(f.caption), (x) => x.child(sub(f.caption))); }
        case "video": { const go = (_e, cx) => { cx.open_url(`https://www.youtube.com/watch?v=${ytId(f.url)}`); };
          return wrap(fit(f.id, f.width ?? 400, al, (w) => { const h = Math.round(w * 9 / 16);
            return press(`${f.id}-play`, `Play ${f.title ?? f.label ?? "video"} in the browser`, go).relative().w(w).h(h).rounded(6).overflow_hidden().border_1().border_color(t.border).child(image(f.src).w(w).h(h))
              .child(div().absolute().left(w / 2 - 22).top(h / 2 - 16).w(44).h(32).rounded(8).bg("#e03131").flex().items_center().justify_center().text_color("#ffffff").text_size(14).child("▶")); }),
            h_flex().gap(6).items_center().child(chip(`${f.id}-open`, "Play in browser", false, go)).when(Boolean(f.title), (x) => x.child(sub(f.title)))); }
        case "map": return wrap(fit(f.id, f.width ?? 560, al, (w) => map(f, w)));
        case "chart": return wrap(fit(f.id, undefined, al, (w) => chart(f, w, t)));
        case "edit_table": return wrap(editTable(f));
        case "progress": { const pct = Math.max(0, Math.min(1, Number(f.value) || 0)); return wrap(Progress.new(`p-${f.id}`).value(Math.round(pct * 100)).w_full().child(ProgressTrack.new().h(6).rounded(R.full).bg(t.border).overflow_hidden()
            .child(ProgressIndicator.new().h(6).rounded(R.full).bg(TONE[f.tone] ?? (pct >= 1 ? TONE.success : t.accent)).w(`${Math.round(pct * 100)}%`).transition("width", { duration: 300, easing: "ease-out" }))))
          .when(Boolean(f.text), (x) => x.child(sub(f.text))); }
        case "checkbox": if (f.style === "switch") { const on = Boolean(this.val[f.id]); // Switch is headless: the pill and the sliding thumb are drawn here
          return h_flex().h(24).gap(10).items_center().child(Switch.new(`f-${f.id}`).accessibility_label(String(f.label ?? f.id)).checked(on).on_change((v, cx) => { this.val[f.id] = v; cx.notify(); })
            .relative().flex_none().w(36).h(20).rounded(R.full).bg(on ? t.accent : t.border).border_1().border_color(on ? t.accent : t.border).focus(ring).cursor_pointer()
            .child(div().absolute().top(1).left(on ? 18 : 2).w(16).h(16).rounded(R.full).bg("#ffffff").transition("left", FADE))).child(label); }
          return (Checkbox.new(`f-${f.id}`).accessibility_label(String(f.label ?? f.id)).checked(Boolean(this.val[f.id])).on_change((v, cx) => { this.val[f.id] = v; cx.notify(); })
            .flex().h(24).gap(8).items_center().justify_start().ml(-5).px(4).rounded(5).border_1().border_color(t.background).focus(ring).cursor_pointer().child(dot(this.val[f.id], true)).child(label));
        case "text": return wrap(box(this.text[f.id], Input));
        case "number": return wrap(box(this.text[f.id], Input), ...(f.min != null || f.max != null ? [sub(`${f.min ?? "…"} to ${f.max ?? "…"}`)] : []));
        case "textarea": return wrap(box(this.text[f.id], Textarea));
        case "rating": { const max = f.max ?? 5, v = this.val[f.id] ?? 0;
          return wrap(h_flex().gap(2).children(Array.from({ length: max }, (_, i) => press(`${f.id}-s${i}`, `${i + 1} of ${max}`, set(f.id, v === i + 1 ? null : i + 1)).selected(i < v).px(2).rounded(5).border_1().border_color(t.background).text_size(26).line_height("30px").text_color(i < v ? TONE.warning : t.dim).child(i < v ? "★" : "☆"))), ...(v ? [sub(`${v} / ${max}`)] : [])); }
        case "scale": { const lo = f.min ?? 1, hi = f.max ?? 5, v = this.val[f.id];
          return wrap(h_flex().gap(8).items_end().child(div().text_size(11).text_color(t.dim).max_w(90).child(f.minLabel ?? ""))
            .children(Array.from({ length: hi - lo + 1 }, (_, i) => press(`${f.id}-c${i}`, String(lo + i), set(f.id, v === lo + i ? null : lo + i)).selected(v === lo + i).flex_col().gap(3).items_center().justify_center().px(3).py(2).rounded(5).border_1().border_color(t.background)
              .child(div().text_size(11).child(String(lo + i))).child(dot(v === lo + i, false))))
            .child(div().text_size(11).text_color(t.dim).max_w(90).child(f.maxLabel ?? ""))); }
        case "slider": { const st = this.sl[f.id];
          return wrap(h_flex().gap(10).items_center().child(div().flex_1().min_w(0).child(Slider.new(st).child(SliderTrack.new(st).flex().items_center().h(24).w_full()
            .child(SliderIndicator.new(st).relative().w_full().h(6).rounded(3).bg(t.border).range_style((fill) => fill.rounded(3).bg(t.accent)).child(SliderThumb.new(st).size(16).rounded(8).bg(t.accent).ml(-8).mt(-5))))))
            .child(div().w(44).flex_none().text_right().text_size(12).child(String(st.value())))); }
        case "date": { const v = this.val[f.id], c = this.cal[f.id];
          return wrap(calendar(f.id, c, v, (d) => { if (f.range) this.val[f.id] = pickRange(v, d); else { this.val[f.id] = d; c.set_value(d); } }),
            sub(f.range ? (v?.[1] ? `${v[0]} to ${v[1]}` : v?.[0] ? `From ${v[0]}; now pick the end` : "Pick a start and an end") : v ? `Selected ${v}` : "No date chosen")); }
        case "time": return wrap(timePicker(f));
        case "datetime": return wrap(calendar(f.id, this.cal[f.id], this.val[f.id], (d) => { this.val[f.id] = d; this.cal[f.id].set_value(d); }), timePicker(f));
        case "ranking": { const order = this.val[f.id]; const mv = (i, d) => (_e, cx) => { const j = i + d; if (j < 0 || j >= order.length) return; [order[i], order[j]] = [order[j], order[i]]; cx.notify(); };
          return wrap(...order.map((o, i) => h_flex().gap(8).items_center().px(10).py(5).rounded(7).border_1().border_color(t.border)
            .child(div().w(18).text_size(11).text_color(t.dim).child(String(i + 1))).child(div().flex_1().min_w(0).text_size(12).child(o))
            .child(chip(`${f.id}-u${i}`, "▲", false, mv(i, -1), `Move ${o} up`)).child(chip(`${f.id}-d${i}`, "▼", false, mv(i, 1), `Move ${o} down`)))); }
        case "grid": { const g = this.val[f.id];
          return wrap(fit(f.id, undefined, "left", (w) => { const gw = Math.max(34, Math.min(70, (w * 0.65) / f.cols.length));
            return v_flex().w(w).child(h_flex().child(div().flex_1().min_w(0)).children(f.cols.map((c) => div().id(`${f.id}-gh${c}`).w(gw).flex_none().px(2).truncate().text_center().text_size(10.5).text_color(t.dim).tooltip(String(c)).child(String(c)))))
              .children(f.rows.map((r, ri) => h_flex().items_center().py(3).child(div().flex_1().min_w(0).whitespace_normal().text_size(12).child(String(r)))
                .children(f.cols.map((c, ci) => div().w(gw).flex_none().flex().justify_center().child(Radio.new(`${f.id}-${ri}-${ci}`).accessibility_label(`${r}: ${c}`).checked(g[r] === c).p(2).rounded(9).border_1().border_color(t.background).focus(ring).cursor_pointer()
                  .on_change((_v, cx) => { g[r] = c; cx.notify(); }).child(dot(g[r] === c, false))))))); })); }
        case "image_choice": { const sel = this.pick[f.id], want = f.width ?? 150;
          return wrap(fit(f.id, undefined, al, (have) => { const w = Math.min(want, have - 16), h = Math.round((f.height ?? 100) * w / want);
            return h_flex().w(have).gap(8).flex_wrap().when(al === "center", (x) => x.justify_center()).children(f.options.map((o, i) => { const on = sel.has(o.label);
              return press(`${f.id}-i${i}`, o.label, (_e, cx) => { if (f.multi) { on ? sel.delete(o.label) : sel.add(o.label); } else { sel.clear(); sel.add(o.label); } cx.notify(); }).selected(on).flex_col().gap(4).p(6).rounded(8).border_2().border_color(on ? t.accent : t.border).hover((x) => x.bg(t.hover))
                .child(image(o.image).w(w).h(h).rounded(5)).child(h_flex().w(w).gap(6).items_center().justify_center().when(Boolean(f.multi), (x) => x.child(dot(on, true))).child(div().min_w(0).truncate().text_size(12).child(o.label))); })); })); }
        case "dropdown": { const cur = [...this.pick[f.id]][0];
          return wrap(fit(f.id, undefined, al, (w) => menu(`${f.id}-dd`, f.label ?? f.id, cur ?? f.placeholder ?? "Select…", f.options.map((o) => ({ value: o.label, label: o.label })), (v) => { this.pick[f.id] = new Set([v]); }, w))); }
        default: { const multi = f.kind === "multi", sel = this.pick[f.id];
          return wrap(...f.options.map((o, i) => (multi ? Checkbox : Radio).new(`o-${f.id}-${i}`).checked(sel.has(o.label)).accessibility_label(`${o.label}${o.description ? `. ${o.description}` : ""}${o.recommended ? ". Recommended" : ""}`)
            .w_full().flex().justify_start().focus(ring).gap(10).items_center().px(10).py(7).rounded(7).border_1()
            .border_color(sel.has(o.label) ? t.accent : t.border).when(sel.has(o.label), (x) => x.bg(tint(t.accent, "1a"))).cursor_pointer().hover((x) => x.bg(t.hover))
            .on_change((_v, cx) => { if (multi) { sel.has(o.label) ? sel.delete(o.label) : sel.add(o.label); } else { sel.clear(); sel.add(o.label); this.other[f.id]?.set_value(""); } cx.notify(); })
            .child(dot(sel.has(o.label), multi))
            .child(v_flex().flex_1().min_w(0).child(div().text_size(12).child(o.label)).when(Boolean(o.description), (x) => x.child(div().text_size(10.5).text_color(t.dim).child(o.description))))
            .when(Boolean(o.recommended), (x) => x.child(div().flex_none().text_size(10.5).text_color(TONE.success).child("★ recommended")))),
            ...(this.other[f.id] ? [box(this.other[f.id], Input)] : [])); }
      }
    };

    const pages = s?.pages, pg = pages ? pages[Math.min(this.page, pages.length - 1)] : null;
    const fields = s ? (pg ? pg.fields : s.fields).filter((f) => this.shown(f, vals)) : []; // top level; containers filter their own
    const last = !pages || this.page >= pages.length - 1;
    const to = this.past && agents().find((a) => a.address === this.terminal); // a past card goes to the agent it was reopened beside; without one it can only be read
    const acts = s ? this.past ? (!to ? [] : this.past === "show" && s.actions?.length ? s.actions : [{ id: "send", label: `Send to ${to.app ?? "the agent"} in ${to.space_name}` }]) : (s.actions ?? (this.show || (s.live && !allFields(s).some((f) => !DISPLAY.has(f.kind))) ? [] : ACTIONS)) : [];
    const when = this.past && `${this.cardId.slice(0, 4)}-${this.cardId.slice(4, 6)}-${this.cardId.slice(6, 8)}${this.past === "ask" && !this.answered ? " · never answered" : ""}${to ? "" : " · read only, no agent here"}`;
    return v_flex().id("sidecard").font_family("Noto Sans").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).items_center().border_b(1).border_color(t.border)
        .gap(SP.sm).child(div().w(8).h(8).flex_none().rounded(R.full).bg(TONE.info))
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(s?.title ?? "Sidecard"))
        .child(h_flex().flex_none().max_w("60%").gap(5).items_center().text_size(11).text_color(t.dim)
          .when(!this.done && (this.show || s?.live), (x) => x.when(!this.past, (y) => y.child(div().w(6).h(6).rounded(R.full).bg(TONE.success))))
          .child(div().min_w(0).truncate().child(this.done || this.note || when || (this.show || s?.live ? "live" : pages ? `${this.page + 1} / ${pages.length}` : "")))))
      .when(Boolean(pages), (x) => x.child(Tabs.new("pages").flex_none().px(SP.md).border_b(1).border_color(t.border).child(h_flex().gap(SP.xs).flex_wrap().children(pages.map((p, i) => { const on = i === this.page;
        return Tab.new(`tab-${i}`).selected(on).px(SP.md).py(SP.sm).text_size(12).cursor_pointer().border_b(2).border_color(on ? t.accent : t.background).text_color(on ? t.foreground : t.dim)
          .when(on, (y) => y.font_semibold()).hover((y) => y.text_color(t.foreground)).on_click((_e, cx) => { this.page = i; this.dd = null; cx.notify(); }).child(p.title ?? `Page ${i + 1}`); })))))
      .child(v_flex().id("sv-scroll").flex_1().min_h(0).overflow_y_scrollbar().p(14).child(v_flex().w_full().max_w(820).gap(16)
        .when(Boolean(s?.description) && (!pages || this.page === 0), (x) => x.child(div().text_size(13).whitespace_normal().child(md(s.description, t.muted))))
        .when(!s && !this.err, (x) => x.child(div().text_color(t.dim).child("Loading…")))
        .children(fields.map(field))))
      .when(checking(), (x) => x.child(renderHistory(this.hist, t)))
      .when(Boolean(this.late), (x) => x.child(div().id("late").role("alert").flex_none().px(14).py(8).bg(tint(TONE.warning, "22")).border_t(1).border_color(TONE.warning).text_size(12).whitespace_normal()
        .child(`⚠ The agent had stopped waiting, so it has not seen this. ${!this.past ? "This form is not kept in History, so tell the agent yourself." : to ? "Your answer is saved in History; press the button below to send it." : "Your answer is saved in History; open it there beside an agent to send it."}`)))
      .when(Boolean(this.err), (x) => x.child(div().flex_none().px(14).py(8).bg(tint(TONE.danger, "22")).border_t(1).border_color(TONE.danger).text_size(12).text_color(t.foreground).whitespace_normal().child(`⚠ ${this.err}`)))
      .when(bad.length > 0 && !this.done, (x) => x.child(div().flex_none().px(14).py(8).bg(tint(TONE.danger, "22")).border_t(1).border_color(TONE.danger).text_size(12).whitespace_normal()
        .child(`⚠ ${bad.length === 1 ? "One answer needs" : `${bad.length} answers need`} fixing: ${allFields(s).filter((f) => errs[f.id]).map((f) => f.label ?? f.id).join(", ")}`)))
      .when((acts.length > 0 || !last) && !this.done, (x) => x.child(h_flex().flex_none().flex_wrap().gap(8).p(12).border_t(1).border_color(t.border)
        .when(this.page > 0, (y) => y.child(btn("back", "‹ Back", (_e, cx) => { this.page--; this.dd = null; cx.notify(); })))
        .when(!last, (y) => y.child(btn("next", "Next ›", (_e, cx) => { this.page++; this.dd = null; cx.notify(); }, true)))
        .children(acts.filter((a) => last || !a.primary).map((a) => btn(`act-${a.id}`, a.label, (_e, cx) => this.finish(a.id, cx), a.primary)
          .when(this.show && Boolean(a.message), (x) => x.tooltip(`Sends: ${a.message}`).accessibility_label(`${a.label}. Sends: ${a.message}`))))));
  }
}
