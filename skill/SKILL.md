---
name: survey
description: Open a form or live status panel in a Herdr side pane instead of AskUserQuestion or typing questions in your reply. Use when you need 2+ answers at once (including whenever you are about to type two or more questions in chat), any date/time/number/rating/free-text/checkbox answer, a decision that needs a diff/plan/table/chart/image shown beside the controls, a multi-tab questionnaire, or a progress/status panel that updates while you keep working. For one plain multiple-choice question or a permission prompt, use AskUserQuestion (or the normal prompt) instead.
---

# survey (Herdr side pane)

Only works inside Herdr. `survey` is on PATH; if the command is missing, fall back to AskUserQuestion.

**Choose the tool**
- One question, 2-4 options, nothing else -> AskUserQuestion. Permissions -> normal prompt. Never use survey for these.
- 2+ questions (including ones you would otherwise type in your reply), any non-choice field, content to read before deciding, or several tabs -> `survey ask`.
- Long task with live status -> `survey show`, then rewrite the spec file to update it.

**Blocking form**: write the spec, then `survey ask /tmp/<name>.json [--timeout 110]` (prints JSON).
```json
{"title":"Deploy","fields":[
 {"id":"target","kind":"choice","label":"Target","required":true,"other":true,
  "options":[{"label":"staging","description":"safe","recommended":true},{"label":"production"}]},
 {"id":"tests","kind":"checkbox","label":"Run tests first","default":true}]}
```
Use `"pages":[{"title":"A","fields":[...]}, ...]` instead of `fields` for tabs (Back/Next, Submit on the last).
Result: `{"action":"submit|cancel","cancelled":bool,"data":{<id>:value}}`. Cancelled -> do not proceed.
Exit 3 = timed out; the pane stays open and the JSON gives `result_file` (a private temp path); tell the person, read it later.
Exit 2 = bad spec (message says why); fix and retry.

**Field kinds** (all take `id`, `label`, optional `hint`, `required`, `default`, `showIf:{id, equals|in|not}`):
- choice, multi, dropdown, ranking: `options` (strings or `{label, description, recommended}`); choice/multi take `other:true`. Answers: string / array / string / ordered array.
- image_choice: options `{label, image}`. text, textarea, number (`min`,`max`), checkbox (bool).
- rating (`max`, default 5), scale (`min`,`max`,`minLabel`,`maxLabel`), slider (`min`,`max`,`step`): numbers.
- date -> "YYYY-MM-DD"; time -> "HH:MM" 24h (`format:"12"|"24"` for what the person sees, `minuteStep`); datetime -> "YYYY-MM-DD HH:MM".
- grid: `rows`, `cols` -> `{row: col}`.
- Display only (no answer): info (`value`), section, image (`src` local path or URL, `width`,`height`), chart (`type` bar|hbar|stack|line|pie, `data:[{label,value}]`), progress (`value` 0-1, `text`).

**Live panel**: `survey show spec.json` returns at once; set `"live":true` and rewrite the file to update (batch updates, a few per task at most).
