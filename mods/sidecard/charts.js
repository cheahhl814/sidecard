// Chart drawing. `w` is the measured width in pixels, so bars, gaps and labels are laid out for the pane as it is now.
import { div, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { chartData, fmt, palette, runs, scale, slices } from "./logic.js";

const layer = (path, color) => window.paint_path(path, color).absolute().top(0).left(0).size_full();
const line = (pts, color, width = 2, dash) => { const b = pts.reduce((p, [x, y], i) => p[i ? "line_to" : "move_to"](x, y), PathBuilder.stroke(width)); return layer((dash ? b.dash_array(dash) : b).build(), color); };
const alpha = (c, a) => (c.length === 7 ? c + a : c);

// A small trend line with a dot on the latest value.
export const spark = (values, w, h, color) => {
  const v = values.filter((x) => x != null); if (!v.length) return div().w(w).h(h);
  const lo = Math.min(...v), span = Math.max(...v) - lo || 1;
  const at = ([i, y]) => [3 + (values.length > 1 ? i / (values.length - 1) : 1) * (w - 6), h - 3 - ((y - lo) / span) * (h - 6)];
  const parts = runs(values), end = at(parts[parts.length - 1].slice(-1)[0]);
  return div().relative().w(w).h(h).flex_none().children(parts.filter((r) => r.length > 1).map((r) => line(r.map(at), color, 1.5)))
    .child(div().absolute().left(end[0] - 2.5).top(end[1] - 2.5).size(5).rounded(3).bg(color));
};

export const chart = (f, w, t) => {
  const { labels, series } = chartData(f), type = f.type ?? "bar", n = labels.length, colors = palette(t.background);
  const color = (s, si) => s.color ?? (series.length === 1 ? f.color : null) ?? colors[si], txt = (v) => fmt(v, f.format);
  const key = (c, text) => h_flex().gap(5).items_center().child(div().size(9).flex_none().rounded(2).bg(c)).child(div().text_size(11).child(text));
  const keys = (items) => h_flex().gap(12).flex_wrap().when((f.align ?? "center") === "center", (x) => x.justify_center()).children(items);
  const small = (text) => div().text_size(10.5).text_color(t.dim).child(text);
  // The whole chart in words, for a screen reader.
  const spoken = `${f.label ?? "Chart"}, ${type}. ` + labels.slice(0, 40).map((l, i) => `${l}: ${series.map((s) => `${series.length > 1 ? `${s.name} ` : ""}${txt(s.values[i])}`).join(", ")}`).join("; ");
  const root = v_flex().w(w).gap(6).role("image").accessibility_label(spoken);

  if (type === "pie" || type === "stack") {
    const parts = slices(f.data), sum = parts.reduce((a, d) => a + d.value, 0) || 1, col = (d, i) => d.color ?? (d.other ? t.dim : colors[i]);
    const share = (d) => `${Math.round((d.value / sum) * 100)}%`, legend = keys(parts.map((d, i) => key(col(d, i), `${d.label} ${share(d)}`)));
    if (type === "stack") return root.child(h_flex().w(w).h(16).gap(2).children(parts.filter((d) => d.value).map((d) => div().id(`${f.id}-s-${d.label}`).h(16).min_w(2).w((d.value / sum) * (w - 2 * parts.length)).rounded(3).bg(col(d, parts.indexOf(d))).tooltip(`${d.label}: ${txt(d.value)} (${share(d)})`)))).child(legend);
    const size = Math.min(140, w), at = (p) => [`${50 + 50 * Math.sin(2 * Math.PI * p)}%`, `${50 - 50 * Math.cos(2 * Math.PI * p)}%`]; // p: turns clockwise from 12 o'clock
    let from = 0; const edges = [];
    const fills = parts.flatMap((d, i) => { const part = d.value / sum, a = from; from += part; if (!part) return []; edges.push(a);
      // two arcs, so a 100% slice (same start and end point) still draws
      return [layer(PathBuilder.fill().move_to("50%", "50%").line_to(...at(a)).arc_to("50%", "50%", 0, false, true, ...at(a + part / 2)).arc_to("50%", "50%", 0, false, true, ...at(a + part)).close().build(), col(d, i))]; });
    return root.items_center().child(div().relative().size(size).flex_none().children(fills).children(edges.length > 1 ? edges.map((e) => line([["50%", "50%"], at(e)], t.background)) : [])).child(legend);
  }

  // Reference lines are named up here too: a label on the plot would cover a point.
  const named = [...(series.length > 1 ? series.map((s, i) => key(color(s, i), s.name)) : []),
    ...(f.references ?? []).map((r) => h_flex().gap(5).items_center().child(h_flex().gap(2).flex_none().children([0, 1, 2].map(() => div().w(4).h(1.5).bg(t.foreground)))).child(div().text_size(11).child(`${r.label} ${txt(r.value)}`)))];
  const legend = named.length ? [keys(named)] : [];
  const all = series.flatMap((s) => s.values);

  if (type === "hbar") {
    const lo = Math.min(0, ...all), hi = Math.max(0, ...all), span = hi - lo || 1;
    const lw = Math.min(150, w * 0.34, Math.max(...labels.map((l) => String(l).length)) * 6.6 + 4), vw = Math.max(...all.map((v) => txt(v).length)) * 6.6 + 4, track = Math.max(20, w - lw - vw - 16), zero = (-lo / span) * track, bh = series.length > 1 ? 10 : 14;
    return root.children(legend).child(v_flex().gap(series.length > 1 ? 9 : 5).children(labels.map((l, i) => h_flex().gap(8).items_center()
      .child(div().id(`${f.id}-l${i}`).w(lw).flex_none().truncate().text_size(11).tooltip(String(l)).child(String(l)))
      .child(v_flex().gap(2).children(series.map((s, si) => { const v = s.values[i], len = v ? Math.max(2, (Math.abs(v) / span) * track) : 0;
        return h_flex().gap(8).items_center().child(div().relative().w(track).h(bh).rounded(3).bg(t.hover).child(div().absolute().top(0).h(bh).w(len).left(v < 0 ? zero - len : zero).rounded(3).bg(s.colors?.[i] ?? color(s, si))))
          .child(div().w(vw).flex_none().text_size(11).text_color(t.muted).child(txt(v))); }))))));
  }

  // bar, line and area share one plot: a value axis, light grid lines and one hover strip per label.
  const filled = type === "area", bars = type === "bar", stacked = f.stacked, refs = f.references ?? [];
  const totals = labels.map((_, i) => series.reduce((a, s) => a + (s.values[i] ?? 0), 0));
  const sc = scale([...(stacked ? totals : all), ...refs.map((r) => r.value)]), span = sc.hi - sc.lo;
  const H = f.height ?? 150, direct = series.length === 1 && n <= Math.max(1, Math.floor(w / 46)) && !refs.length; // few enough points: print each value instead of an axis
  const aw = direct ? 0 : Math.max(...sc.ticks.map((v) => txt(v).length)) * 6.2 + 8, pw = Math.max(40, w - aw), slot = pw / n;
  const y = (v) => ((sc.hi - v) / span) * H, cx = (i) => slot * (i + 0.5), every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(pw / 52))));
  const plot = div().relative().w(pw).h(H).flex_none()
    .children(sc.ticks.filter((v) => !direct || v === 0).map((v) => div().absolute().left(0).top(y(v)).w(pw).h(1).bg(v === 0 ? alpha(t.foreground, "55") : t.border)));
  const base = labels.map(() => 0), under = []; // running totals while stacking
  series.forEach((s, si) => {
    const c = color(s, si);
    if (bars) {
      const m = stacked ? 1 : series.length, bw = Math.max(2, Math.min(28, (slot * 0.8 - 2 * (m - 1)) / m)), group = m * bw + 2 * (m - 1);
      s.values.forEach((v, i) => { if (v == null) return;
        const a = stacked ? y(base[i] + v) : Math.min(y(v), y(0)), z = stacked ? y(base[i]) : Math.max(y(v), y(0)); if (stacked) base[i] += v;
        const h = stacked ? z - a - (si ? 2 : 0) : Math.max(2, z - a); if (h <= 0) return; // 2px of background between stacked parts
        plot.child(div().absolute().left(cx(i) - group / 2 + (stacked ? 0 : si * (bw + 2))).top(a).w(bw).h(h).rounded(Math.min(3, h / 2)).bg(s.colors?.[i] ?? c)); });
      return;
    }
    const values = stacked ? s.values.map((v, i) => (base[i] += v ?? 0)) : s.values, floor = under[under.length - 1];
    if (stacked) under.push([...values]);
    for (const r of runs(values)) {
      const pts = r.map(([i, v]) => [cx(i), y(v)]);
      if (filled && r.length > 1) { const back = [...r].reverse().map(([i]) => [cx(i), y(stacked && floor ? floor[i] : 0)]); plot.child(layer(PathBuilder.fill().add_polygon([...pts, ...back], true).build(), alpha(c, stacked ? "88" : "33"))); }
      if (r.length > 1) plot.child(line(pts, c));
      if (n <= pw / 18 || r.length === 1) plot.children(pts.map(([px, py], k) => div().absolute().left(px - 4).top(py - 4).size(8).rounded(4).border_1().border_color(t.background).bg(s.colors?.[r[k][0]] ?? c)));
    }
  });
  plot.children(refs.map((r) => line([[0, y(r.value)], [pw, y(r.value)]], t.foreground, 1, [4, 3])));
  if (direct) plot.children(all.flatMap((v, i) => (v == null ? [] : [div().absolute().left(cx(i) - slot / 2).w(slot).top(v < 0 ? y(v) + 3 : y(v) - (bars ? 15 : 19)).text_center().text_size(10.5).text_color(t.muted).child(txt(v))])));
  plot.children(labels.map((l, i) => div().id(`${f.id}-h${i}`).absolute().left(slot * i).top(0).w(slot).h(H).rounded(3).hover((x) => x.bg(t.hover))
    .tooltip(`${l} · ${series.map((s) => `${series.length > 1 ? `${s.name}: ` : ""}${txt(s.values[i])}`).join(" · ")}`)));
  const axis = direct ? [] : [div().relative().w(aw).h(H).flex_none().children(sc.ticks.map((v) => div().absolute().right(7).top(y(v) - 7).text_size(10.5).text_color(t.dim).child(txt(v))))];
  return root.children(legend).when(Boolean(f.yLabel), (x) => x.child(small(f.yLabel)))
    .child(h_flex().pt(direct ? 14 : 7).pb(direct && sc.lo < 0 ? 14 : 0).children(axis).child(plot))
    .child(h_flex().pl(aw).children(labels.map((l, i) => i % every ? null : div().id(`${f.id}-x${i}`).w(slot * Math.min(every, n - i)).flex_none().truncate().text_size(10.5).when(every === 1, (x) => x.text_center()).tooltip(String(l)).child(String(l))).filter(Boolean)))
    .when(Boolean(f.xLabel), (x) => x.child(h_flex().justify_center().child(small(f.xLabel))));
};
