# Sidecard

Your agent asks its questions in a real form beside its terminal, with choices, dates, sliders and tables you can edit, instead of a wall of text. It can also show you live results as tables, charts and maps. Every card and answer is kept in a History panel, where any later agent can find it.

![Sidecard](preview.png)

## Add it to your Herdr

**Copying `mods/sidecard/` alone gives a mod that cannot load a card.** It also needs the `sidecard` command, which the agent runs and which holds the spec rules. For the agent adding it:

1. Read `mods/sidecard/`, `bin/sidecard`, `install.sh` and `skill/SKILL.md` first. Then tell the person that Sidecard:
   - runs programs: `~/.local/bin/sidecard` (Python 3, standard library only), `hc` and `herdr-app`;
   - reaches the network only for what a card asks for: an image URL, a YouTube thumbnail, or OpenStreetMap place names and map tiles;
   - copies the images a card names, and map tiles, to `~/.config/herdr-app/data/sidecard/`;
   - keeps every card, answer and note as plain text in `~/.local/share/sidecard/history/` until they delete it, unless the card says `"history": false`;
   - types into an agent's terminal when they press a button that says so.
2. Look for `~/.config/herdr-app/mods/sidecard`, `~/.local/bin/sidecard` and `~/.claude/skills/sidecard`. `install.sh` overwrites them. If one is there and is not an earlier copy of this mod, stop and ask.
3. Clone the repository to a folder the person will keep and run `./install.sh`. It copies the mod, the command and the Claude Code skill, then runs `herdr-app check`. No layout, key or setting changes.
4. For an agent other than Claude Code, put `skill/SKILL.md` where that agent reads skills. Without it the agent does not know when to use Sidecard.
5. Try it from an agent's terminal: `sidecard show examples/live.json`.
6. Optional, if the person wants History always at hand: add the panel to their layout as shown under [Built from](#built-from).

To update, pull and run `./install.sh` again. To remove it, delete the three paths in step 2; the history folder is the person's to keep or delete.

## What you see

Nothing is added to the window until an agent opens a card. There are four views, all in the theme's own colors and Noto Sans.

- **A form.** A pane to the right of the agent's terminal, or below a card already there, so the terminal keeps its width. A 42px header has an 8px dot, the title and, on the right, the page (`1 / 3`). Forms with several pages show them as tabs. Fields scroll in a column up to 820px wide, 16px apart. Below are **Submit** (filled with the accent color) and **Cancel**, or the card's own buttons; **‹ Back** and **Next ›** on forms with pages.
- **Fields.** Radio and checkbox rows with a description and a green "★ recommended"; dropdown, ranking, image choices, text, number, rating stars, scale, slider, calendar (one day or a range), time, a grid, an editable table, and a map that takes pins. For showing: Markdown text, colored callouts, sections, images, a video thumbnail, six chart types, progress, sortable tables with bars and sparklines, metrics, steps and highlighted code. "+ Add a note" opens a text box under a question that allows it.
- **A live card.** The same pane with a green dot and "live" in the header. It redraws when the agent rewrites its file, and its buttons message the agent.
- **History.** A search box, **All** and **Not answered (n)** filters, then cards under day headings, newest first. Each row has the title, a colored badge (waiting for you, never answered, answered, cancelled, shown), the time, project and agent, and the start of the answers. ✕ deletes.

There is also a small dialog, 460px wide and 60% of the window high, for commenting on text selected in an agent's terminal.

## How it behaves

- **Asking.** The agent runs `sidecard ask spec.json`, which waits. Submit checks the answers first: each field shows its own problem and the pane jumps to the first one. Then the answer is saved, the command prints it as JSON, the header says "Sent" and the pane closes itself.
- **The agent stopped waiting.** If nothing has read the answer after 3 seconds, the form stays open, says the agent has not seen it, and offers **Send to <agent> in <space>**.
- **Cancel** returns `cancelled: true`, which tells the agent not to go on.
- **Drafts.** An unfinished form is saved every 1.5 seconds, so its answers come back after a reload.
- **Live cards** check their file every 1.5 seconds. A broken rewrite keeps the last good card and shows the error. A button is typed into the agent's terminal as a message, with the card's answers if it has any. Hovering shows the exact message when it differs from the label.
- **History.** Clicking a card opens it beside the agent in the focused pane, or goes to it if it is already open there. A form still being waited for comes back as itself; any other opens with its answers and can be sent to that agent. ✕ asks "Delete?" first, and is missing while an agent waits. The list follows the folder and rechecks every 20 seconds while its window is visible. It draws 30 rows, then **Show more**.
- **Comment on selection**, in the command palette, quotes the text selected in an agent's terminal, takes a note and sends both to that agent.
- Everything clickable can be reached with Tab and has a visible focus ring and a name for screen readers.
- It does not show agent status (working, blocked, done, idle) and binds no keys. Only switches (150 ms) and progress bars (300 ms) move.

## Built from

**No layout.** `mod.json` has `"place": "none"`, a 460px dialog overlay, and two palette entries: "Comment on selection" (`mod.open`) and "Sidecard history" (`tab.new` with `props: { "history": true }`).

To dock History in a layout, add a block with this content:

```json
{ "mod": "sidecard", "props": { "history": true } }
```

With the `tabs-dock` bar, add this to `panels` in `dock/panels.json` instead:

```json
{ "id": "dock-sidecard", "label": "History", "icon": "mods/sidecard/history.svg", "mod": "sidecard", "props": { "history": true } }
```

**The mod**, `mods/sidecard/`:

| File | Holds |
|:--|:--|
| `main.js` | The form, the live card and a reopened card |
| `history.js`, `history.svg` | The History panel and its icon |
| `comment.js` | Comment on selection, and `tellAgent`, the only code that types into a terminal |
| `charts.js` | Charts and sparklines |
| `logic.js` | Checks, number formats, sorting, readable colors; no interface code, so Node can test it |
| `safe.js` | Makes Markdown from a card harmless |

Its props are `spec` (path of the card), `show` (live), `terminal` (the agent to message), `saved` (its copy in the history), `past` (`"ask"` or `"show"` when reopened) and `history`. With none of them it is the comment dialog.

**The command**, `bin/sidecard`, one Python file: `ask`, `show`, `check`, `history`, `get`, `open` and `forget` for agents; `load`, `asset`, `geo` and `tiles` for the mod. It is the only copy of the spec rules: the mod runs `sidecard load` and draws what it prints. It opens panes with `herdr-app do pane.split --mod sidecard --props …`, next to the pane that shows `$HC_TERMINAL_ID`.

**A card in the history** is a private folder (mode 0700) named `YYYYMMDD-HHMMSS-xxxx`, holding `meta.json`, `spec.json` and, once answered, `spec.json.result.json`. While a form is open it also has a draft and `spec.json.pane`. The command deletes both once it has read the answer, which is how the form knows it arrived.

**From Herdr:** `exec`, `hc`, `run` (`pane.close`), `readTextFile`, `writeTextFile`, `watchFolder`, `agents`, `terminals`, `terminalRows`, `focused`, `theme`, `settings`, `props`, `home`, `window`, `checking`, `closeOverlay`; `cx.open_url` and `cx.write_to_clipboard`. Controls come from `gpui-base`. The field reference is `skill/SKILL.md`, and `examples/` has a spec for most kinds.

## Watch out

- **Keep the name `sidecard`.** The command opens the mod by that name, and images load from `data/sidecard/`. A renamed copy needs both changed.
- **The mod looks for the command at `~/.local/bin/sidecard` only.** Agents also need that folder on their `PATH`.
- **A waiting form blocks its command.** Agents should run `sidecard ask` in the background, because many cut a command off after a few minutes.
- **A card is not trusted.** Its Markdown is made harmless, only real image files up to 20 MB are copied, a live card's file must be one that only the person can write, and control characters are removed before anything is typed into a terminal. Keep all four. Send only to a running agent: in a plain shell the text would run as a command.
- **Never close "the focused pane".** Close the card's own pane by its id, or a terminal may be closed instead.
- Create calendars and text inputs when the form is built, not while drawing: they throw during a render.
- A `Button` has a tight line height that clips letters. Set `line_height("18px")` on its content; a bare number is a multiplier.
- A redraw of the mod redraws the whole window, so redraw only when something changed.
- Clear a map drag on mouse-up over the map, not on the window's mouse-up, or clicking never drops a pin.
- With three or more cards open beside one terminal, each gets short.
- Maps use OpenStreetMap's public servers: light use only.
- Limits: 8 chart series, 25 table rows per page unless the card sets another number, 4,000 characters quoted from a selection, the newest 200 cards in one History list (search finds older ones).
- Built and used on Linux with Herdr 0.1.21. macOS, Windows and agents on another machine have not been tried. The command and the app must be on the same computer.

## Done when

- `herdr-app check` passes on the installed mod, and `python3 test_sidecard.py`, `node test_logic.mjs` and `node test_safe.mjs` pass in the repository.
- `sidecard ask examples/basic.json` in an agent's terminal opens a form beside it; Submit prints the answers as JSON, exits 0 and closes only that pane.
- The same with `--timeout 5`, submitted after the 5 seconds, leaves the form open with the "had stopped waiting" message and a **Send to** button.
- Cancel prints `"cancelled": true`.
- `sidecard show examples/live.json` returns at once, and a click on **Apply the fix** arrives in the agent's terminal as a message.
- A spec with a misspelled key is refused with exit code 2 and says what to change.
- **Sidecard history** in the command palette lists those cards; clicking one opens it with its answers.
