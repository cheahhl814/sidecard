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
