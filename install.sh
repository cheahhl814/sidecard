#!/bin/sh
# Copy the mod, the survey command and the Claude Code skill into place. Run again after every change.
set -e
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p ~/.config/herdr-app/mods/survey ~/.local/bin ~/.claude/skills/survey
cp "$here"/mods/survey/* ~/.config/herdr-app/mods/survey/
cp "$here"/bin/survey ~/.local/bin/survey && chmod +x ~/.local/bin/survey
cp "$here"/skill/SKILL.md ~/.claude/skills/survey/SKILL.md
herdr-app check ~/.config/herdr-app/mods/survey
