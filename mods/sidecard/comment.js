// Comment on selection: quote what is selected in an agent terminal, add a note, send both to that agent.
import { div } from "gpui-kit";
import { v_flex, h_flex, Button, TextareaState, Textarea } from "gpui-base";
import { theme, props, agents, terminals, focused, terminalRows, hc, closeOverlay } from "herdr";

const LIMIT = 4000;

// Selection endpoints are inclusive and may be reversed (dragging upward).
function selectedText(terminal, { start, end }) {
  const [a, b] = start.row < end.row || (start.row === end.row && start.col <= end.col) ? [start, end] : [end, start];
  let text = "";
  for (let row = a.row; row <= b.row && text.length <= LIMIT; row += 128) {
    const got = terminalRows(terminal, row, Math.min(128, b.row - row + 1));
    if (!got) break;
    got.rows.forEach((r, i) => {
      const n = row + i;
      let col = 0, line = "";
      for (const c of r.cells) {
        if ((n > a.row || col >= a.col) && (n < b.row || col <= b.col)) line += c.text || " ";
        col += c.wide ? 2 : 1;
      }
      text += r.wrapped || n === b.row ? line : line.trimEnd() + "\n";
    });
  }
  text = text.trim();
  return text.length > LIMIT ? text.slice(0, LIMIT) + "\n…" : text;
}

export function startComment() {
  const live = new Set(agents().map((a) => a.address));
  const selected = terminals().filter((t) => t.selection && live.has(t.address));
  const at = selected.find((t) => t.address === focused()?.terminal) ?? selected[0];
  const input = TextareaState.new({ placeholder: "Your comment" });
  input.set_auto_grow(3, 10);
  input.focus();
  return { terminal: at?.address ?? null, quote: at ? selectedText(at.address, at.selection) : "", input, err: "", sending: false };
}

// Types `text` into an agent's terminal and presses Enter. Returns null, or what went wrong.
// Only ever into a running agent: in a plain shell the text would run as a command.
export async function tellAgent(terminal, text) {
  if (!terminal || !agents().some((a) => a.address === terminal)) return "The agent is no longer running in that terminal.";
  // Control characters could end the paste early and press keys in the terminal: only newlines and tabs may pass.
  const plain = text.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
  try { const sent = await hc(["send", terminal, plain]); return sent.code === 0 ? null : `Could not send: ${(sent.stderr || "hc send failed").trim()}`; }
  catch (e) { return `Could not send: ${e?.message ?? e}`; }
}

function send(c, cx) {
  const note = c.input.value().trim();
  if (c.sending) return;
  if (!note) c.err = "Write a comment first.";
  else {
    c.sending = true; c.err = "";
    const quoted = c.quote.split("\n").map((l) => `> ${l}`).join("\n");
    cx.spawn(async (cx) => {
      c.err = await tellAgent(c.terminal, `Comment on this selection:\n${quoted}\n\n${note}`) ?? "";
      if (!c.err) return closeOverlay(props().overlay);
      c.sending = false; cx.notify();
    });
  }
  cx.notify();
}

export function renderComment(c, cx) {
  const t = theme();
  const btn = (id, label, on, primary) => Button.new(id).accessibility_label(label).focus((x) => x.border_color(t.ring)).px(12).py(5).rounded(6).border_1().border_color(primary ? t.accent : t.border).text_size(12)
    .cursor_pointer().hover((x) => x.bg(t.hover)).on_click(on).child(label);
  const root = v_flex().id("sidecard-comment").size_full().p(14).gap(10).bg(t.background).text_color(t.foreground)
    .child(div().font_semibold().text_size(13).child("Comment on selection"));
  if (!c.quote) return root.child(div().text_size(12).whitespace_normal().child("Select text in an agent's terminal, then open this again."))
    .child(h_flex().child(btn("close", "Close", () => closeOverlay(props().overlay))));
  return root
    .child(v_flex().id("sc-quote").flex_1().min_h(0).overflow_y_scrollbar().pl(8).border_l(2).border_color(t.border).text_size(11).text_color(t.dim)
      .children(c.quote.split("\n").map((l) => div().whitespace_normal().child(l || " "))))
    .child(Textarea.new(c.input).px(8).py(5).rounded(6).border_1().border_color(t.border).text_size(12).text_color(t.foreground))
    .when(Boolean(c.err), (x) => x.child(div().text_size(11.5).text_color(t.blocked).whitespace_normal().child(c.err)))
    .child(h_flex().gap(8).child(btn("send", c.sending ? "Sending…" : "Send to agent", (_e, cx) => send(c, cx), true))
      .child(btn("cancel", "Cancel", () => closeOverlay(props().overlay))));
}
