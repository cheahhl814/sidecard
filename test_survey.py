"""python3 test_survey.py: spec validation in bin/survey."""
import json, glob, importlib.machinery, importlib.util

loader = importlib.machinery.SourceFileLoader("survey", "bin/survey")
survey = importlib.util.module_from_spec(importlib.util.spec_from_loader("survey", loader)); loader.exec_module(survey)

def rejected(*fields):
    try: survey.check({"fields": list(fields)})
    except SystemExit as e: return e.code == 2
    return False

for path in glob.glob("examples/*.json"): survey.check(json.load(open(path)))
nested = {"kind": "row", "fields": [{"kind": "card", "fields": [{"id": "a", "kind": "text"}]}]}
assert [f.get("id") for f in survey.fields({"fields": [nested]}) if f["kind"] == "text"] == ["a"]
assert rejected({"kind": "card"}), "container without fields"
assert rejected(nested, {"id": "a", "kind": "text"}), "duplicate id across nesting"
assert rejected({"id": "t", "kind": "table", "columns": ["a"], "rows": [{"a": 1}]}), "rows must be lists"
assert rejected({"id": "m", "kind": "metric"}), "metric without value"
assert not rejected({"id": "m", "kind": "metric", "value": 0}), "zero is a value"
# asset names follow content, so a redrawn image at the same path gets a new one
import tempfile, os
with tempfile.TemporaryDirectory() as d:
    survey.ASSETS = os.path.join(d, "assets"); png = os.path.join(d, "a.png")
    open(png, "wb").write(b"one"); first = survey.asset(png)
    open(png, "wb").write(b"two"); assert survey.asset(png) != first
    secret = os.path.join(d, "id_rsa"); open(secret, "wb").write(b"key")
    link = os.path.join(d, "innocent.png"); os.symlink(secret, link)
    for src in (secret, link):
        try: survey.asset(src); raise AssertionError(f"copied {src}")
        except SystemExit as e: assert e.code == 2
print("ok")
