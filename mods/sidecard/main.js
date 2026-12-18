// Sidecard: a form pane an agent fires from the shell (`sidecard ask spec.json`). Props: { spec: "/abs/spec.json" }.
// Spec: { title, description?, fields | pages:[{title, fields}], actions?, live? }. Answers -> <spec>.result.json { action, cancelled, data }.
// Field kinds are listed in KINDS; every field may carry `showIf: {id, equals | in | not}` and `required`. See ~/.claude/skills/sidecard/SKILL.md.
import { View, div, image, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, Tabs, Tab, Switch, Progress, ProgressTrack, ProgressIndicator, Accordion, AccordionItem, AccordionHeader, AccordionPanel, AccordionTrigger, TextView, InputState, Input, TextareaState, Textarea, CalendarState, SliderState, Slider, SliderTrack, SliderIndicator, SliderThumb } from "gpui-base";
import { theme, props, readTextFile, writeTextFile, run, checking, settings, exec, home } from "herdr";
import { startComment, renderComment } from "./comment.js";
import { safe } from "./safe.js"; // markdown sanitiser for untrusted text
// Local spacing and radius scale (the same names as gpui-base's tokens, which a mod cannot read: theme() only returns colors).
const SP = { xs: 4, sm: 8, md: 12, lg: 16 }, R = { sm: 4, md: 6, lg: 8, full: 999 };
// Color roles: `tone` (info | success | warning | danger | note) on an info callout, a section bar or a progress bar; table cells that are exactly a status word get a badge.
const TONES = { info: ["#5b7bf0", "ℹ"], success: ["#6fcf97", "✓"], warning: ["#e5c07b", "⚠"], danger: ["#e06c75", "✕"], note: ["#c678dd", "✦"] };
const STATUS = { ok: "success", pass: "success", passed: "success", success: "success", done: "success", yes: "success", active: "info", running: "info",
  fail: "danger", failed: "danger", error: "danger", no: "danger", blocked: "danger", warn: "warning", warning: "warning", pending: "warning", slow: "warning" };
const tint = (c, a) => (/^#[0-9a-f]{6}$/i.test(c) ? c + a : c); // c + alpha as #rrggbbaa; a non-hex theme color is returned as is
const FADE = { duration: 150, easing: "ease-out" };

export const KINDS = ["choice", "multi", "dropdown", "image_choice", "text", "textarea", "number", "checkbox", "rating", "scale", "slider", "date", "time", "datetime", "ranking", "grid", "info", "section", "image", "chart", "progress", "table", "metric", "steps", "code", "map", "video", "row", "card"];
const DISPLAY = new Set(["info", "section", "image", "chart", "progress", "table", "metric", "steps", "code", "video"]);
const CONTAINERS = new Set(["row", "card"]); // layout only: hold `fields`, have no answer
const STEP = { done: ["✓", "#6fcf97"], active: ["●", "#5b7bf0"], pending: ["○", null], failed: ["✗", "#e06c75"] };
// A YouTube link or bare 11-character id; only the id is kept, so the browser is only ever sent to youtube.com.
export const ytId = (u) => { const m = String(u ?? "").match(/^[\w-]{11}$|(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})/); return m ? m[1] ?? m[0] : null; };
const WITH_OPTIONS = new Set(["choice", "multi", "dropdown", "image_choice", "ranking"]);
const ACTIONS = [{ id: "submit", label: "Submit", primary: true }, { id: "cancel", label: "Cancel" }];
const PALETTE = ["#5b7bf0", "#6fcf97", "#e5c07b", "#e06c75", "#c678dd", "#56b6c2"];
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
// Returns an error string, or null. The sidecard script repeats these rules.
export const validate = (s) => {
  if (!s || typeof s !== "object" || !(Array.isArray(s.fields) || Array.isArray(s.pages))) return "spec needs fields or pages";
  if (s.pages && s.pages.some((p) => !Array.isArray(p.fields))) return "every page needs a fields array";
  const ids = new Set();
  for (const f of nodes(top(s))) {
    if (CONTAINERS.has(f.kind)) { if (!Array.isArray(f.fields)) return `${f.kind}: fields array required`; continue; }
    if (!f.id || ids.has(f.id)) return `field id missing or duplicate: ${f.id}`;
    ids.add(f.id);
    if (!KINDS.includes(f.kind)) return `field ${f.id}: unknown kind ${f.kind}`;
    if (WITH_OPTIONS.has(f.kind) && !(f.options?.length)) return `field ${f.id}: options required`;
    if (f.kind === "grid" && !(f.rows?.length && f.cols?.length)) return `field ${f.id}: rows and cols required`;
    if (f.kind === "chart" && !(f.data?.length)) return `field ${f.id}: data required ([{label,value}])`;
    if (f.kind === "image" && !f.src) return `field ${f.id}: src required`;
    if (f.kind === "video" && !ytId(f.url)) return `field ${f.id}: url must be a YouTube link or video id`;
    if (f.kind === "table" && !(f.columns?.length && Array.isArray(f.rows) && f.rows.every(Array.isArray))) return `field ${f.id}: columns and rows (a list of lists) required`;
    if (f.kind === "map" && !(f.center || f.markers?.length)) return `field ${f.id}: center or markers required`;
    if (f.kind === "steps" && !(Array.isArray(f.steps) && f.steps.length)) return `field ${f.id}: steps required ([{label,status}])`;
    if ((f.kind === "metric" || f.kind === "code") && f.value == null) return `field ${f.id}: value required`;
  }
  return null;
};
export const matches = (c, v) => c.equals !== undefined ? JSON.stringify(v) === JSON.stringify(c.equals) : c.in ? [].concat(v ?? []).some((x) => c.in.includes(x)) : c.not !== undefined ? JSON.stringify(v) !== JSON.stringify(c.not) : true;
export const isEmpty = (f, v) => v == null || v === "" || (Array.isArray(v) && !v.length) || (f.kind === "rating" && !v)
  || (f.kind === "grid" && f.rows.some((r) => !v?.[r])) || (f.kind === "datetime" && !(v && v.includes(" ")));

const FIXTURE = { title: "Check", pages: [{ title: "P1", fields: [
  { id: "a", kind: "choice", label: "A", options: [{ label: "x", recommended: true }], other: true },
  { id: "dd", kind: "dropdown", label: "D", options: ["p", "q"] }, { id: "ic", kind: "image_choice", label: "I", options: [{ label: "i", image: "x.png" }] },
  { id: "n", kind: "number", label: "N", min: 0, max: 5 }, { id: "r", kind: "rating", label: "R", default: 3 }, { id: "sc", kind: "scale", label: "S", minLabel: "lo", maxLabel: "hi" },
  { id: "sl", kind: "slider", label: "Sl", min: 0, max: 10, default: 4 }, { id: "d", kind: "datetime", label: "D" }, { id: "t", kind: "time", label: "T" },
  { id: "rk", kind: "ranking", label: "Rk", options: ["a", "b"] }, { id: "g", kind: "grid", label: "G", rows: ["r1"], cols: ["c1", "c2"] }] },
  { title: "P2", fields: [{ id: "ch", kind: "chart", label: "C", type: "bar", data: [{ label: "a", value: 3 }, { label: "b", value: 5 }] },
    { id: "ch2", kind: "chart", label: "C2", type: "hbar", data: [{ label: "a", value: 3 }] }, { id: "ch3", kind: "chart", label: "C3", type: "stack", data: [{ label: "a", value: 3 }, { label: "b", value: 1 }] },
    { id: "ch4", kind: "chart", label: "C4", type: "line", data: [{ label: "a", value: -1 }, { label: "b", value: 4 }] }, { id: "ch5", kind: "chart", label: "C5", type: "pie", data: [{ label: "a", value: 3 }, { label: "b", value: 0 }] },
    { id: "im", kind: "image", label: "Im", src: "x.png" }, { id: "se", kind: "section", label: "Sec" }, { id: "pr", kind: "progress", label: "P", value: 0.5 },
    { id: "m", kind: "multi", label: "M", options: ["a"], showIf: { id: "a", equals: "x" } }, { id: "ta", kind: "textarea", label: "T" }, { id: "ck", kind: "checkbox", label: "C" },
    { kind: "row", fields: [{ kind: "card", label: "Card", fields: [{ id: "mt", kind: "metric", label: "M", value: 3, unit: "ms", delta: "+1" }] },
      { id: "st", kind: "steps", steps: [{ label: "a", status: "done", detail: "d" }, { label: "b" }] }] },
    { id: "yt", kind: "video", label: "V", url: "https://youtu.be/dQw4w9WgXcQ" },
    { id: "tb", kind: "table", label: "T", columns: ["a", "b"], rows: [["x", 1], ["y", 2]] }, { id: "cd", kind: "code", label: "Code", value: "one\ntwo" }] }] };

export default class Sidecard extends View {
  init(p, cx) {
    this.path = p?.spec ?? props()?.spec; this.show = Boolean(p?.show ?? props()?.show);
    // Opened without a spec (the "Comment on selection" palette entry): comment mode.
    this.comment = !this.path && !checking() ? startComment() : null;
    if (this.comment) return;
    this.made = new Set(); this.spec = null; this.err = ""; this.done = null; this.raw = null; this.page = 0; this.dd = null; this.acc = {};
    this.mp = {}; this.pick = {}; this.other = {}; this.text = {}; this.val = {}; this.cal = {}; this.sl = {}; this.tm = {};
    if (checking()) { this.spec = { ...FIXTURE, pages: [{ title: "All", fields: allFields(FIXTURE) }, { title: "Two", fields: [] }] }; this.build(); return; }
    this.load(cx);
    cx.timer.every(1500, (cx) => { if ((this.show || this.spec?.live) && !this.done) this.load(cx); });
  }

  load(cx) {
    cx.spawn(async (cx) => {
      const raw = await readTextFile(this.path).catch(() => null);
      if (raw === this.raw) return;
      this.raw = raw;
      let s = null, err;
      try { s = JSON.parse(raw ?? ""); err = validate(s) ?? ""; }
      catch { err = "spec is missing or not valid JSON"; }
      if (!err) err = await this.localize(s);
      if (raw !== this.raw) return; // a newer reread started while images were copying
      this.err = err;
      if (s && !validate(s)) { this.spec = s; this.build(); }
      cx.notify();
    });
  }

  // Images a live card gained since it opened still have their original paths: copy them where the app can read them.
  async localize(s) {
    let err = "";
    const fix = async (holder, key) => {
      if (!holder[key] || String(holder[key]).startsWith("data/sidecard/")) return;
      try {
        const r = await exec(`${home()}/.local/bin/sidecard`, ["asset", holder[key]]);
        if (r.code !== 0) throw new Error(r.stdout || r.stderr);
        holder[key] = r.stdout.trim();
      } catch (e) { err = `Cannot load image ${holder[key]}: ${String(e?.message ?? e).trim()}`; }
    };
    for (const f of allFields(s)) {
      if (f.kind === "map") {
        if (!this.mp[f.id]) try {
          const places = [f.center ?? f.markers[0], ...(f.markers ?? [])].map((m) => typeof m === "string" ? m : m.at);
          const r = await exec(`${home()}/.local/bin/sidecard`, ["geo", JSON.stringify(places)]);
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
  build() {
    const input = (f, area) => { const i = area ? TextareaState.new({ placeholder: f.placeholder ?? "" }) : InputState.new({ placeholder: f.placeholder ?? "" });
      if (area) i.set_auto_grow(2, 8); if (f.default != null) i.set_value(String(f.default)); if (!area) i.on("change", (_e, cx) => cx.notify()); return i; };
    for (const f of allFields(this.spec)) {
      const opts = (f.options ?? []).map((o) => (typeof o === "string" ? { label: o } : o)); f.options = opts;
      if (this.made.has(f.id)) continue;
      this.made.add(f.id);
      if (f.kind === "choice" || f.kind === "dropdown" || f.kind === "image_choice") this.pick[f.id] = new Set(f.default != null ? [f.default] : f.kind === "dropdown" ? [] : opts.filter((o) => o.recommended).slice(0, 1).map((o) => o.label));
      if (f.kind === "multi") this.pick[f.id] = new Set([].concat(f.default ?? []));
      if (["choice", "multi"].includes(f.kind) && f.other) { const i = InputState.new({ placeholder: "Other…" }); i.on("change", (_e, cx) => { if (f.kind === "choice" && i.value()) this.pick[f.id].clear(); cx.notify(); }); this.other[f.id] = i; }
      if (f.kind === "text" || f.kind === "number") this.text[f.id] = input(f, false);
      if (f.kind === "textarea") this.text[f.id] = input(f, true);
      if (["checkbox", "rating", "scale"].includes(f.kind)) this.val[f.id] = f.default ?? (f.kind === "checkbox" ? false : null);
      if (f.kind === "slider") { const s = SliderState.new({ min: f.min ?? 0, max: f.max ?? 100, step: f.step ?? 1, value: f.default ?? f.min ?? 0 }); s.on("change", (_v, cx) => cx.notify()); this.sl[f.id] = s; }
      if (f.kind === "date" || f.kind === "datetime") { const c = CalendarState.new(); if (f.default) c.set_value(String(f.default).slice(0, 10)); this.cal[f.id] = c; }
      if (f.kind === "time" || f.kind === "datetime") this.tm[f.id] = this.parseTime(f);
      if (f.kind === "ranking") this.val[f.id] = opts.map((o) => o.label);
      if (f.kind === "grid") this.val[f.id] = {};
    }
  }

  // Time model per field: fmt "12"|"24", hh as displayed (1-12 or 0-23), mm 0-59, ap "AM"|"PM". Answer is always 24-hour "HH:MM".
  parseTime(f) {
    const fmt = String(f.format ?? "12") === "24" ? "24" : "12";
    const m = /(\d{1,2}):(\d{2})\s*$/.exec(String(f.default ?? ""));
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
      case "dropdown": case "image_choice": return [...this.pick[f.id]][0] ?? null;
      case "multi": return [...this.pick[f.id], ...(o ? [o] : [])];
      case "text": case "textarea": return this.text[f.id].value();
      case "number": { const v = this.text[f.id].value().trim(); return v === "" || Number.isNaN(Number(v)) ? null : Number(v); }
      case "slider": return this.sl[f.id].value();
      case "date": return this.cal[f.id].value() ?? null;
      case "time": return this.timeStr(f.id);
      case "datetime": { const d = this.cal[f.id].value(), tt = this.timeStr(f.id); return d && tt ? `${d} ${tt}` : d ?? null; }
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

  problems(data) {
    const out = [];
    for (const f of allFields(this.spec)) {
      if (!(f.id in data)) continue;
      const v = data[f.id], name = f.label ?? f.id;
      if (f.required && isEmpty(f, v)) out.push({ f, msg: `Required: ${name}` });
      else if (f.kind === "number") { const raw = this.text[f.id].value().trim(); if (raw !== "" && v === null) out.push({ f, msg: `${name}: not a number` }); else if (v !== null && ((f.min != null && v < f.min) || (f.max != null && v > f.max))) out.push({ f, msg: `${name}: must be ${f.min ?? "…"} to ${f.max ?? "…"}` }); }
    }
    return out;
  }

  finish(action, cx) {
    const cancelled = action === "cancel";
    let data, bad;
    try { data = this.collect(); bad = cancelled ? [] : this.problems(data); } catch (e) { this.err = `Internal error: ${e?.message ?? e}`; cx.notify(); return; }
    if (bad.length) {
      this.err = bad.map((b) => b.msg).join(" · ");
      if (this.spec.pages) { const pi = this.spec.pages.findIndex((p) => leaves(p.fields, []).includes(bad[0].f)); if (pi >= 0) this.page = pi; }
      cx.notify(); return;
    }
    this.err = ""; this.done = "Sending…"; cx.notify();
    cx.spawn(async (cx) => {
      try { await writeTextFile(`${this.path}.result.json`, JSON.stringify({ action, cancelled, data }, null, 2) + "\n", null); this.done = "Sent"; }
      catch (e) { this.done = null; this.err = `Could not write the answer: ${e?.message ?? e}`; cx.notify(); return; }
      cx.notify();
      await cx.sleep(600);
      run("pane.close");
    });
  }

  render(cx) {
    if (this.comment) return renderComment(this.comment, cx);
    const t = theme();
    const s = this.spec;
    const vals = s ? Object.fromEntries(allFields(s).filter((f) => !DISPLAY.has(f.kind)).map((f) => [f.id, this.one(f)])) : {};
    const set = (id, v) => (_e, cx) => { this.val[id] = v; cx.notify(); };
    const btn = (id, label, on, primary) => div().id(id).px(12).py(5).rounded(6).border_1().border_color(primary ? t.accent : t.border).text_size(12)
      .when(primary, (x) => x.bg(t.accent).text_color(t.accent_foreground ?? t.background).font_semibold())
      .cursor_pointer().hover((x) => x.bg(primary ? tint(t.accent, "dd") : t.hover)).on_click(on).child(label);
    const chip = (id, label, on, click, w) => div().id(id).px(8).py(3).rounded(5).border_1().border_color(on ? t.accent : t.border).bg(on ? t.accent : t.background)
      .text_color(on ? t.background : t.foreground).text_size(11.5).cursor_pointer().when(Boolean(w), (x) => x.w(w).text_center()).on_click(click).child(label);
    const dot = (on, multi) => div().flex_none().w(14).h(14).rounded(multi ? R.sm : 7).border_2().border_color(on ? t.accent : t.dim).bg(on ? t.accent : t.background)
      .flex().items_center().justify_center().text_size(9).text_color(t.accent_foreground ?? t.background).when(on && multi, (x) => x.child("✓"));
    const box = (st, Cmp) => Cmp.new(st).px(8).py(5).rounded(6).border_1().border_color(t.border).text_size(12).text_color(t.foreground);
    // read-only text is a selectable TextView so it can be selected and copied; ids only need to be unique within a render, and html (t) and markdown (m) views use separate prefixes so a reused number never carries the other kind's state
    let tn = 0;
    const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>").replace(/ {2}/g, "&nbsp; ");
    const sel = (x) => TextView.html(`t${tn++}`, esc(x)).selectable(true);
    // rich text: markdown (# headers, **bold**, *italic*, ~~strike~~, `code`, links, lists, quotes) plus ++underline++
    const md = (x) => TextView.markdown(`m${tn++}`, safe(x)).selectable(true).scrollable(false).w_full();
    const sub = (txt) => div().text_size(11).text_color(t.dim).child(sel(txt));

    const calendar = (f) => {
      const c = this.cal[f.id], grid = c.month_days()[0], sel = c.value();
      const first = grid[0][0], start = new Date(`${first}T00:00:00Z`).getUTCDay();
      return v_flex().gap(4).p(8).rounded(8).border_1().border_color(t.border).w(266)
        .child(h_flex().items_center().child(chip(`${f.id}-pm`, "‹", false, (_e, cx) => { c.prev_month(); cx.notify(); }))
          .child(div().flex_1().text_center().text_size(12).font_semibold().child(`${MONTHS[c.month() - 1]} ${c.year()}`))
          .child(chip(`${f.id}-nm`, "›", false, (_e, cx) => { c.next_month(); cx.notify(); })))
        .child(h_flex().children([0, 1, 2, 3, 4, 5, 6].map((i) => div().w(34).text_center().text_size(10).text_color(t.dim).child(DAYS[(start + i) % 7]))))
        .children(grid.map((week) => h_flex().children(week.map((day) => {
          const inMonth = Number(day.slice(5, 7)) === c.month(), on = day === sel;
          return div().id(`${f.id}-${day}`).w(34).h(28).rounded(5).flex().items_center().justify_center().text_size(11.5).cursor_pointer()
            .bg(on ? t.accent : t.background).text_color(on ? t.background : inMonth ? t.foreground : t.dim).hover((x) => x.bg(on ? t.accent : t.hover))
            .border_1().border_color(day === c.today() && !on ? t.accent : on ? t.accent : t.background)
            .on_click((_e, cx) => { c.set_value(day); cx.notify(); }).child(String(Number(day.slice(8))));
        }))));
    };
    // A drop-down: a trigger showing `cur`, and a scrolling list under it while open. `items`: [{ value, label }].
    const menu = (key, cur, items, pick, w, cols) => { const open = this.dd === key;
      return v_flex().gap(3).w(w).flex_none()
        .child(div().id(key).px(10).py(6).rounded(6).border_1().border_color(open ? t.accent : t.border).cursor_pointer().text_size(12)
          .on_click((_e, cx) => { this.dd = open ? null : key; cx.notify(); }).child(`${cur}  ▾`))
        .when(open && Boolean(cols), (x) => x.child(h_flex().id(`${key}-g`).flex_wrap().w(cols * 34 + 8).p(3).gap(2).rounded(6).border_1().border_color(t.border).bg(t.background)
          .children(items.map((it, i) => { const on = it.label === cur; return div().id(`${key}-${i}`).w(32).h(26).rounded(4).flex().items_center().justify_center().text_size(12).cursor_pointer()
            .bg(on ? t.accent : t.background).text_color(on ? t.background : t.foreground).hover((y) => y.bg(on ? t.accent : t.hover))
            .on_click((_e, cx) => { pick(it.value); this.dd = null; cx.notify(); }).child(it.label); }))))
        .when(open && !cols, (x) => x.child(v_flex().id(`${key}-l`).max_h(190).overflow_y_scrollbar().rounded(6).border_1().border_color(t.border).bg(t.background)
          .children(items.map((it, i) => div().id(`${key}-${i}`).px(10).py(4).text_size(12).cursor_pointer().hover((y) => y.bg(t.hover))
            .on_click((_e, cx) => { pick(it.value); this.dd = null; cx.notify(); }).child(it.label)))));
    };
    const timePicker = (f) => { const tm = this.tm[f.id], k = (x) => `${f.id}-${x}`, step = f.minuteStep ?? 1;
      const hours = tm.fmt === "24" ? Array.from({ length: 24 }, (_, i) => i) : Array.from({ length: 12 }, (_, i) => i + 1);
      const mins = Array.from({ length: Math.ceil(60 / step) }, (_, i) => i * step);
      const str = this.timeStr(f.id);
      return v_flex().gap(4)
        .child(h_flex().gap(8).items_start()
          .child(menu(k("fmt"), tm.fmt === "12" ? "12-hour" : "24-hour", [{ value: "12", label: "12-hour" }, { value: "24", label: "24-hour" }], (v) => this.setFmt(tm, v), 104))
          .child(menu(k("hh"), tm.hh == null ? "Hour" : pad(tm.hh), hours.map((h) => ({ value: h, label: pad(h) })), (v) => { tm.hh = v; if (tm.mm == null) tm.mm = 0; }, 76, 6))
          .child(div().pt(6).text_size(13).child(":"))
          .child(menu(k("mm"), tm.mm == null ? "Min" : pad(tm.mm), mins.map((m) => ({ value: m, label: pad(m) })), (v) => { tm.mm = v; if (tm.hh == null) tm.hh = tm.fmt === "24" ? 0 : 12; }, 76, 10))
          .when(tm.fmt === "12", (x) => x.child(menu(k("ap"), tm.ap, [{ value: "AM", label: "AM" }, { value: "PM", label: "PM" }], (v) => { tm.ap = v; }, 72))))
        .child(sub(str ? `Answer: ${str} (24-hour)` : "No time chosen")); };

    const chart = (f) => {
      const data = f.data, max = Math.max(...data.map((d) => d.value), 1), total = data.reduce((a, d) => a + d.value, 0) || 1, col = (i, d) => d.color ?? PALETTE[i % PALETTE.length];
      if (f.type === "hbar") return v_flex().gap(5).children(data.map((d, i) => h_flex().gap(8).items_center().child(div().w(90).flex_none().truncate().text_size(11).child(d.label))
        .child(div().flex_1().min_w(0).h(14).rounded(3).bg(t.border).child(div().h(14).rounded(3).bg(col(i, d)).w(`${Math.round((d.value / max) * 100)}%`))).child(div().w(36).flex_none().text_size(11).text_color(t.dim).child(String(d.value)))));
      const legend = (sum) => h_flex().gap(10).flex_wrap().children(data.map((d, i) => h_flex().gap(4).items_center().child(div().w(10).h(10).rounded(2).bg(col(i, d))).child(div().text_size(11).child(`${d.label} ${Math.round((Math.max(0, d.value) / sum) * 100)}%`))));
      if (f.type === "stack") return v_flex().gap(6).child(h_flex().h(16).rounded(4).overflow_hidden().children(data.map((d, i) => div().h(16).bg(col(i, d)).w(`${(d.value / total) * 100}%`))))
        .child(legend(total));
      // Path coordinates are percentages of the painted box, so both charts follow the pane's width and zoom.
      const layer = (path, color) => window.paint_path(path, color).absolute().top(0).left(0).size_full();
      if (f.type === "pie") {
        const sum = data.reduce((a, d) => a + Math.max(0, d.value), 0) || 1;
        const at = (t) => [`${50 + 50 * Math.sin(2 * Math.PI * t)}%`, `${50 - 50 * Math.cos(2 * Math.PI * t)}%`]; // t: turns clockwise from 12 o'clock
        let from = 0;
        const slices = data.flatMap((d, i) => { const share = Math.max(0, d.value) / sum, a = from; from += share;
          if (!share) return [];
          // two arcs, so a 100% slice (same start and end point) still draws
          return [layer(PathBuilder.fill().move_to("50%", "50%").line_to(...at(a)).arc_to("50%", "50%", 0, false, true, ...at(a + share / 2)).arc_to("50%", "50%", 0, false, true, ...at(a + share)).close().build(), col(i, d))]; });
        return v_flex().gap(8).child(div().relative().w(140).h(140).flex_none().children(slices)).child(legend(sum));
      }
      if (f.type === "line") {
        const lo = Math.min(0, ...data.map((d) => d.value)), span = max - lo, color = f.color ?? PALETTE[0];
        const x = (i) => ((i + 0.5) / data.length) * 100, y = (v) => 95 - ((v - lo) / span) * 90;
        const line = data.length > 1 && data.reduce((p, d, i) => p[i ? "line_to" : "move_to"](`${x(i)}%`, `${y(d.value)}%`), PathBuilder.stroke(2)).build();
        const row = (text, dim) => h_flex().children(data.map((d) => div().flex_1().min_w(0).truncate().text_center().text_size(10.5).when(dim, (e) => e.text_color(t.dim)).child(String(text(d)))));
        return v_flex().gap(3).child(row((d) => d.value, true))
          .child(div().relative().w_full().h(110).border_b(1).border_color(t.border)
            .when(Boolean(line), (e) => e.child(layer(line, color)))
            .children(data.map((d, i) => div().absolute().left(`${x(i)}%`).top(`${y(d.value)}%`).ml(-3).mt(-3).w(6).h(6).rounded(3).bg(d.color ?? color))))
          .child(row((d) => d.label, false));
      }
      return h_flex().gap(8).items_end().h(150).children(data.map((d, i) => v_flex().flex_1().min_w(0).gap(3).items_center().justify_end()
        .child(div().text_size(10.5).text_color(t.dim).child(String(d.value))).child(div().w_full().max_w(64).rounded(3).bg(col(i, d)).h(Math.max(2, Math.round((d.value / max) * 100))))
        .child(div().w_full().truncate().text_center().text_size(10.5).child(d.label))));
    };

    const table = (f) => {
      const numeric = f.columns.map((_, i) => f.rows.length > 0 && f.rows.every((r) => typeof r[i] === "number"));
      // column width follows content: longest cell (header counted), clamped, as a share of the row
      const w1 = (x) => { const v = String(x ?? ""); return v.replace(/[*_~`+]/g, "").length * (v.includes("`") ? 1.9 : 1); }; // markdown marks take no room; code is wider
      const wt = f.columns.map((c, i) => Math.min(44, Math.max(numeric[i] ? 4 : 8, w1(c), ...f.rows.map((r) => w1(r[i]))))), tot = wt.reduce((a, b) => a + b, 0);
      const cell = (v, head) => { const k = !head && STATUS[String(v).trim().toLowerCase()];
        return k ? h_flex().child(div().px(SP.sm).py(1).rounded(R.full).bg(tint(TONES[k][0], "26")).text_color(TONES[k][0]).text_size(11).font_semibold().child(String(v)))
          : head ? sel(v ?? "") : md(v ?? ""); };
      const line = (cells, head, ri) => h_flex().items_start().when(head, (x) => x.bg(tint(t.accent, "26"))).when(!head, (x) => x.border_t(1).border_color(t.border).when(ri % 2 === 1, (y) => y.bg(tint(t.accent, "0d"))))
        .children(f.columns.map((_, i) => div().w(`${(wt[i] / tot) * 100}%`).flex_none().min_w(0).px(8).py(4).text_size(12.5).whitespace_normal().when(head, (x) => x.font_semibold()).when(numeric[i], (x) => x.text_right()).child(cell(cells[i], head))));
      return v_flex().rounded(6).border_1().border_color(t.border).overflow_hidden().child(line(f.columns, true)).children(f.rows.map((r, ri) => line(r, false, ri)));
    };

    // Draggable, zoomable OpenStreetMap: tiles are fetched by `sidecard tiles` and laid out as absolutely placed images.
    const map = (f) => {
      const m = this.mp[f.id]; if (!m) return [sub("Loading map…")];
      const w = f.width ?? 360, h = f.height ?? 240, x0 = m.x - w / 512, y0 = m.y - h / 512, n = 2 ** m.z;
      const [tx0, tx1, ty0, ty1] = [Math.floor(x0), Math.floor(x0 + w / 256), Math.max(0, Math.floor(y0)), Math.min(n - 1, Math.floor(y0 + h / 256))];
      const need = [];
      for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) if (!m.tiles[`${m.z}/${x}/${y}`] && !m.wait.has(`${m.z}/${x}/${y}`)) need.push(`${m.z}/${x}/${y}`);
      if (need.length) { need.forEach((k) => m.wait.add(k)); const z = m.z;
        cx.spawn(async (cx) => {
          const r = await exec(`${home()}/.local/bin/sidecard`, ["tiles", String(z), String(tx0), String(tx1), String(ty0), String(ty1)]).catch(() => null);
          try { Object.assign(m.tiles, JSON.parse(r?.stdout || "{}")); } catch {}
          cx.notify();
        }); }
      const tiles = [];
      for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) { const p = m.tiles[`${m.z}/${x}/${y}`];
        tiles.push(div().absolute().left((x - x0) * 256).top((y - y0) * 256).w(256).h(256).when(Boolean(p), (d) => d.child(image(p).w(256).h(256)))); }
      const zoom = (d, at) => { const z = Math.max(2, Math.min(18, m.z + d)); if (z === m.z) return; const k = 2 ** (z - m.z); m.x *= k; m.y *= k; m.z = z; };
      const where = () => { const [lat, lng] = unproj(m.x, m.y, m.z); return [lat, lng]; };
      const surface = div().id(`map-${f.id}`).relative().w(w).h(h).overflow_hidden().rounded(6).bg("#ddd").cursor_pointer()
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
      return [surface, h_flex().gap(6).items_center()
        .child(chip(`${f.id}-in`, "+", false, (_e, cx) => { zoom(1); cx.notify(); })).child(chip(`${f.id}-out`, "−", false, (_e, cx) => { zoom(-1); cx.notify(); }))
        .child(chip(`${f.id}-clear`, "Clear pins", false, (_e, cx) => { m.pins = []; cx.notify(); }))
        .child(chip(`${f.id}-open`, "Open in OpenStreetMap", false, (_e, cx) => { cx.open_url(link()); }))
        .child(sub(`${m.pins.length} pin${m.pins.length === 1 ? "" : "s"}`)),
        sub("Drag to pan · scroll or +/− to zoom · click to drop a pin")];
    };

    // A section that folds, on the headless Accordion: `collapsible: true` on any field with a label (`collapsed: true` starts it shut).
    const fold = (key, title, body, open) => Accordion.new(`acc-${key}`).w_full().rounded(R.lg).border_1().border_color(t.border).overflow_hidden().child(AccordionItem.new().open(open)
      .header(AccordionHeader.new(AccordionTrigger.new(`acc-t-${key}`).on_change((o, cx) => { this.acc[key] = o; cx.notify(); }).cursor_pointer().w_full()
        .child(h_flex().px(SP.md).py(SP.sm).gap(SP.sm).items_center().hover((x) => x.bg(t.hover))
          .child(div().w(12).flex_none().text_size(10).text_color(t.dim).child(open ? "▾" : "▸")).child(div().flex_1().min_w(0).text_size(12.5).font_semibold().child(sel(title))))).aria_level(3))
      .panel(AccordionPanel.new().child(div().p(SP.md).border_t(1).border_color(t.border).child(body))));
    const field = (f) => {
      if (f.collapsible && f.label) { const key = f.id ?? f.label; return fold(key, f.label, field({ ...f, collapsible: false, label: undefined, required: false }), this.acc[key] ?? !f.collapsed); }
      const inside = () => f.fields.filter((c) => this.shown(c, vals));
      if (f.kind === "row") return h_flex().gap(12).items_start().children(inside().map((c) => div().flex_1().min_w(0).child(field(c))));
      if (f.kind === "card") return v_flex().gap(12).p(12).rounded(8).border_1().border_color(t.border)
        .when(Boolean(f.label), (x) => x.child(div().text_size(13).font_semibold().child(f.label))).children(inside().map(field));
      const label = div().text_size(12).font_semibold().child(sel(`${f.label ?? ""}${f.required ? " *" : ""}`));
      // `align`: left | center | right for the title, hint and body; media (image, video, chart, map) default to center
      const al = f.align ?? (["image", "video", "chart", "map"].includes(f.kind) ? "center" : "left");
      const head = [...(f.label || f.required ? [label] : []), ...(f.hint ? [div().text_size(11).text_color(t.dim).child(al === "left" ? md(f.hint) : sel(f.hint))] : [])];
      const wrap = (...kids) => v_flex().gap(5).when(al === "center", (x) => x.items_center()).when(al === "right", (x) => x.items_end()).children(head).children(kids);
      switch (f.kind) {
        case "table": return wrap(table(f));
        case "metric": return v_flex().gap(2).when(Boolean(f.label), (x) => x.child(sub(f.label)))
          .child(h_flex().gap(4).items_end().child(div().text_size(24).font_semibold().text_color(t.accent).child(String(f.value))).child(sub(f.unit ?? "")))
          .when(f.delta != null, (x) => x.child(sub(String(f.delta))));
        case "steps": return wrap(...f.steps.map((s) => { const [mark, color] = STEP[s.status] ?? STEP.pending;
          return h_flex().gap(8).items_start().child(div().w(14).flex_none().text_size(12).text_color(color ?? t.dim).child(mark))
            .child(v_flex().flex_1().min_w(0).child(div().text_size(12).whitespace_normal().child(md(s.label))).when(Boolean(s.detail), (x) => x.child(div().text_size(11).text_color(t.dim).child(md(s.detail))))); }));
        case "code": return wrap(v_flex().p(8).gap(2).rounded(6).border_1().border_color(t.border).bg(t.hover).font_family(settings().font_family).text_size(11.5)
          .child(sel(f.value)),
          h_flex().child(chip(`${f.id}-copy`, "Copy", false, (_e, cx) => { cx.write_to_clipboard(String(f.value)); })));
        case "section": return h_flex().pt(SP.sm).gap(SP.sm).items_center().child(div().w(3).h(16).flex_none().rounded(R.full).bg(TONES[f.tone]?.[0] ?? TONES.info[0])).child(div().text_size(15).font_semibold().child(f.label ?? ""));
        case "info": { const tn = TONES[f.tone], body = div().text_size(13).whitespace_normal().text_color(tn ? t.foreground : t.muted).child(md(f.value ?? ""));
          return tn ? h_flex().gap(SP.sm).items_start().p(SP.md).rounded(R.lg).border_1().border_color(tint(tn[0], "55")).bg(tint(tn[0], "1a"))
            .child(div().w(16).flex_none().text_size(14).font_semibold().text_color(tn[0]).child(tn[1])).child(v_flex().flex_1().min_w(0).gap(2).children(head).child(body))
            : v_flex().gap(2).children(head).child(body); }
        case "image": return wrap(image(f.src).w(f.width ?? 360).h(f.height ?? 200).rounded(6)).when(Boolean(f.caption), (x) => x.child(sub(f.caption)));
        case "video": { const w = f.width ?? 400, go = (_e, cx) => { cx.open_url(`https://www.youtube.com/watch?v=${ytId(f.url)}`); };
          return wrap(div().id(`${f.id}-play`).relative().w(w).h(Math.round(w * 9 / 16)).rounded(6).overflow_hidden().cursor_pointer().on_click(go)
            .child(image(f.src).w(w).h(Math.round(w * 9 / 16)))
            .child(div().absolute().left(w / 2 - 22).top(Math.round(w * 9 / 32) - 16).w(44).h(32).rounded(8).bg("#e03131").flex().items_center().justify_center().text_color("#ffffff").text_size(14).child("▶")),
            h_flex().gap(6).items_center().child(chip(`${f.id}-open`, "Play in browser", false, go)).when(Boolean(f.title), (x) => x.child(sub(f.title)))); }
        case "map": return wrap(...map(f));
        case "chart": return wrap(f.type === "pie" ? chart(f) : div().w_full().child(chart(f))); // aligned parents shrink to content; bars need the full width
        case "progress": { const pct = Math.max(0, Math.min(1, Number(f.value) || 0)); return wrap(Progress.new(`p-${f.id}`).value(Math.round(pct * 100)).w_full().child(ProgressTrack.new().h(6).rounded(R.full).bg(t.border).overflow_hidden()
            .child(ProgressIndicator.new().h(6).rounded(R.full).bg(TONES[f.tone]?.[0] ?? (pct >= 1 ? TONES.success[0] : t.accent)).w(`${Math.round(pct * 100)}%`).transition("width", { duration: 300, easing: "ease-out" }))))
          .when(Boolean(f.text), (x) => x.child(sub(f.text))); }
        case "checkbox": if (f.style === "switch") { const on = Boolean(this.val[f.id]); // Switch is headless: the pill and the sliding thumb are drawn here
          return h_flex().gap(10).items_center().child(Switch.new(`f-${f.id}`).checked(on).on_change((v, cx) => { this.val[f.id] = v; cx.notify(); })
            .relative().flex_none().w(36).h(20).rounded(R.full).bg(on ? t.accent : t.border).cursor_pointer()
            .child(div().absolute().top(2).left(on ? 18 : 2).w(16).h(16).rounded(R.full).bg("#ffffff").transition("left", FADE))).child(label); }
          return h_flex().id(`f-${f.id}`).gap(8).items_center().cursor_pointer().on_click(set(f.id, !this.val[f.id])).child(dot(this.val[f.id], true)).child(label);
        case "text": return wrap(box(this.text[f.id], Input));
        case "number": return wrap(box(this.text[f.id], Input), ...(f.min != null || f.max != null ? [sub(`${f.min ?? "…"} to ${f.max ?? "…"}`)] : []));
        case "textarea": return wrap(box(this.text[f.id], Textarea));
        case "rating": { const max = f.max ?? 5, v = this.val[f.id] ?? 0;
          return wrap(h_flex().gap(2).children(Array.from({ length: max }, (_, i) => div().id(`${f.id}-s${i}`).text_size(26).cursor_pointer().text_color(i < v ? "#e5c07b" : t.dim)
            .on_click(set(f.id, v === i + 1 ? null : i + 1)).child(i < v ? "★" : "☆"))), ...(v ? [sub(`${v} / ${max}`)] : [])); }
        case "scale": { const lo = f.min ?? 1, hi = f.max ?? 5, v = this.val[f.id];
          return wrap(h_flex().gap(8).items_end().child(div().text_size(11).text_color(t.dim).max_w(90).child(f.minLabel ?? ""))
            .children(Array.from({ length: hi - lo + 1 }, (_, i) => v_flex().id(`${f.id}-c${i}`).gap(3).items_center().cursor_pointer().on_click(set(f.id, v === lo + i ? null : lo + i))
              .child(div().text_size(11).child(String(lo + i))).child(dot(v === lo + i, false))))
            .child(div().text_size(11).text_color(t.dim).max_w(90).child(f.maxLabel ?? ""))); }
        case "slider": { const st = this.sl[f.id];
          return wrap(h_flex().gap(10).items_center().child(div().flex_1().min_w(0).child(Slider.new(st).child(SliderTrack.new(st).flex().items_center().h(24).w_full()
            .child(SliderIndicator.new(st).relative().w_full().h(6).rounded(3).bg(t.border).range_style((fill) => fill.rounded(3).bg(t.accent)).child(SliderThumb.new(st).size(16).rounded(8).bg(t.accent).ml(-8))))))
            .child(div().w(44).flex_none().text_right().text_size(12).child(String(st.value())))); }
        case "date": return wrap(calendar(f), sub(this.cal[f.id].value() ? `Selected ${this.cal[f.id].value()}` : "No date chosen"));
        case "time": return wrap(timePicker(f));
        case "datetime": return wrap(calendar(f), timePicker(f));
        case "ranking": { const order = this.val[f.id]; const mv = (i, d) => (_e, cx) => { const j = i + d; if (j < 0 || j >= order.length) return; [order[i], order[j]] = [order[j], order[i]]; cx.notify(); };
          return wrap(...order.map((o, i) => h_flex().gap(8).items_center().px(10).py(5).rounded(7).border_1().border_color(t.border)
            .child(div().w(18).text_size(11).text_color(t.dim).child(String(i + 1))).child(div().flex_1().min_w(0).text_size(12).child(o))
            .child(chip(`${f.id}-u${i}`, "▲", false, mv(i, -1))).child(chip(`${f.id}-d${i}`, "▼", false, mv(i, 1))))); }
        case "grid": { const g = this.val[f.id];
          return wrap(h_flex().gap(0).child(div().flex_1().min_w(0)).children(f.cols.map((c) => div().w(70).flex_none().text_center().text_size(10.5).text_color(t.dim).child(c))),
            ...f.rows.map((r, ri) => h_flex().items_center().py(3).child(div().flex_1().min_w(0).truncate().text_size(12).child(r))
              .children(f.cols.map((c, ci) => div().id(`${f.id}-${ri}-${ci}`).w(70).flex_none().flex().justify_center().cursor_pointer().on_click((_e, cx) => { g[r] = c; cx.notify(); }).child(dot(g[r] === c, false)))))); }
        case "image_choice": { const sel = this.pick[f.id];
          return wrap(h_flex().gap(8).flex_wrap().children(f.options.map((o, i) => v_flex().id(`${f.id}-i${i}`).gap(4).p(6).rounded(8).border_2().border_color(sel.has(o.label) ? t.accent : t.border).cursor_pointer()
            .on_click((_e, cx) => { sel.clear(); sel.add(o.label); cx.notify(); }).child(image(o.image).w(f.width ?? 150).h(f.height ?? 100).rounded(5)).child(div().text_size(12).text_center().child(o.label))))); }
        case "dropdown": { const sel = this.pick[f.id], cur = [...sel][0], open = this.dd === f.id;
          return wrap(div().id(`${f.id}-dd`).px(10).py(6).rounded(6).border_1().border_color(open ? t.accent : t.border).cursor_pointer().text_size(12)
            .on_click((_e, cx) => { this.dd = open ? null : f.id; cx.notify(); }).child(`${cur ?? f.placeholder ?? "Select…"}   ▾`),
            ...(open ? f.options.map((o, i) => div().id(`${f.id}-dd${i}`).px(10).py(5).rounded(5).text_size(12).cursor_pointer().hover((x) => x.bg(t.hover))
              .on_click((_e, cx) => { sel.clear(); sel.add(o.label); this.dd = null; cx.notify(); }).child(o.label)) : [])); }
        default: { const multi = f.kind === "multi", sel = this.pick[f.id];
          return wrap(...f.options.map((o, i) => h_flex().id(`o-${f.id}-${i}`).gap(10).items_center().px(10).py(7).rounded(7).border_1()
            .border_color(sel.has(o.label) ? t.accent : t.border).when(sel.has(o.label), (x) => x.bg(tint(t.accent, "1a"))).cursor_pointer().hover((x) => x.bg(t.hover))
            .on_click((_e, cx) => { if (multi) { sel.has(o.label) ? sel.delete(o.label) : sel.add(o.label); } else { sel.clear(); sel.add(o.label); this.other[f.id]?.set_value(""); } cx.notify(); })
            .child(dot(sel.has(o.label), multi))
            .child(v_flex().flex_1().min_w(0).child(div().text_size(12).child(o.label)).when(Boolean(o.description), (x) => x.child(div().text_size(10.5).text_color(t.dim).child(o.description))))
            .when(Boolean(o.recommended), (x) => x.child(div().flex_none().text_size(10.5).text_color(TONES.success[0]).child("★ recommended")))),
            ...(this.other[f.id] ? [box(this.other[f.id], Input)] : [])); }
      }
    };

    const pages = s?.pages, pg = pages ? pages[Math.min(this.page, pages.length - 1)] : null;
    const fields = s ? (pg ? pg.fields : s.fields).filter((f) => this.shown(f, vals)) : []; // top level; containers filter their own
    const last = !pages || this.page >= pages.length - 1;
    const acts = s ? (s.actions ?? (this.show || (s.live && !allFields(s).some((f) => !DISPLAY.has(f.kind))) ? [] : ACTIONS)) : [];
    return v_flex().id("sidecard").font_family("Noto Sans").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).items_center().border_b(1).border_color(t.border)
        .gap(SP.sm).child(div().w(8).h(8).flex_none().rounded(R.full).bg(TONES.info[0]))
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(s?.title ?? "Sidecard"))
        .child(h_flex().flex_none().gap(5).items_center().text_size(11).text_color(t.dim)
          .when(!this.done && (this.show || s?.live), (x) => x.child(div().w(6).h(6).rounded(R.full).bg(TONES.success[0])))
          .child(this.done ?? (this.show || s?.live ? "live" : pages ? `${this.page + 1} / ${pages.length}` : ""))))
      .when(Boolean(pages), (x) => x.child(Tabs.new("pages").flex_none().px(SP.md).border_b(1).border_color(t.border).child(h_flex().gap(SP.xs).flex_wrap().children(pages.map((p, i) => { const on = i === this.page;
        return Tab.new(`tab-${i}`).selected(on).px(SP.md).py(SP.sm).text_size(12).cursor_pointer().border_b(2).border_color(on ? t.accent : t.background).text_color(on ? t.foreground : t.dim)
          .when(on, (y) => y.font_semibold()).hover((y) => y.text_color(t.foreground)).on_click((_e, cx) => { this.page = i; this.dd = null; cx.notify(); }).child(p.title ?? `Page ${i + 1}`); })))))
      .child(v_flex().id("sv-scroll").flex_1().min_h(0).overflow_y_scrollbar().p(14).child(v_flex().w_full().max_w(820).gap(16)
        .when(Boolean(s?.description) && (!pages || this.page === 0), (x) => x.child(div().text_size(13).whitespace_normal().text_color(t.muted).child(md(s.description))))
        .when(!s && !this.err, (x) => x.child(div().text_color(t.dim).child("Loading…")))
        .children(fields.map(field))))
      .when(Boolean(this.err), (x) => x.child(div().flex_none().px(14).py(8).bg("#4a1f26").border_t(1).border_color("#e06c75").text_size(12).text_color("#ffb3bb").whitespace_normal().child(`⚠ ${this.err}`)))
      .when((acts.length > 0 || !last) && !this.done, (x) => x.child(h_flex().flex_none().gap(8).p(12).border_t(1).border_color(t.border)
        .when(this.page > 0, (y) => y.child(btn("back", "‹ Back", (_e, cx) => { this.page--; this.dd = null; cx.notify(); })))
        .when(!last, (y) => y.child(btn("next", "Next ›", (_e, cx) => { this.page++; this.dd = null; cx.notify(); }, true)))
        .children(acts.filter((a) => last || !a.primary).map((a) => btn(`act-${a.id}`, a.label, (_e, cx) => this.finish(a.id, cx), a.primary)))));
  }
}
