// node test_logic.mjs
import assert from "node:assert";
import * as L from "./mods/sidecard/logic.js";
const eq = assert.deepStrictEqual, text = (rules, v) => L.problem({ kind: "text", rules }, v);
eq(text({ email: true }, "a@b.co"), null); eq(text({ email: true }, "a@b"), "Not an email address"); eq(text({ email: true }, ""), null);
eq(text({ url: true }, "https://a.b/c"), null); assert(text({ url: true }, "javascript:x")); assert(text({ minLength: 3 }, "ab")); assert(text({ maxLength: 3 }, "abcd"));
eq(text({ pattern: "^v\\d+$", message: "Like v12" }, "12"), "Like v12"); eq(L.problem({ kind: "text", required: true }, ""), "Required");
eq(L.problem({ kind: "number", min: 0, max: 5 }, 9), "Must be 0 to 5"); eq(L.problem({ kind: "number" }, "abc"), "Not a number"); eq(L.problem({ kind: "number", required: true }, 0), null);
eq([L.toNumber(" "), L.toNumber("2.5"), L.toNumber("x")], [null, 2.5, "x"]);
eq(L.pickRange(null, "b"), ["b", null]); eq(L.pickRange(["b", null], "a"), ["a", "b"]); eq(L.pickRange(["a", "b"], "c"), ["c", null]);
eq(L.problem({ kind: "date", range: true }, ["a", null]), "Pick an end date"); eq(L.problem({ kind: "date", range: true }, null), null);
const et = { kind: "edit_table", columns: [{ key: "n", label: "Name", required: true }, { key: "q", type: "number" }, { key: "u", type: "url" }, { key: "d", type: "date" }] };
eq(L.problem(et, [{ n: "a", q: 1, u: "https://x.y", d: "2026-01-02" }]), null); eq(L.problem(et, [{ n: "a" }, { n: "" }]), "Row 2, Name: required"); eq(L.problem(et, [{ n: "a", q: "z" }]), "Row 1, q: not a number");
eq(L.problem({ ...et, required: true }, []), "Add at least one row");
eq([L.fmt(1234567.5, "comma"), L.fmt(-999, "comma"), L.fmt(12900, "compact"), L.fmt(999999, "compact"), L.fmt(0.4236, "percent"), L.fmt(1536, "bytes"), L.fmt(850, "ms"), L.fmt(1250, "ms"), L.fmt(59980, "ms"), L.fmt(184000, "ms"), L.fmt(3725000, "ms"), L.fmt(null), L.fmt(3)],
  ["1,234,567.5", "-999", "12.9K", "1M", "42.4%", "1.5 KB", "850 ms", "1.3 s", "1m 0s", "3m 4s", "1h 2m", "–", "3"]);
eq(L.change({ value: 110, previous: 100, goodWhen: "down" }), { text: "▲ 10% from 100", tone: "danger" }); eq(L.change({ value: 5, previous: 0 }).text, "▲ 5 from 0"); eq(L.change({ value: 1, delta: "-3 ms", goodWhen: "down" }).tone, "success");
eq(L.change({ value: 1, delta: "+1" }).tone, null); eq(L.change({ value: 1 }), null);
eq(L.scale([3, 9]).ticks, [0, 2.5, 5, 7.5, 10]); eq(L.scale([-5, 12]).ticks, [-5, 0, 5, 10, 15]); eq(L.scale([0.1, 0.3]).ticks, [0, 0.1, 0.2, 0.3]); eq(L.scale([0]).hi, 1); eq(L.scale([-4]).hi, 0);
eq(L.runs([1, null, 3, 4]), [[[0, 1]], [[2, 3], [3, 4]]]);
eq(L.slices(Array.from({ length: 10 }, (_, i) => ({ label: `${i}`, value: i }))).map((d) => d.value), [3, 4, 5, 6, 7, 8, 9, 3]);
const T = { columns: ["n", { label: "ms" }], rows: [["b", 10], ["a", 9], ["c", null], ["a2", 9]], totals: { ms: "sum" }, pageSize: 3 };
eq(L.tableView(T, { sort: [1, -1] }).rows, [["b", 10], ["a", 9], ["a2", 9]]); eq(L.tableView(T, { sort: [1, 1], page: 1 }).rows, [["c", null]]);
eq(L.tableView(T, { q: "A" }), { rows: [["a", 9], ["a2", 9]], count: 2, page: 0, pages: 1, totals: [null, 18] }); eq(T.rows[0], ["b", 10], "sorting must not change the spec");
eq(["10 ms", "9 ms", "", "x"].sort((a, b) => L.compare(a, b)), ["9 ms", "10 ms", "x", ""]);
for (const bg of ["#ffffff", "#17191d", "#c0c0c0"]) for (const c of ["#e5c07b", "#6fcf97", "#f0705f", "#696a6d", "#0000ff"]) assert(L.contrast(L.readable(c, bg), bg) >= 4.5, `${c} on ${bg}`);
eq(L.readable("#ffffff18", "#ffffff"), "#ffffff18");
console.log("logic ok");
