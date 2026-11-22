# survey: a form side pane for coding agents in Herdr

An agent writes a small JSON spec and runs `survey ask spec.json`. A native form opens beside its terminal, the person fills it in, and the answers come back as JSON on stdout. No MCP server; it is a Herdr mod plus one script.

```
agent -> survey ask spec.json -> Herdr mod pane (pages, calendar, rating, charts...) -> spec.json.result.json -> stdout
```

Use it where the harness's own ask-user is too small: multi-field forms, dates and times, ratings and scales, tabs, charts and images beside the question, and live status panels. Keep plain single questions and permissions on the built-in prompts.

## Layout
- `mods/survey/` the Herdr mod (`main.js`, `mod.json`) -> `~/.config/herdr-app/mods/survey/`
- `bin/survey` the CLI (`ask`, `show`) -> `~/.local/bin/survey`
- `skill/SKILL.md` tells Claude Code when to choose survey vs AskUserQuestion and documents every field kind -> `~/.claude/skills/survey/`
- `examples/` specs to try: `survey ask examples/tour.json`

## Install
`./install.sh` copies the three pieces into place and runs `herdr-app check`. The repo is the source of truth; edit here, then re-run it. Requires Herdr (desktop app) and python3.

## CLI
- `survey ask SPEC [--timeout S]` copy the spec into a private (0700) temp dir, open the pane on that copy, wait, print `{action, cancelled, data}`. The answer is only read if it is a regular file you own (no symlinks). Exit 0 answered, 2 bad spec, 3 timed out (pane stays open; the JSON names `result_file`), 4 could not open.
- `survey show SPEC` open a `live: true` panel on SPEC itself and return; rewrite the spec to update it. No answer is read back.
- Image `src` values (local paths or URLs) are copied to `~/.config/herdr-app/data/survey/` and the spec (the private copy for `ask`, the file itself for `show`) is rewritten to point there.

## Known limits
- Charts: bar, hbar and stack only (no line or pie).
- The pane opens beside the *focused* pane, normally the agent's terminal.
- Untested: the images, charts, grid, ranking and tab flow in a full submit; tested: choice, multi, checkbox, text, textarea, date, datetime, time (12/24h), required-field errors, Submit and auto-close.
- `main.js` changes reload every open copy of the mod, including a pane someone is filling in.
