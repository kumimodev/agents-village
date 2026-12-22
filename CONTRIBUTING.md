# Contributing to Agents Village

Thank you for wanting to help. Agents Village is small on purpose: plain JavaScript, a canvas, Node's test runner, no build step and no dependencies. Please keep it that way.

## Get going

```sh
git clone https://github.com/kumimodev/agents-village
cd pet-village
npm run demo     # the village with made-up sessions, at http://localhost:4747
npm test         # everything should pass before and after your change
```

## Where things are

| Folder or file | What it does |
|---|---|
| `src/agent_village.js` | Decides what every villager is doing. Pure code: start here for behaviour changes. |
| `agents/claude_hooks.mjs` | Turns Claude Code, Codex, Gemini CLI, Antigravity, Qwen Code, Factory Droid, Copilot CLI and OpenCode hooks into village events. |
| `agents/usage.mjs` | Reads token usage and plan limits from local log files. |
| `agents/server.mjs` | The small local server on 127.0.0.1. |
| `agents/page/` | The village page. |
| `src/strip.js`, `src/village_art.js` | Draw the village. |

## Good first changes

- **Usage for another agent.** If it keeps token counts in local files, add one reader function to `agents/usage.mjs` and a test with a small sample file in `tests/usage.test.mjs`. Never keep prompt or answer text.
- **Live villagers for another agent.** If it has hooks, map them to the event types in `agents/claude_hooks.mjs`.
- **Translations** of the README.
- **Bug reports** with the output of `pet-village doctor`.

## Rules of the house

- **Privacy first.** The village never talks to the internet and hooks send only short labels. A change that needs a network call or an API key must be opt-in and explained in the README.
- **No new dependencies** and no build step.
- **Tests** for new behaviour, in `tests/`.
- **Art:** the villager characters and village art are all rights reserved (see [ART-LICENSE.md](ART-LICENSE.md)). Please don't add or change villager sprites in a pull request; open an issue with your idea instead.

By sending a pull request you agree that your code is released under the MIT license of this project.
