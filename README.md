# sidecard

[![Type](https://img.shields.io/badge/type-Herdr%20mod-blueviolet)](#-installation)
[![Interface](https://img.shields.io/badge/interface-CLI-blue)](#-usage)
[![License](https://img.shields.io/badge/license-MIT-green)](#license)

A side pane for coding agents in [Herdr](https://herdr.app), for asking questions and for explaining results with tables, charts and diagrams. To ask, the agent writes a small JSON spec and runs `sidecard ask spec.json`. A native form opens beside its terminal, the person fills it in, and the answers come back as JSON on stdout — a blocking ask-user built from one Herdr mod and one script, with no MCP server.

![A deployment form: a choice with a recommended option, a calendar and a switch](docs/img/form.png)

```text
agent -> sidecard ask spec.json -> Herdr mod pane (pages, calendar, rating, charts...) -> spec.json.result.json -> stdout
```

## Contents

- [Installation](#-installation)
- [Usage](#-usage)
- [How it works](#-how-it-works)
- [Field kinds](#-field-kinds)
- [History](#-history)
- [Comment on selection](#-comment-on-selection)
- [Repository layout](#-repository-layout)
- [Hard guarantees](#-hard-guarantees)
- [Known limits](#-known-limits)
- [Provenance](#provenance)

## 🚀 Installation

This is an **agent-facing tool**, not a user-facing library. The recommended install path is to let your AI agent set it up.

**Option A — give your agent this prompt (recommended):**

```text
Install the sidecard mod from this repository: clone it, run ./install.sh,
and confirm `herdr-app check` passes. Then read skill/SKILL.md to learn
when to choose sidecard over your built-in ask-user prompt.
```

**Option B — manual install:**

```bash
git clone https://github.com/cheahhl814/sidecard.git
cd sidecard
./install.sh
```

> [!TIP]
> `./install.sh` copies the three pieces into place — the Herdr mod, the `sidecard` CLI, and the agent skill — and runs `herdr-app check` to verify. The repo is the source of truth: edit here, then re-run it. Requires the Herdr desktop app and `python3`.

## 💡 Usage

The agent chooses between its built-in ask-user and this pane by the shape of the question:

```text
"Ask me these five deployment questions at once, with hints"
"Show me a date/time picker instead of asking me to type a timestamp"
"Put a chart of the options next to the question"
"Open a live status panel for this long build and keep it updated"
```

For one plain multiple-choice question or a permission prompt, the agent should use its built-in ask-user instead — sidecard is for 2+ questions (including ones the agent would otherwise type in chat), any non-choice field, content shown beside the controls, multi-tab questionnaires, or live status panels.

<img src="docs/img/live.png" width="560" alt="A live card with three metrics, a sortable services table with bars and sparklines, a suggested code fix, and buttons that message the agent">

### CLI

| Command | Behaviour | Exit codes |
|:--------|:----------|:-----------|
| `sidecard ask SPEC [--timeout S]` | Copy the spec into a private (0700) history folder, open the pane on that copy, wait (no limit unless `--timeout`; run it in the background from an agent), print `{action, cancelled, data}`, plus `notes` if any were written | 0 answered · 2 bad spec · 3 timed out, only with `--timeout` (pane stays open; the JSON names `result_file`) · 4 could not open |
| `sidecard show SPEC` | Open a live card on SPEC itself and return immediately; rewrite the spec to update it. Its `actions`, if any, are typed into the agent's terminal when clicked | 0 opened · 2 bad spec · 4 could not open |
| `sidecard history [WORDS]` | List past cards as JSON, newest first; with words, only the cards containing all of them | 0 |
| `sidecard get ID` | Print one past card: its spec, answers and notes | 0 · 2 no such card |
| `sidecard open ID` | Reopen a past card beside this terminal with its answers filled in; the person can send it to this agent | 0 opened · 2 no such card · 4 could not open |
| `sidecard forget ID` | Delete a past card for good (refused while an agent waits for it) | 0 · 2 |
| `sidecard check SPEC` | Check a spec, for use after rewriting a live card | 0 fine · 2 bad spec |

Both commands accept the specs in [`examples/`](examples/): start with `sidecard ask examples/tour.json`, or `sidecard show examples/show.json`; `sidecard ask examples/decide.json` (run from the repository root) shows images, image choices and custom buttons. `examples/charts.json`, `live.json` (with `show`) and `review.json` show the charts, a live card with buttons, and an editable table. Tests: `python3 test_sidecard.py`, `node test_logic.mjs`, `node test_safe.mjs`.

## 🧭 How it works

1. The agent writes a JSON spec (`fields` for one form, or `pages` for Back/Next tabs) and runs `sidecard ask spec.json`.
2. The CLI copies the spec into a private folder in the history and tells the Herdr mod to open a pane on that copy.
3. The person fills the form and clicks Submit (or Cancel); the mod writes `spec.json.result.json` next to the private copy and, once the CLI has read it, closes its own pane. If the agent had stopped waiting, the form says so and offers to send the answer as a message instead. Until then a draft is kept there too, so a reload of the mod loses nothing.
4. The CLI reads the result — only if it is a regular file owned by the caller — and prints it to stdout.

Image `src` values (local paths or URLs) are copied to `~/.config/herdr-app/data/sidecard/` and the spec is rewritten to point there.

## 📋 Field kinds

All fields take `id`, `label`, and optional `hint`, `required`, `default`, and `showIf` conditions; `note: true` puts an "Add a note" link under any question, and what the person writes comes back in `notes`, keyed by field id; `pages` gives multi-tab forms with Back/Next.

| Group | Kinds |
|:------|:------|
| Choices | `choice`, `multi`, `dropdown`, `ranking`, `image_choice` (`multi` to pick several) (each with an optional "Other…" override) |
| Text and numbers | `text`, `textarea`, `number`, `checkbox`, `rating`, `scale`, `slider`; `text` and `textarea` take `rules` (`email`, `url`, `minLength`, `maxLength`, `pattern`, `message`) |
| Dates and times | `date` (`range` for a start and an end), `time` (12/24-hour display, `minuteStep`; answers are always 24-hour `HH:MM`), `datetime` |
| Grid | `grid` (one choice per row) |
| Editable table | `edit_table`: text, number, date, select, url and checkbox columns; `addRows` to add and delete rows |
| Display only | `info`, `section`, `image`, `video` (YouTube thumbnail; Play opens it in your browser), `chart` (bar, hbar, line, area, pie, stack; up to 8 series, stacked, target lines, axis labels), `progress`, `table` (sort, search, totals, pages; bar, delta and sparkline columns), `metric` (number format, change from a previous value, sparkline), `steps`, `code` (highlighting with `language`, and Copy); their text can be selected and copied. Text in `info`, `description`, `hint`, table cells and steps takes markdown (`#` headers, `**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, links, lists, quotes) and `++underline++`. Any field takes `align` (`left`, `center`, `right`); image, video, chart and map default to `center`. Any field with a `label` takes `collapsible: true` to fold under its title (`collapsed: true` starts it shut). A `checkbox` takes `style: "switch"` for a toggle switch. Pages show as tabs. `info` takes `tone` (`info`, `success`, `warning`, `danger`, `note`) for a tinted callout; `section` and `progress` take it for their colour. Table cells that are exactly a status word (ok, pass, done, running, pending, warn, failed, error…) show as coloured badges |
| Map | `map` (OpenStreetMap, no key): `center` and/or `markers` (addresses or `lat,lng`), `zoom`, `width`, `height`. Drag to pan, scroll or `+`/`−` to zoom, click to drop a pin. In `ask` the answer is `[{lat, lng}, ...]` (your markers plus the person's pins); there is an "Open in OpenStreetMap" button |
| Layout | `row` (side by side), `card` (bordered group); both hold `fields` and nest |

<p>
  <img src="docs/img/charts.png" align="top" width="49%" alt="A line chart with a target line, and a grouped bar chart">
  <img src="docs/img/review.png" align="top" width="49%" alt="An editable table with checkboxes, text, number, plan and date columns, above a date range picker">
</p>

A top-level `actions` list (`[{id, label, primary}]`) replaces the Submit/Cancel buttons; the clicked id comes back as `action`. On a `show` card each button is sent to the agent as a message (`message`, or the label).

**Diagrams** are images: the agent skill describes drawing them with [design-pack](https://github.com/cheahhl814/design-pack)'s SVG library (optional, not installed by `install.sh`) and showing the PNG in an `image` field.

## 🕘 History

Every card is kept in `~/.local/share/sidecard/history/`, one private folder each, until you delete it: the questions, your answers and notes, and for a live card its latest content. Any later session, and any agent that can run `sidecard`, can list, read and reopen them. Put `"history": false` in a spec to keep that card out.

<img src="docs/img/history.png" width="560" alt="A past form reopened with its answers and note, beside the History panel listing cards by day with their status">

The **History panel** lists them with a search box. Click a card to reopen it beside the focused agent, or to go to it if it is already open there:

- **An agent is still waiting:** the form itself comes back, even if its pane was closed, and the answer goes to that agent.
- **Any other form:** it opens with your answers filled in. Read it, or change them and press **Send to …** to give it to the agent you opened it beside. Earlier answers are kept with the card.
- **A live card:** it opens as it last looked, and its buttons message the agent you opened it beside.

Open the panel in a tab with **Sidecard history** in the command palette. To dock it in a layout that has the `tabs-dock` bar, add this to `panels` in `~/.config/herdr-app/dock/panels.json`:

```json
{ "id": "dock-sidecard", "label": "History", "icon": "mods/sidecard/history.svg", "mod": "sidecard", "props": { "history": true } }
```

In any other layout, add a block with `"content": { "mod": "sidecard", "props": { "history": true } }`.

## 💬 Comment on selection

Select text in an agent's terminal, open the command palette, run **Comment on selection**, write a note and send it. The agent receives the quoted text and your note as a message (`hc send`). The row and card layouts, the `metric`/`steps`/`table`/`code` kinds and this feature borrow ideas from [herdr-huddle](https://github.com/jotafurtado/herdr-huddle) by Jota Furtado (MIT).

[`skill/SKILL.md`](skill/SKILL.md) is the full field reference and the routing rules agents follow.

## 📁 Repository layout

```text
sidecard/
├── mods/sidecard/        # The Herdr mod: main.js (view), charts.js, logic.js (no GUI), safe.js (markdown), comment.js, history.js (the panel), mod.json
├── bin/sidecard          # The CLI (ask, show, check, history, get, open, forget) and the only copy of the spec rules
├── skill/SKILL.md      # Agent skill: routing rules + full field reference
├── examples/           # Ready-to-run specs (basic, tour, show, decide, charts, live, review, …)
├── docs/img/           # Screenshots for this README (sample data)
├── test_sidecard.py      # Spec validation check (also test_logic.mjs, test_safe.mjs)
├── install.sh          # Deploys mod + CLI + skill, runs herdr-app check
└── README.md           # This file
```

## 🔒 Hard guarantees

- **No MCP server** — the pane is driven by a plain CLI call, so the Bash result acts as a blocking ask-user in any harness that can run a command.
- **Private result path** — `sidecard ask` works inside a 0700 folder, and reads the result only if it is a regular file owned by the caller (no symlink following).
- **Explicit exit contract** — answered / bad spec / timed out / could not open are distinguishable without parsing prose; a timeout leaves the pane open and names the `result_file`.
- **Cancelled means stop** — the result JSON carries `action` and `cancelled` so the agent never proceeds on a dismissed form.
- **Show never blocks** — `sidecard show` returns at once; a click on one of its buttons arrives as a message.
- **Only its own pane** — a card opens beside the agent's terminal, or below a card already there so the terminal keeps its width, and closes by its own id, whatever has the focus.
- **Strict specs** — unknown keys, wrong types and conditions that could never show are refused with the fix, not drawn wrongly.
- **Messages only reach agents** — a comment or a button is sent only if a running agent owns that terminal, so it cannot run as a shell command.

## ⚠️ Known limits

- Maps fetch tiles and geocode place names from OpenStreetMap's public servers (Nominatim, tile.openstreetmap.org): light use only, and they need network access.
- Outside a Herdr terminal (no `HC_TERMINAL_ID`) the card opens beside the focused pane, and a live card's buttons have no agent to reach.
- Long tables are paged rather than scrolled, because rows wrap to different heights.
- Answers typed into a `show` card are not kept as a draft; they are kept in the history once a button sends them.
- History is plain text on your disk, readable by any program running as you.
- `main.js` changes reload every open copy of the mod, including a pane someone is filling in; a form's answers come back from its draft.

## Provenance

README structured after the [skill-forge](https://github.com/cheahhl814/skill-forge) README standard (tool profile). Not built with skill-forge — this is a Herdr mod, not an agent skill built by that pipeline; the skill at [`skill/SKILL.md`](skill/SKILL.md) is hand-written.

## License

Released under the MIT License — see the license file in this repository for details.
