# Changelog

## 0.10.0
- **Gemini CLI, Antigravity, Qwen Code, Factory Droid, Copilot CLI and OpenCode villagers:** `pet-village install --gemini` (hooks in `~/.gemini/settings.json`), `--antigravity` (`~/.gemini/config/hooks.json`, CLI and IDE), `--qwen` (`~/.qwen/settings.json`), `--droid` for Factory Droid (`~/.factory/settings.json`), `--copilot` (`~/.copilot/hooks/pet-village.json`, a file of its own) and `--opencode` (a plugin of its own in `~/.config/opencode/plugins`). Tested end to end with the real agents, offline against a small local stand-in for the model: Gemini CLI 0.74, Qwen Code 0.31, OpenCode 1.19, Copilot CLI 1.0.129, Codex 0.179 and Factory Droid 1.39 (Antigravity from its docs only).
- `install --all` connects every agent found on the computer; `uninstall --all` undoes it.
- The session cards, and the card that opens when you click a villager, name the agent it works for.
- **Usage panel and `pet-village usage` (`--json` for scripts):** plan limits (5-hour and weekly) and tokens per day and model for Claude Code, Codex, Gemini CLI, OpenCode, GitHub Copilot CLI, Qwen Code, Amp, Kimi CLI, Goose, Crush, OpenClaude, Grok Build, Factory Droid, Mistral Vibe, Zed, and the Cline, Roo Code and Kilo Code editor extensions (18 tools), read from local log files. A warning bar appears at 80%.
- The status line shows plan use all the time (`plan 5h 46% · wk 71%`), with ⚠ past 80%. `PET_VILLAGE_PLAN=warn` or `off` changes that.
- Each session's card shows how full its context window is.
- Idle Claude villagers look hungry while your plan is past 90%, until it resets.
- **Float:** keep the village in a small always-on-top window (Chrome, Edge).
- **`pet-village adopt <villager>`** picks a project's villager.
- **Share my week:** a picture of your week to post, now with your week's tokens.
- Chinese README.
- Festivals go by your own date.

## 0.9.0
- Claude Code status line that names the sessions waiting for you.
- Codex CLI support (`install --codex`).
- "Your turn" state, wait and work times, badges, sound, `today` and `doctor`.

## 0.8.0
- First version of the agent village: Claude Code sessions as villagers, the Village Times newspaper, levels.
