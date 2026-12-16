"""python3 test_sidecard.py: spec validation in bin/sidecard."""
import json, glob, importlib.machinery, importlib.util

loader = importlib.machinery.SourceFileLoader("sidecard", "bin/sidecard")
sidecard = importlib.util.module_from_spec(importlib.util.spec_from_loader("sidecard", loader)); loader.exec_module(sidecard)

def rejected(*fields):
    try: sidecard.check({"fields": list(fields)})
    except SystemExit as e: return e.code == 2
    return False

for path in glob.glob("examples/*.json"):
    spec = json.load(open(path)); sidecard.check(spec)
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
