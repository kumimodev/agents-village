<div align="center">

# Agents Village

**Your coding agents as villagers in a pixel village. When a session needs you, its villager waves.**

[![Code: MIT](https://img.shields.io/badge/code-MIT-d9a441?style=flat-square)](LICENSE)
[![Node 18.17+](https://img.shields.io/badge/node-18.17%2B-5b4630?style=flat-square)](#set-up-in-30-seconds)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-4fc36b?style=flat-square)](package.json)
[![Works offline](https://img.shields.io/badge/internet-not%20needed-2f7a43?style=flat-square)](#privacy)
<br>
[![Claude Code](https://img.shields.io/badge/Claude%20Code-supported-f4d284?style=flat-square)](#supported-agents)
[![Codex](https://img.shields.io/badge/Codex-supported-f4d284?style=flat-square)](#supported-agents)
[![Gemini CLI](https://img.shields.io/badge/Gemini%20CLI-supported-f4d284?style=flat-square)](#supported-agents)
[![Antigravity](https://img.shields.io/badge/Antigravity-supported-f4d284?style=flat-square)](#supported-agents)
[![OpenCode](https://img.shields.io/badge/OpenCode-supported-f4d284?style=flat-square)](#supported-agents)
[![Copilot CLI](https://img.shields.io/badge/Copilot%20CLI-supported-f4d284?style=flat-square)](#supported-agents)
[![Qwen Code](https://img.shields.io/badge/Qwen%20Code-supported-f4d284?style=flat-square)](#supported-agents)
[![Cline · Roo · Kilo](https://img.shields.io/badge/Cline%20·%20Roo%20·%20Kilo-usage-f4d284?style=flat-square)](#supported-agents)
[![+ 9 more](https://img.shields.io/badge/%2B%209%20more-usage-f4d284?style=flat-square)](#supported-agents)

English | [简体中文](README.zh-CN.md)

<img src="docs/village.gif" alt="Villagers walking, working and asking for help in the village" width="100%">

**[▶ Live demo in your browser](https://kumimodev.github.io/agents-village/)** · [Set up](#set-up-in-30-seconds) · [Features](#features) · [Usage and plan limits](#how-much-have-i-used) · [How it works](#how-it-works) · [FAQ](#faq)

</div>

---

Running three Claude Code or Codex sessions at once? One of them is probably sitting on a permission prompt right now, and you won't notice for twenty minutes.

**Agents Village** turns every session into a villager. Working villagers carry a speech bubble with what they are doing. A villager that needs you jumps with a red sign. A finished one is happy and says "your turn". You can tell who needs you at a glance, without flicking through terminals.

## Set up in 30 seconds

```sh
npx github:kumimodev/agents-village demo      # look around first, with made-up sessions
npx github:kumimodev/agents-village install   # connect Claude Code (keeps your own hooks, makes a backup)
npx github:kumimodev/agents-village           # open the village
```

That's all: no account, no API key, nothing else to install. Sessions you start from now on wake up a villager. `uninstall` takes everything out again.

Using more than one agent? `install --all` connects every one it finds on your computer (Claude Code, Codex, Gemini CLI, Antigravity, Qwen Code, Droid, Copilot CLI, OpenCode), each with its own backup, and `uninstall --all` takes them all out.

<details>
<summary>Prefer a Claude Code plugin? Or a global command?</summary>

```sh
claude plugin marketplace add kumimodev/agents-village
claude plugin install pet-village@pet-village
```

Use the plugin or `install`, not both. To type `pet-village` instead of `npx github:kumimodev/agents-village`, run `npm i -g github:kumimodev/agents-village` once.

</details>

## Features

<table>
<tr>
<td width="50%" valign="top">

### 🙋 Know who needs you
A permission prompt or a question makes the villager jump with a red **NEEDS YOU!** sign. Optional chime, browser notification and a hungry-villager browser tab. The page counts how fast you answered.

</td>
<td width="50%" valign="top">

### ✅ Know whose turn it is
A finished session shows **your turn** until you write to it again. Each card shows how long it has been waiting and how full its context window is.

</td>
</tr>
<tr>
<td valign="top">

### 📊 See your usage and plan limits
Tokens per day and model, plus your 5-hour and weekly plan %, for Claude Code, Codex, Gemini CLI, OpenCode, Copilot CLI, Qwen Code, Amp, Kimi CLI, Goose, Crush, OpenClaude, Grok Build, Factory Droid, Mistral Vibe, Zed, Cline, Roo Code and Kilo Code (18 tools). Counted from their own log files, offline. A warning appears at 80%.

<img src="docs/usage.png" alt="Usage panel: plan limits and tokens per day for Claude Code, Codex, Amp, Kimi CLI, Goose and Zed" width="100%">

</td>
<td valign="top">

### 💻 Right in your terminal
An optional Claude Code status line tells the session you're typing in about all the others, and `pet-village usage` prints your limits.

<img src="docs/terminal.png" alt="Terminal with pet-village usage and the status line" width="100%">

</td>
</tr>
<tr>
<td valign="top">

### 🪟 Float it on top
One click puts the village in a small always-on-top window next to your editor, like a desktop pet (Chrome, Edge).

### 🏆 Levels, badges and a newspaper
Villagers level up with every finished task and earn badges like Night owl, Marathon and Quick reply. **The Village Times** sums up your week.

</td>
<td valign="top">

### 📸 Share your week
Turn your week into a picture you can post.

<img src="docs/share.png" alt="A 'My week in Agents Village' share card" width="100%">

</td>
</tr>
</table>

Each project keeps its own villager, so you learn who is who (`pet-village adopt bram` picks one). Villagers visit each other, warm up at the campfire and like to be clicked. The village follows your clock and dresses up for Christmas, Lunar New Year, Mid-Autumn and Halloween.

![The village page with sessions, log and newspaper](docs/page.png)

### What the villagers tell you

| In the village | What it means |
|---|---|
| Speech bubble: `EDIT CART.TS` | What the session is doing now |
| Villager jumps with red signs: `NEEDS YOU!` | A permission prompt or a question is waiting |
| Happy villager, sparkles | It just finished a task. Its card turns green: your turn |
| Asleep | No open session |
| Number on the name board | The villager's level. Every finished task counts |
| ★3 next to a name | Badges. Point at the star to see them |

There are eight villagers. If you open more sessions than that, the extra ones wait for a free villager.

## Supported agents

| Agent | Live villagers | Tokens | Plan limits | Set up |
|---|:-:|:-:|:-:|---|
| **Claude Code** | ✅ | ✅ | ✅ via the status line | `pet-village install --statusline` |
| **Codex CLI** | ✅ | ✅ | ✅ | `pet-village install --codex` |
| **Gemini CLI** | ✅ | ✅ | | `pet-village install --gemini` |
| **Antigravity** (CLI and IDE) | ✅ (no "Allow?" signal) | | | `pet-village install --antigravity` |
| **OpenCode** | ✅ | ✅ (database needs Node 22.5+) | | `pet-village install --opencode` |
| **GitHub Copilot CLI** | ✅ | ✅ when a session ends | | `pet-village install --copilot` |
| **Qwen Code** | ✅ | ✅ | | `pet-village install --qwen` |
| **Factory Droid** | ✅ | ✅ per session | | `pet-village install --droid` |
| **Cline, Roo Code, Kilo Code** | | ✅ | | nothing: read from the extension's folder in VS Code, Cursor, Windsurf or VSCodium |
| **Amp, Kimi CLI, OpenClaude** | via `run` / `send` | ✅ | | nothing: read from their log folders |
| **Goose, Crush** | via `run` / `send` | ✅ | | nothing: read from their databases (Node 22.5+); Crush counts each session on the day it was last used |
| **Grok Build** | via `run` / `send` | ✅ | | nothing: read from `~/.grok` |
| **Mistral Vibe, Zed** | via `run` / `send` | ✅ per session | | nothing: they keep one total per session (Zed: per thread, Node 22.15+), counted on the day it was last used |
| **Any command or script** | ✅ | | | `pet-village run -- npm test` |

**Tested how:** Claude Code (2.1.353), Gemini CLI (0.74.1), Qwen Code (0.31.0), OpenCode (1.19.6), Copilot CLI (1.0.129), Codex (0.179.0) and Factory Droid (1.39.0) were run end to end, start to finish (the last five offline, against a small local stand-in for the model). Antigravity, Amp, Kimi CLI, Goose, Crush, OpenClaude, Grok Build, Mistral Vibe, Zed and the Cline family follow their documentation or published log readers, with tests for each format. If something looks off with your version, [open an issue](../../issues) and include `pet-village doctor`.

Want your agent on this list? Its hooks would go next to `agents/claude_hooks.mjs`, and its usage reader into `agents/usage.mjs`. [Ideas and pull requests are welcome.](#contributing)

## How much have I used?

Open the **Usage** panel on the page, or type `pet-village usage`.

- **Plan limits:** Claude Code passes them to the Agents Village status line, so run `install --statusline` once. Codex writes them in its own logs. The status line shows them too (`plan 5h 46% · wk 71%`), with ⚠ past 80%.
- **Tokens:** counted from the agents' own log files for the last 7 days, by model, on your computer. Nothing is uploaded and no key is needed. Cache reads and writes are included.
- **Context:** each session's card shows how full its context window is.
- **Hungry villagers:** when your Claude plan passes 90%, idle Claude villagers look hungry until it resets. Their card says when.

## In every terminal

```sh
pet-village install --statusline
```

This adds a Claude Code status line, so the session you are typing in tells you about the others:

```
🐾 Bram Lv 1 · Mira needs you in weather-api · Lulu is done in blog · plan 5h 46% · wk 71%
```

The plan part shows how much of your Claude plan's 5-hour and weekly limits you've used, with ⚠ in front past 80%. Set `PET_VILLAGE_PLAN=warn` to see it only past 80%, or `PET_VILLAGE_PLAN=off` to hide it.

If you already have a status line, it stays and `install` tells you how to add ours. The line is empty while the village is closed. Using the plugin instead of `install`? Set your status line command to `node <plugin folder>/agents/pet-village-statusline.mjs`.

## Not only Claude Code

### Codex CLI

```sh
pet-village install --codex
```

This adds the same hooks to `~/.codex/hooks.json` (or `$CODEX_HOME`). Codex asks you to trust new hooks once: start `codex`, type `/hooks` and trust the Agents Village ones. `uninstall --codex` takes them out.

### Gemini CLI

```sh
pet-village install --gemini
```

This adds hooks to `~/.gemini/settings.json` (or `$GEMINI_CLI_HOME/.gemini`), next to any you already have. Type `/hooks` in `gemini` to see them. `uninstall --gemini` takes them out.

### Antigravity

```sh
pet-village install --antigravity
```

This adds one group named `pet-village` to `~/.gemini/config/hooks.json`, which the Antigravity CLI and IDE share. Antigravity has no hook for permission prompts, so its villagers show questions but not "Allow?". `uninstall --antigravity` takes the group out.

### Qwen Code

```sh
pet-village install --qwen
```

This adds hooks to `~/.qwen/settings.json`, next to any you already have. Qwen Code uses the same hook events as Claude Code, so its villagers also show "Allow?" when it waits for your OK. `uninstall --qwen` takes them out.

### Factory Droid

```sh
pet-village install --droid
```

This adds hooks to `~/.factory/settings.json`, next to any you already have. Droid uses Claude Code's hook events too, so its villagers show "Allow?" when it waits for your OK. If your own `~/.factory/hooks.json` sets the same events, Droid uses those instead, and `install` tells you. Droid waits for its hooks; ours normally take a few hundredths of a second, and never more than 0.6 s even if the village is stuck. `uninstall --droid` takes them out.

### GitHub Copilot CLI

```sh
pet-village install --copilot
```

This writes a hooks file of its own, `~/.copilot/hooks/pet-village.json`, so your other hook files are never touched. Its villagers show "Allow?" when Copilot asks for permission. The hook prints nothing, so Copilot's own approval works as always. `uninstall --copilot` deletes the file.

### OpenCode

```sh
pet-village install --opencode
```

This adds a small plugin of its own, `~/.config/opencode/plugins/pet-village.js`. It sends what your sessions are doing without waiting for an answer, so OpenCode never slows down, and its villagers show "Allow?" when OpenCode asks for permission. `uninstall --opencode` deletes the file.

### Any command or tool

A villager can work while any command runs. It looks happy when the command succeeds and sick when it fails. The exit code is passed on, and the command still runs when the village is closed.

```sh
pet-village run -- npm test
```

Report from your own agent or script:

```sh
pet-village send prompt   --agent codex --project shop
pet-village send activity --agent codex --project shop --label "Edit cart.ts"
pet-village send needs    --agent codex --project shop --label "Pick a color"
pet-village send done     --agent codex --project shop
```

Or send JSON to `POST http://localhost:4747/api/event` with `type`, `session`, `agent`, `project` and `label`.

### Sessions on another computer

Working on a server over SSH? Bring its sessions home through the SSH connection:

```sh
ssh -R 4747:127.0.0.1:4747 you@devbox      # from the computer with the village
pet-village install                        # once, on devbox
```

Nothing is opened to the network: the village still only listens on `127.0.0.1`.

## All commands

| Command | What it does |
|---|---|
| `pet-village` | Open the village |
| `pet-village demo` | Look around with made-up sessions |
| `pet-village install` / `uninstall` | Connect or disconnect Claude Code (`--statusline`), Codex (`--codex`), Gemini CLI (`--gemini`), Antigravity (`--antigravity`), Qwen Code (`--qwen`), Factory Droid (`--droid`), Copilot CLI (`--copilot`) or OpenCode (`--opencode`) |
| `pet-village usage` | Plan limits and tokens for every agent |
| `pet-village status` | Who is doing what, as text |
| `pet-village today` | Your day in a few lines |
| `pet-village adopt <villager>` | Pick this project's villager |
| `pet-village run -- <command>` | A villager works while the command runs |
| `pet-village send <type>` | Report from your own script |
| `pet-village doctor` | Check that everything is connected |

## How it works

<p align="center"><img src="docs/how-it-works.png" width="880" alt="How it works: hooks in your agents, the Claude Code status line and the agents' own log files send short notes (like Edit cart.ts, plan 42%, token counts) to the Agents Village on 127.0.0.1:4747, which shows them on the village page, the Float window and in your terminal. All on your own computer, no internet, no keys."></p>

A tiny Node program listens on your own computer. Hooks tell it what each session is doing, in a few words. The page draws the village on a canvas. There is no build step, no framework and no dependency.

## Privacy

- The village listens only on your own computer (`127.0.0.1`) and makes no internet requests.
- The hook sends a short label such as `Edit cart.ts` or `Run npm`. Prompts, answers, code, full paths and command arguments are never sent.
- The Usage panel reads only the token numbers and model names in the agents' log files. It keeps no prompt or answer text.
- Villagers, levels, recent project names and the last plan limits are stored in `~/.pet-village`. Delete that folder to start over.

## FAQ

**Does it use up my tokens?** No. Hooks are tiny local programs; nothing asks a model anything.

**Does it slow my agent down?** Each hook finishes in a few hundredths of a second. If the village is closed, hooks just exit.

**Can it approve things for me?** No, never. The village only listens. When an agent asks "Allow?", the villager shows the sign and you answer in the agent as usual.

**Windows, macOS, Linux?** All three. The tests run on each of them.

**Can I use the villagers in my own project?** No, sorry. The code is MIT, but the villager characters and the village art are all rights reserved (see [ART-LICENSE.md](ART-LICENSE.md)). Please draw your own characters.

**Something looks wrong.** Run `pet-village doctor`, then [open an issue](../../issues/new/choose) with what it prints.

## Limits

- Tested with Claude Code 2.1.353 on Linux. The test workflow also covers macOS and Windows.
- If you press Esc on an older Claude Code version, the villager may look busy for up to 12 minutes, because those versions do not report it.
- Antigravity follows its documentation and is tested with sample messages, not yet with the real app. Reports are welcome.

## Contributing

There is no build step and there are no dependencies: plain JavaScript, a canvas and Node's test runner.

```sh
npm run demo   # try your change with made-up sessions
npm test
```

- `src/agent_village.js` decides what every villager is doing. It is pure code and easy to test.
- `agents/claude_hooks.mjs` turns Claude Code hooks into village events. Support for another agent would go next to it.
- `agents/usage.mjs` reads usage from local log files. A new provider is one function and a test.

## License

The code is MIT licensed. The villager characters and the village artwork are **not**: they are all rights reserved (see [ART-LICENSE.md](ART-LICENSE.md)). If you build something new from the code, please draw your own characters.

<div align="center">

**If the villagers made you smile, a ⭐ helps other people find them.**

Made by [kumimo.dev](https://kumimo.dev/?ref=agents-village)

</div>
