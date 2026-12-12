#!/bin/sh
# Copy the mod, the sidecard command and the Claude Code skill into place. Run again after every change.
set -e
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p ~/.config/herdr-app/mods/sidecard ~/.local/bin ~/.claude/skills/sidecard
cp "$here"/mods/sidecard/* ~/.config/herdr-app/mods/sidecard/
cp "$here"/bin/sidecard ~/.local/bin/sidecard && chmod +x ~/.local/bin/sidecard
# the installed skill folder may be a symlink back to this repo; cp refuses to copy a file onto itself
[ "$here"/skill/SKILL.md -ef ~/.claude/skills/sidecard/SKILL.md ] || cp "$here"/skill/SKILL.md ~/.claude/skills/sidecard/SKILL.md
herdr-app check ~/.config/herdr-app/mods/sidecard
