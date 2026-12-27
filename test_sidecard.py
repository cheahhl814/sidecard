"""python3 test_sidecard.py: spec validation in bin/sidecard."""
import json, glob, importlib.machinery, importlib.util

loader = importlib.machinery.SourceFileLoader("sidecard", "bin/sidecard")
sidecard = importlib.util.module_from_spec(importlib.util.spec_from_loader("sidecard", loader)); loader.exec_module(sidecard)

def rejected(*fields):
    try: sidecard.check({"fields": list(fields)})
    except SystemExit as e: return e.code == 2
    return False

for path in glob.glob("examples/*.json"):
    spec = json.load(open(path)); sidecard.check(spec, show=path.endswith("live.json"))
    for holder, key in sidecard.sources(spec): assert glob.glob(holder[key]), (path, holder[key])
nested = {"kind": "row", "fields": [{"kind": "card", "fields": [{"id": "a", "kind": "text"}]}]}
assert [f.get("id") for f in sidecard.fields({"fields": [nested]}) if f["kind"] == "text"] == ["a"]
assert rejected({"kind": "card"}), "container without fields"
assert rejected(nested, {"id": "a", "kind": "text"}), "duplicate id across nesting"
assert rejected({"id": "t", "kind": "table", "columns": ["a"], "rows": [{"a": 1}]}), "rows must be lists"
assert rejected({"id": "v", "kind": "video", "url": "https://example.com/x"}), "video needs a YouTube url"
assert not rejected({"id": "v", "kind": "video", "url": "https://youtu.be/dQw4w9WgXcQ"})
assert rejected({"id": "m", "kind": "metric"}), "metric without value"
assert not rejected({"id": "m", "kind": "metric", "value": 0}), "zero is a value"
# asset names follow content, so a redrawn image at the same path gets a new one
import tempfile, os
with tempfile.TemporaryDirectory() as d:
    sidecard.ASSETS = os.path.join(d, "assets"); png = os.path.join(d, "a.png")
    open(png, "wb").write(b"\x89PNG one"); first = sidecard.asset(png)
    open(png, "wb").write(b"\x89PNG two"); assert sidecard.asset(png) != first
    secret = os.path.join(d, "id_rsa"); open(secret, "wb").write(b"key")
    link = os.path.join(d, "innocent.png"); os.symlink(secret, link)
    for src in (secret, link):
        try: sidecard.asset(src); raise AssertionError(f"copied {src}")
        except SystemExit as e: assert e.code == 2
    fake = os.path.join(d, "fake.png"); open(fake, "wb").write(b"key")
    try: sidecard.asset(fake); raise AssertionError("copied non-image data")
    except SystemExit as e: assert e.code == 2
print("ok")

assert rejected({"id": "m", "kind": "map"}), "map without center or markers"
assert sidecard.geocode("3.1,101.7") == (3.1, 101.7)
print("map ok")

# strict rules: each of these used to be accepted and then drawn wrongly or never shown
import io, contextlib
def why(spec, show=False):
    out = io.StringIO()
    try:
        with contextlib.redirect_stdout(out): sidecard.check(spec, show)
    except SystemExit: return json.loads(out.getvalue())["error"]
    return None
def field(**f): return why({"fields": [{"id": "a", **f}]})
C = {"kind": "choice", "options": ["x", "y"]}; D = [{"label": "a", "value": 1}]; T = {"kind": "table", "columns": ["a", {"label": "b", "kind": "bar"}]}
for want, got in [
    ("did you mean 'required'", field(kind="text", requird=True)), ("did you mean choice", field(kind="choise")), ("must be one of", field(kind="chart", type="radar", data=D)),
    ("value must be a number", field(kind="chart", data=[{"label": "a", "value": "5"}])), ("2 values for 1 labels", field(kind="chart", labels=["x"], series=[{"name": "s", "values": [1, 2]}])),
    ("cannot be negative", field(kind="chart", type="pie", data=[{"label": "a", "value": -1}])), ("one series", field(kind="chart")), ("takes data", field(kind="chart", type="pie", labels=["x"], series=[{"name": "s", "values": [1]}])),
    ("not a field", why({"fields": [{"id": "a", "kind": "text", "showIf": {"id": "zz", "equals": 1}}]})), ("not one of its options", why({"fields": [{"id": "c", **C}, {"id": "a", "kind": "text", "showIf": {"id": "c", "equals": "z"}}]})),
    ("exactly one", why({"fields": [{"id": "c", **C}, {"id": "a", "kind": "text", "showIf": {"id": "c"}}]})), ("has no answer", why({"fields": [{"id": "i", "kind": "info"}, {"id": "a", "kind": "text", "showIf": {"id": "i", "equals": 1}}]})),
    ("not one of the options", field(**C, default="z")), ("same label", field(kind="multi", options=["x", "x"])), ("regular expression", field(kind="text", rules={"pattern": "("})),
    ("1 cells for 2 columns", field(**T, rows=[["x"]])), ("bar cell is a number", field(**T, rows=[["x", "y"]])), ("not a column", field(**T, rows=[], totals={"z": "sum"})),
    ("not an option", field(kind="edit_table", columns=[{"key": "k", "type": "select", "options": ["p"]}], rows=[{"k": "q"}])), ("YYYY-MM-DD", field(kind="date", range=True, default="2026-01-01")), ("YYYY-MM-DD", field(kind="date", default="2026-02-30")),
    ("needs a label", field(kind="info", value="x", collapsible=True)), ("color must look like", field(kind="chart", data=D, color="red")), ("a number", field(kind="slider", min=True)),
    ("actions is empty", why({"fields": [], "actions": []})), ("unknown key 'message'", why({"fields": [], "actions": [{"id": "a", "label": "A", "message": "m"}]})), ("must be an object", why({"fields": ["x"]})), ("not both", why({"fields": [], "pages": [{"fields": []}]}))]:
    assert got and want in got, (want, got)
assert why({"fields": [], "actions": []}, show=True) is None and why({"fields": [], "actions": [{"id": "a", "label": "A", "message": "m"}]}, show=True) is None
assert field(**C, default="own answer", other=True) is None
for k in sidecard.KINDS - sidecard.CONTAINERS: assert ("note" in sidecard.KEYS[k]) == (k not in sidecard.DISPLAY), k  # any question takes a note, nothing else does
assert "unknown key 'note'" in field(kind="info", value="x", note=True) and "true or false" in field(**C, note="why") and field(**C, note=True) is None
# the card opens beside the agent's own terminal, not whichever pane has the focus
tree = {"spaces": [{"tabs": [{"terminals": [{"terminal": "t1", "pane": "p1"}, {"terminal": "t2", "pane": "p2"}]}]}]}
sidecard.subprocess = type("S", (), {"run": staticmethod(lambda *a, **k: type("R", (), {"stdout": json.dumps(tree)}))})
for me, pane in (("t2", "p2"), ("t9", None), ("", None)):
    os.environ["HC_TERMINAL_ID"] = me; assert sidecard.my_pane() == pane
# a live card's file is refused when someone else could write it, on every reread too
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, "s.json"); open(p, "w").write('{"fields": []}'); os.chmod(p, 0o600); assert sidecard.read_live(p) == {"fields": []}
    link = os.path.join(d, "l.json"); os.symlink(p, link)
    def refused(path):
        try: sidecard.read_live(path); return False
        except SystemExit as e: return e.code == 2
    assert refused(link); os.chmod(p, 0o666); assert refused(p); os.chmod(p, 0o600); os.chmod(d, 0o777); assert refused(p); os.chmod(d, 0o700); assert refused(d)
print("strict ok")

# history: kept, searchable, readable by id; waiting only while the asking process lives; private forms and foreign ids stay out
with tempfile.TemporaryDirectory() as d:
    sidecard.HISTORY = os.path.join(d, "h"); sidecard.agent_name = lambda: "pi"; spec = {"title": "Deploy", "fields": [{"id": "t", "kind": "choice", "label": "Where?", "options": ["staging", "production"]}]}
    assert sidecard.new_entry("ask", {**spec, "history": False}) is None and not os.path.exists(sidecard.HISTORY)
    e = sidecard.new_entry("ask", spec); i = os.path.basename(e); json.dump(spec, open(os.path.join(e, "spec.json"), "w"))
    assert os.stat(e).st_mode & 0o777 == 0o700 and os.stat(sidecard.HISTORY).st_mode & 0o777 == 0o700
    sidecard.asking = lambda pid: pid == os.getpid(); assert sidecard.entry(i)["state"] == "waiting"
    with contextlib.redirect_stdout(io.StringIO()):
        try: sidecard.main(["forget", i]); raise AssertionError("deleted a form an agent waits for")
        except SystemExit: pass
    sidecard.asking = lambda pid: False; assert sidecard.entry(i)["state"] == "unanswered"
    json.dump({"action": "submit", "cancelled": False, "data": {"t": "staging"}, "notes": {"t": "after 5pm"}}, open(os.path.join(e, "spec.json.result.json"), "w"))
    got = sidecard.history(["5pm", "where"]); assert got["total"] == 1 and got["entries"][0]["answers"] == "staging · note: after 5pm" and got["entries"][0]["state"] == "answered", got
    assert sidecard.history(["nowhere-in-it"])["total"] == 0
    os.mkdir(os.path.join(sidecard.HISTORY, "junk")); assert sidecard.history([])["total"] == 1
    # a live card is kept with the content it had, whatever later happens to the agent's file
    s = sidecard.new_entry("show", spec); f = os.path.join(s, "spec.json"); live = os.path.join(d, "live.json"); json.dump({**spec, "title": "Two"}, open(live, "w")); os.chmod(live, 0o600)
    with contextlib.redirect_stdout(io.StringIO()): sidecard.main(["load", live, f]); sidecard.main(["load", live, os.path.join(d, "elsewhere", "spec.json")])
    assert sidecard.entry(os.path.basename(s))["spec"]["title"] == "Two" and sidecard.entry(os.path.basename(s))["state"] == "shown" and not os.path.exists(os.path.join(d, "elsewhere"))
    with contextlib.redirect_stdout(io.StringIO()):
        for wrong in ("../h", "junk", "", i + "/.."):
            try: sidecard.main(["forget", wrong]); raise AssertionError(wrong)
            except SystemExit as x: assert x.code == 2
        sidecard.main(["forget", i])
    assert not os.path.exists(e) and os.path.exists(s)
# one damaged card must not hide the others, and can still be deleted; a card that could not open is not kept; web images are not fetched again on every update
with tempfile.TemporaryDirectory() as d:
    sidecard.HISTORY = os.path.join(d, "s", "h"); spec = {"title": "T", "fields": []}; real_run, real_asset = sidecard.subprocess, sidecard.asset
    def run(*a):
        out = io.StringIO()
        try:
            with contextlib.redirect_stdout(out): sidecard.main(list(a))
        except SystemExit as e: return e.code, json.loads(out.getvalue())
        return 0, json.loads(out.getvalue())
    def kept():
        e = sidecard.new_entry("show", spec); json.dump(spec, open(os.path.join(e, "spec.json"), "w")); return e
    good, odd, torn = kept(), kept(), kept(); os.symlink("/etc/hostname", os.path.join(odd, "spec.json.result.json")); open(os.path.join(torn, "meta.json"), "w").write("{")
    assert [e["id"] for e in run("history")[1]["entries"]] == [os.path.basename(good)]
    assert run("get", os.path.basename(torn))[0] == 2 and "damaged" in run("open", os.path.basename(torn))[1]["error"] and run("forget", os.path.basename(torn))[0] == 0 and not os.path.exists(torn)
    sidecard.subprocess = type("S", (), {"run": staticmethod(lambda *a, **k: type("R", (), {"stdout": "", "stderr": "no window", "returncode": 1}))}); n = len(os.listdir(sidecard.HISTORY))
    f = os.path.join(d, "x.json"); json.dump(spec, open(f, "w")); os.chmod(f, 0o600); assert run("show", f)[0] == run("ask", f)[0] == 4 and len(os.listdir(sidecard.HISTORY)) == n
    sidecard.asset = lambda src: 1 / 0; sidecard.snapshot({"fields": [{"id": "i", "kind": "image", "src": "https://example.com/a.png"}]}, os.path.join(good, "spec.json")); sidecard.subprocess, sidecard.asset = real_run, real_asset
# cards stack below the ones beside the same terminal, the tallest first; closed ones are skipped; an open past card is not opened twice
with tempfile.TemporaryDirectory() as d:
    sidecard.HISTORY = os.path.join(d, "h"); os.environ["HC_TERMINAL_ID"] = "t1"; alive, calls = {"p1"}, []
    def fake(cmd, **k):
        out, code = json.dumps(tree), 0
        if "do" in cmd:
            pane = cmd[cmd.index("--pane") + 1]; code = int(pane not in alive)
            if "pane.split" in cmd and not code: new = f"c{len(alive)}"; alive.add(new); calls.append((cmd[cmd.index("--direction") + 1], pane, new)); out = json.dumps({"pane": new})
        return type("R", (), {"stdout": out, "stderr": "", "returncode": code})
    sidecard.subprocess = type("S", (), {"run": staticmethod(fake)})
    for _ in range(4): sidecard.open_pane("/x")
    assert calls == [("right", "p1", "c1"), ("down", "c1", "c2"), ("down", "c1", "c3"), ("down", "c2", "c4")], calls
    alive.clear(); alive.add("p1"); calls.clear(); sidecard.open_pane("/x"); assert calls[0][:2] == ("right", "p1") and len(calls) == 1
    e = sidecard.new_entry("show", {"fields": []}); json.dump({"fields": []}, open(os.path.join(e, "spec.json"), "w")); i = os.path.basename(e)
    n = len(calls); first = sidecard.reopen(i)["pane"]; assert sidecard.reopen(i)["pane"] == first and len(calls) == n + 1
    alive.discard(first); sidecard.reopen(i); assert len(calls) == n + 2
print("history ok")
