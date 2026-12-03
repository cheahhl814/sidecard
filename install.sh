#!/bin/sh
# Copy the mod, the survey command and the Claude Code skill into place. Run again after every change.
set -e
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p ~/.config/herdr-app/mods/survey ~/.local/bin ~/.claude/skills/survey
cp "$here"/mods/survey/* ~/.config/herdr-app/mods/survey/
cp "$here"/bin/survey ~/.local/bin/survey && chmod +x ~/.local/bin/survey
# the installed skill folder may be a symlink back to this repo; cp refuses to copy a file onto itself
[ "$here"/skill/SKILL.md -ef ~/.claude/skills/survey/SKILL.md ] || cp "$here"/skill/SKILL.md ~/.claude/skills/survey/SKILL.md
herdr-app check ~/.config/herdr-app/mods/survey
