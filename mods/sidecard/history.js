// The History panel: every card kept by the CLI, newest first. A click opens one beside the focused agent. All reading and opening is done by `sidecard history | open | forget`.
import { div } from "gpui-kit";
import { v_flex, h_flex, Button, InputState, Input } from "gpui-base";
import { exec, home, agents, focused, watchFolder, window } from "herdr";
import { dayLabel } from "./logic.js";

const CLI = () => `${home()}/.local/bin/sidecard`;
const STATE = { waiting: ["waiting for you", "warning"], unanswered: ["never answered", "note"], answered: ["answered", "success"], cancelled: ["cancelled", "danger"], shown: ["shown", "info"] };
const PAGE = 30; // rows drawn at first, and added by Show more: every row costs time on each redraw
const OPEN = new Set(["waiting", "unanswered"]);
export const SAMPLE = { total: 2, entries: [{ id: "a", state: "waiting", title: "T", project: "p", agent: "claude-code", when: "2026-01-02 10:00", answers: "" }, { id: "b", state: "answered", title: "U", project: "p", agent: "", when: "2026-01-02 10:00", answers: "x: y" }] };

// The agent a reopened card talks to: the one in the focused pane, else one in the same tab.
const target = () => { const f = focused(), list = agents(); return (list.find((a) => a.address === (f?.terminal ?? f?.agent)) ?? list.find((a) => a.tab === f?.tab))?.address ?? ""; };

async function cli(h, args) {
  try {
    const r = await exec(CLI(), args), out = JSON.parse(r.stdout || "{}");
    if (r.code === 0) { h.err = ""; return out; }
    h.err = out.error ?? (r.stderr || "sidecard failed").trim();
  } catch (e) { h.err = `Could not run sidecard: ${e?.message ?? e}`; }
  return null;
}
async function reload(h, cx) {
  const n = ++h.asked, words = h.q.value().trim(), err = h.err, got = await cli(h, ["history", ...(words ? [words] : [])]);
  if (n !== h.asked) return; // a newer search is on its way
  const text = JSON.stringify(got);
  if (got && text !== h.text) { h.data = got; h.text = text; } else if (h.err === err) return; // nothing new: a redraw would redraw the whole window
  cx.notify();
}

export function startHistory(cx, sample) {
  const h = { q: InputState.new({ placeholder: "Search questions and answers" }), data: sample ?? null, only: false, err: "", sure: null, asked: 0, typed: 0, max: PAGE, opening: null };
  if (sample) return h;
  h.q.on("change", (_e, cx) => { const n = ++h.typed; h.max = PAGE; cx.notify(); cx.spawn(async (cx) => { await cx.sleep(200); if (n === h.typed) await reload(h, cx); }); }); // once typing pauses
  cx.spawn(async (cx) => {
    await reload(h, cx);
    // Changes show at once while the folder can be watched; the timer covers the rest, such as an agent that stopped waiting.
    try { while (h.data) { await watchFolder(h.data.dir); await cx.sleep(300); await reload(h, cx); } } catch { /* the timer goes on */ }
  });
  cx.timer.every(20000, (cx) => { if (window()?.visible !== false) cx.spawn((cx) => reload(h, cx)); });
  return h;
}

export function renderHistory(h, t) {
  const tone = (k) => t.tones[k] ?? t.dim, all = h.data?.entries ?? [], list = h.only ? all.filter((e) => OPEN.has(e.state)) : all, open = all.filter((e) => OPEN.has(e.state)).length;
  const press = (id, name, on) => Button.new(id).accessibility_label(name).cursor_pointer().focus((x) => x.border_color(t.ring)).border_1().on_click(on);
  const chip = (id, label, on, click) => press(id, label, click).selected(on).px(9).py(3).rounded(999).border_color(on ? t.accent : t.border).bg(on ? t.accent : t.background).text_color(on ? t.accent_foreground : t.foreground).text_size(11.5).child(label);
  // One at a time: a second click while a card is opening does nothing.
  const act = (id, args) => (_e, cx) => { if (h.opening) return; h.sure = null; h.opening = id; cx.notify(); cx.spawn(async (cx) => { await cli(h, args()); const err = h.err; await reload(h, cx); h.opening = null; h.err = err; cx.notify(); }); };
  const badge = (word, k) => { const c = tone(k); return div().flex_none().px(8).py(1).rounded(999).bg(/^#[0-9a-f]{6}$/i.test(c) ? `${c}26` : t.hover).text_color(c).text_size(11).font_semibold().child(word); };
  const row = (e) => { const [word, k] = h.opening === e.id ? ["working…", "info"] : STATE[e.state] ?? [e.state, "info"], sure = h.sure === e.id;
    return h_flex().items_start().gap(4).border_b(1).border_color(t.border).py(4)
      .child(press(`h-${e.id}`, `Open ${e.title}, ${word}`, act(e.id, () => ["open", e.id, "--terminal", target()])).flex_1().min_w(0).justify_start().px(8).py(6).rounded(6).border_color(t.background).hover((x) => x.bg(t.hover))
        .child(v_flex().w_full().min_w(0).gap(4).line_height("18px") // a Button sets a tight line height, which clips letters like g
          .child(div().w_full().whitespace_normal().text_size(12.5).font_semibold().child(e.title))
          .child(h_flex().w_full().gap(8).items_center().text_size(11).text_color(t.dim).child(badge(word, k)).child(div().flex_1().min_w(0).truncate().child([e.when.slice(11), e.project, e.agent].filter(Boolean).join(" · "))))
          .when(Boolean(e.answers), (x) => x.child(div().w_full().truncate().text_size(11.5).text_color(t.foreground).child(e.answers)))))
      .when(e.state !== "waiting", (x) => x.child(press(`x-${e.id}`, sure ? `Delete ${e.title} for good` : `Delete ${e.title}`, sure ? act(e.id, () => ["forget", e.id]) : (_e, cx) => { h.sure = e.id; cx.notify(); })
        .flex_none().mt(6).px(6).py(2).rounded(5).text_size(11).border_color(sure ? tone("danger") : t.background).text_color(sure ? tone("danger") : t.dim).hover((y) => y.bg(t.hover)).child(sure ? "Delete?" : "✕"))); };
  // Rows under a heading per day; the list is already newest first.
  const drawn = list.slice(0, h.max), rows = drawn.flatMap((e, i) => { const day = dayLabel(e.when); return [...(i && dayLabel(drawn[i - 1].when) === day ? [] : [div().px(9).pt(12).pb(2).text_size(11).font_semibold().text_color(t.dim).child(day)]), row(e)]; });
  const none = !h.data ? "Loading…" : h.q.value().trim() ? "Nothing matches." : h.only ? "No open questions." : "Cards that agents show you will be kept here.";
  return v_flex().id("sidecard-history").font_family("Noto Sans").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
    .child(v_flex().flex_none().p(12).gap(8).border_b(1).border_color(t.border)
      .child(Input.new(h.q).px(8).py(5).rounded(6).border_1().border_color(t.border).text_size(12).text_color(t.foreground))
      .child(h_flex().gap(6).child(chip("h-all", "All", !h.only, (_e, cx) => { h.only = false; cx.notify(); })).child(chip("h-open", `Not answered (${open})`, h.only, (_e, cx) => { h.only = true; cx.notify(); }))))
    .when(Boolean(h.err), (x) => x.child(div().flex_none().px(12).py(8).text_size(12).text_color(tone("danger")).whitespace_normal().child(`⚠ ${h.err}`)))
    .child(v_flex().id("sidecard-history-list").flex_1().min_h(0).overflow_y_scrollbar().px(6)
      .when(!list.length, (x) => x.child(div().p(12).text_size(12).text_color(t.dim).whitespace_normal().child(none)))
      .children(rows)
      .when(list.length > drawn.length, (x) => x.child(h_flex().justify_center().py(10).child(chip("h-more", `Show more (${list.length - drawn.length})`, false, (_e, cx) => { h.max += PAGE; cx.notify(); }))))
      .when(list.length <= drawn.length && (h.data?.total ?? 0) > all.length, (x) => x.child(div().p(12).text_size(11).text_color(t.dim).child(`These are the newest ${all.length} of ${h.data.total}. Search to find older ones.`))));
}
