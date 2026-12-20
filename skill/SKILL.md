---
name: sidecard
description: Ask the user questions, or explain results with tables, charts and diagrams, in a card beside the terminal (Herdr side pane).
---

# sidecard (Herdr side pane)

Only works inside Herdr. `sidecard` is on PATH; if the command is missing, fall back to AskUserQuestion.

**Choose the tool**
- One question, 2-4 options, nothing else -> AskUserQuestion. Permissions -> normal prompt. Never use sidecard for these.
- 2+ questions (including ones you would otherwise type in your reply), any non-choice field, content to read before deciding, or several tabs -> `sidecard ask`.
- Information only (status, results table, long-task progress) -> `sidecard show`; it does not block.

**Blocking form**: write the spec, then `sidecard ask /tmp/<name>.json` (prints JSON). It waits as long as the person needs, so run it with Bash `run_in_background: true` (a foreground call is cut off at 2-10 min) and read the output when notified. Add `--timeout S` only if you must stop waiting.
```json
{"title":"Deploy","fields":[
 {"id":"target","kind":"choice","label":"Target","required":true,"other":true,
  "options":[{"label":"staging","description":"safe","recommended":true},{"label":"production"}]},
 {"id":"tests","kind":"checkbox","label":"Run tests first","default":true}]}
```
Use `"pages":[{"title":"A","fields":[...]}, ...]` instead of `fields` for tabs (Back/Next, Submit on the last).
Result: `{"action":"submit|cancel","cancelled":bool,"data":{<id>:value}}`. Cancelled -> do not proceed.
Exit 3 = timed out (only with `--timeout`); the pane stays open and the JSON gives `result_file` (a private temp path); tell the person, read it later.
Exit 2 = bad spec: misspelled keys, wrong types and conditions that could never show are all rejected, and the message says what to change; fix and retry.

**Custom buttons** (`actions`, replaces Submit/Cancel): top-level `"actions":[{"id":"deploy","label":"Deploy now","primary":true},{"id":"later","label":"Later"},{"id":"cancel","label":"Cancel"}]`. The clicked id comes back as `action`. Only the id `cancel` sets `cancelled:true` and skips validation, so keep one. Primary buttons show only on the last page. Never pass `[]` to `ask`: nothing could answer it.

**Field kinds** (all take `id`, `label`, optional `hint`, `required`, `default`, `showIf:{id, equals|in|not}`):
- choice, multi, dropdown, ranking: `options` (strings or `{label, description, recommended}`); choice/multi take `other:true`. Answers: string / array / string / ordered array.
- image_choice: options `{label, image}`; `multi:true` picks several (array). text, textarea, number (`min`,`max`), checkbox (bool).
- text/textarea take `rules:{email, url, minLength, maxLength, pattern, message}`: checked on submit, the problem shows beside the field (`message` replaces the wording).
- edit_table: rows the person corrects before you act on them. `columns:[{key, label, type: text|number|date|select|url|checkbox, options, required}]`, `rows:[{key: value}]`, `addRows:true` to add and delete -> array of row objects. Good for reviewing a batch (a checkbox column = keep or skip).
- rating (`max`, default 5), scale (`min`,`max`,`minLabel`,`maxLabel`), slider (`min`,`max`,`step`): numbers.
- date -> "YYYY-MM-DD", or with `range:true` `["start","end"]`; time -> "HH:MM" 24h (`format:"12"|"24"` for what the person sees, `minuteStep`); datetime -> "YYYY-MM-DD HH:MM".
- grid: `rows`, `cols` -> `{row: col}`.
- Display text is selectable and copyable. Markdown works in info `value`, `description`, `hint`, table cells, steps (# headers, **bold**, *italic*, ~~strike~~, `code`, links, lists, ++underline++). `align` left|center|right on any field; image, video, chart and map default to center. `collapsible: true` (+ `collapsed: true`) folds any labelled field; checkbox `style: "switch"` draws a switch. Colour without charts: info `tone` info|success|warning|danger|note (tinted callout), section/progress `tone`; table cells that are just a status word (ok, pass, failed, pending…) become coloured badges. Display only (no answer): info (`value`), section, image (`src` local path or URL, `width`,`height`), video (`url` YouTube link or id, `title`, `width`: thumbnail with a play button that opens the video in the person's browser), chart (see below), progress (`value` 0-1, `text`).
- chart: `type` bar|hbar|line|area|pie|stack. One series: `data:[{label,value}]`. Several (not pie/stack, at most 8): `labels:[...]` + `series:[{name, values:[...]}]`, null = gap; `stacked:true` on bar/area. `references:[{label,value}]` draws a target line (bar/line/area). `xLabel`, `yLabel`, `height`, `format`.
- `format` on chart, metric and table columns: comma|compact (12.9K)|percent (0.42 -> 42%)|bytes|ms (184000 -> 3m 4s). `goodWhen: up|down` colours a change green or red; without it changes stay neutral.
- table: `columns:["Service", {label, kind: bar|delta|sparkline, format, goodWhen}]`, `rows:[["api",41]]` (list of lists, one cell per column; a sparkline cell is a list of numbers; all-number columns right-align). Headers sort on click; `search:true`, `totals:{"Time":"sum"|"average"}`, `pageSize` (default 25).
- metric: `value`, `unit`, `format`, `previous` (shows the change; or `delta` text), `goodWhen`, `trend:[numbers]` sparkline. steps: `steps:[{label, status: done|active|pending|failed, detail}]`. code: `value`, `language` (highlighting), with a Copy button.
- map: `center` (address or "lat,lng") and/or `markers:["addr",...]`, `zoom` (default 14), `width`, `height` (shrinks to fit the pane). OpenStreetMap, no key: drag, scroll/+/- zoom, click drops a pin, "Open in OpenStreetMap" button. In `ask` the answer is `[{lat,lng},...]` (your `markers` plus pins the person added); `show` returns nothing.
- Layout (no `id`, hold `fields`, nest freely): `{"kind":"row","fields":[...]}` side by side (2-3; they stack when the pane is too narrow); `{"kind":"card","label":"...","fields":[...]}` bordered group. `showIf` on either hides everything inside.

**Show card**: `sidecard show spec.json` returns at once: a card that rereads the file, so rewrite it to update (batch updates, a few per task at most), then run `sidecard check spec.json`: a broken rewrite keeps the last good card and shows the person the error. Do not run `show` again for the same card: that opens a second pane. The person closes it. Images need an absolute path or URL; write the image file before the spec that names it, and after redrawing one change the spec (a new file name is simplest) so the card rereads it.

**Buttons on a show card**: `"actions":[{"id":"fix","label":"Apply the fix","primary":true,"message":"Apply the suggested fix and rerun the tests."}]`. A click is typed into your terminal as the person's message: `Sidecard "<title>", button "fix": <message, or the label>`, plus a line of JSON with the answers if the card has input fields. The click is the person's choice; the wording is the card's (they can see `message` by hovering), so say plainly in the label what it does, and confirm as usual before anything destructive. Use it for follow-ups and next steps when you don't need to wait.

**Diagrams** (optional, needs [design-pack](https://github.com/cheahhl814/design-pack) at `~/.claude/skills/design-pack`; if it is missing, say so and use `steps` or `table`). Run its scripts directly, not through the Skill tool. Fits standard shapes (pipeline, cycle, timeline, decision tree), not arbitrary graphs; numbers go in `chart`.
1. `cd ~/.claude/skills/design-pack && node bin/preflight.js`; on failure report it and stop.
2. Pick a component in `features/graphics/svg-library/README.md`; copy its `svg/<name>.svg` to a temp dir (never edit the library) and edit the `<text>` labels, `<title>`, `aria-label`. The pane is narrow: titles carry the meaning, subtitles render at about 8px, so keep them few.
3. `node bin/svg-export.js <copy.svg> --theme dark --png --out <tempdir>` (prints what it wrote; `--theme light` for a light app theme).
4. `{"id":"d","kind":"image","label":"Flow","src":"<tempdir>/<name>-dark.png","width":500,"height":281}` (keep 16:9).

**Comments**: the person can select text in your terminal and run "Comment on selection" from the command palette. It reaches you as a message starting `Comment on this selection:` with the quote as `>` lines, then their note. Treat it as feedback on that part of your output.
