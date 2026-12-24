<div align="center">

# Agents Village 村民村

**把你的 AI 编程会话变成像素村庄里的村民。哪个会话在等你，它的村民就会挥手。**

[![代码: MIT](https://img.shields.io/badge/代码-MIT-d9a441?style=flat-square)](LICENSE)
[![Node 18.17+](https://img.shields.io/badge/node-18.17%2B-5b4630?style=flat-square)](#安装)
[![零依赖](https://img.shields.io/badge/依赖-0-4fc36b?style=flat-square)](package.json)
[![无需联网](https://img.shields.io/badge/联网-不需要-2f7a43?style=flat-square)](#隐私)
<br>
[![Claude Code](https://img.shields.io/badge/Claude%20Code-支持-f4d284?style=flat-square)](#支持的工具)
[![Codex](https://img.shields.io/badge/Codex-支持-f4d284?style=flat-square)](#支持的工具)
[![Gemini CLI](https://img.shields.io/badge/Gemini%20CLI-支持-f4d284?style=flat-square)](#支持的工具)
[![Antigravity](https://img.shields.io/badge/Antigravity-支持-f4d284?style=flat-square)](#支持的工具)
[![OpenCode](https://img.shields.io/badge/OpenCode-支持-f4d284?style=flat-square)](#支持的工具)
[![Copilot CLI](https://img.shields.io/badge/Copilot%20CLI-支持-f4d284?style=flat-square)](#支持的工具)
[![Qwen Code](https://img.shields.io/badge/Qwen%20Code-支持-f4d284?style=flat-square)](#支持的工具)
[![Cline · Roo · Kilo](https://img.shields.io/badge/Cline%20·%20Roo%20·%20Kilo-用量-f4d284?style=flat-square)](#支持的工具)
[![+ 9 more](https://img.shields.io/badge/%2B%209%20个工具-用量-f4d284?style=flat-square)](#支持的工具)

[English](README.md) | 简体中文

<img src="docs/village.gif" alt="村民们在村子里走动、工作、求助" width="100%">

**[▶ 在浏览器里试玩](https://kumimodev.github.io/agents-village/)** · [安装](#安装) · [支持的工具](#支持的工具) · [隐私](#隐私)

</div>

---

同时开着三个 Claude Code 或 Codex 会话？其中一个很可能正卡在权限确认上，而你二十分钟后才发现。Agents Village 让每个会话变成一只村民，一眼就能看出谁在工作、谁做完了、谁在等你。

```sh
npx github:kumimodev/agents-village demo      # 先用虚构的会话随便看看
```

<table>
<tr>
<td width="50%" valign="top">

### 🙋 谁在等你
村民举着红牌跳起来，浏览器标签、提示音或系统通知也能提醒你。做完的会话会显示「轮到你了」，直到你再给它发消息。

### 🪟 置顶小窗
一键把村子放进一直显示在最上层的小窗口（Chrome、Edge），像桌面村民一样。

### 🏆 等级、徽章和村报
工作时长、回应速度、本周最佳员工。**Share my week** 能把你的一周变成一张图片。

</td>
<td width="50%" valign="top">

### 📊 用量和套餐额度
Claude Code、Codex、Gemini CLI、OpenCode、Copilot CLI、Qwen Code、Amp、Kimi CLI、Goose、Crush、OpenClaude、Grok Build、Factory Droid、Mistral Vibe、Zed、Cline、Roo Code 和 Kilo Code（共 18 个工具）的每日 token 和 5 小时 / 每周额度，全部从本地日志统计，不联网。

<img src="docs/usage.png" alt="用量面板" width="100%">

</td>
</tr>
<tr>
<td valign="top">

### 💻 在终端里也看得到
可选的 Claude Code 状态栏会告诉你其他哪个会话在等你，`pet-village usage` 显示你的额度。

</td>
<td valign="top">

<img src="docs/terminal.png" alt="终端里的 pet-village usage 和状态栏" width="100%">

</td>
</tr>
</table>

## 支持的工具

| 工具 | 实时村民 | Token | 套餐额度 | 设置 |
|---|:-:|:-:|:-:|---|
| **Claude Code** | ✅ | ✅ | ✅ 通过状态栏 | `pet-village install --statusline` |
| **Codex CLI** | ✅ | ✅ | ✅ | `pet-village install --codex` |
| **Gemini CLI** | ✅ | ✅ | | `pet-village install --gemini` |
| **Antigravity**（CLI 和 IDE） | ✅（没有「Allow?」提示） | | | `pet-village install --antigravity` |
| **OpenCode** | ✅ | ✅（读取数据库需要 Node 22.5+） | | `pet-village install --opencode` |
| **GitHub Copilot CLI** | ✅ | ✅ 会话结束时 | | `pet-village install --copilot` |
| **Qwen Code** | ✅ | ✅ | | `pet-village install --qwen` |
| **Factory Droid** | ✅ | ✅ 按会话 | | `pet-village install --droid` |
| **Cline、Roo Code、Kilo Code** | | ✅ | | 无需设置（VS Code、Cursor、Windsurf、VSCodium 都可以） |
| **Amp、Kimi CLI、OpenClaude** | 通过 `run` / `send` | ✅ | | 无需设置 |
| **Goose、Crush** | 通过 `run` / `send` | ✅ | | 无需设置（读取数据库需要 Node 22.5+；Crush 按会话最后使用的日期统计） |
| **Grok Build** | 通过 `run` / `send` | ✅ | | 无需设置 |
| **Mistral Vibe、Zed** | 通过 `run` / `send` | ✅ 按会话 | | 无需设置（只记录每个会话的总数，按最后使用的日期统计；Zed 需要 Node 22.15+） |
| **任意命令或脚本** | ✅ | | | `pet-village run -- npm test` |

**测试情况：** Claude Code（2.1.353）、Gemini CLI（0.74.1）、Qwen Code（0.31.0）、OpenCode（1.19.6）、Copilot CLI（1.0.129）、Codex（0.179.0）和 Factory Droid（1.39.0）做过完整的实机测试（后五个在本机离线运行，用一个假的模型服务代替）；Antigravity、Amp、Kimi CLI、Goose、Crush、OpenClaude、Grok Build、Mistral Vibe、Zed 和 Cline 系列按照官方文档或公开的日志解析器实现，每种格式都有测试。如果你的版本有问题，欢迎提 issue 并附上 `pet-village doctor` 的输出。

## 安装

需要 Node 18.17 或更新版本，别的什么都不用装。

```sh
npx github:kumimodev/agents-village install   # 连接 Claude Code
npx github:kumimodev/agents-village           # 打开村子
```

之后新开的会话都会叫醒一只村民。`install` 会在 `~/.claude/settings.json` 里加上 hooks，保留你原有的 hooks，并先做好备份。`uninstall` 会把它们移除。

同时用好几个工具？`install --all` 会连接电脑上找到的所有工具（Claude Code、Codex、Gemini CLI、Antigravity、Qwen Code、Droid、Copilot CLI、OpenCode），每个都先备份；`uninstall --all` 全部移除。

也可以用插件代替 `install`（二选一，不要同时用）：

```sh
claude plugin marketplace add kumimodev/agents-village
claude plugin install pet-village@pet-village
```

下面的命令都写成 `pet-village`：把它换成 `npx github:kumimodev/agents-village`，或者先运行一次 `npm i -g github:kumimodev/agents-village`。

## 你会看到什么

| 村子里 | 意思 |
|---|---|
| 对话气泡：`EDIT CART.TS` | 会话正在做的事 |
| 村民举着红牌跳：`NEEDS YOU!` | 有权限确认或问题在等你 |
| 开心的村民、闪光 | 刚做完一个任务，卡片变绿：轮到你了 |
| 睡着 | 没有打开的会话 |
| 名牌上的数字 | 村民等级，每完成一个任务都算数 |
| 名字旁的 ★3 | 徽章，例如夜猫子、马拉松、秒回。把鼠标移到星星上查看 |

每个项目都有固定的村民，久了就认得谁是谁。想要指定某一只？在项目文件夹里运行 `pet-village adopt bram`。村子跟着你的时钟走，圣诞、春节、中秋和万圣节都会换装。村报会总结你的一周，**Share my week** 能把它变成一张可以分享的图片。

## 每个终端里

```sh
pet-village install --statusline
```

这会再加上一个 Claude Code 状态栏，在你正在输入的会话里显示其他会话的情况：

```
🐾 Bram Lv 1 · Mira needs you in weather-api · Lulu is done in blog · 2 other sessions working
```

如果你已经有自己的状态栏，它不会被替换，`install` 会告诉你怎么手动加上。

## 我用了多少？

页面上有 **Usage** 面板，终端里运行 `pet-village usage` 也能看到：

- **套餐额度**：Claude Code 会把 5 小时和每周额度交给 Agents Village 状态栏（先运行一次 `install --statusline`）。Codex 会写在自己的日志里。状态栏也会一直显示（`plan 5h 46% · wk 71%`），超过 80% 时前面加上 ⚠。设置 `PET_VILLAGE_PLAN=warn` 只在超过 80% 时显示，`PET_VILLAGE_PLAN=off` 则不显示。
- **Token**：从 Claude Code、Codex、Gemini CLI、OpenCode、Copilot CLI、Qwen Code、Amp、Goose、Zed 等 18 个工具自己的日志里统计最近 7 天，按模型分开，全部在你自己的电脑上完成，不上传，也不需要 API key。
- **上下文**：每个会话的卡片都会显示它的上下文窗口用了多少。
- **饿肚子的村民**：Claude 套餐用到 90% 以上时，空闲的 Claude 村民会一直饿着肚子，直到额度重置，卡片上会写明时间。

## 不只是 Claude Code

- **Codex CLI：** `pet-village install --codex`，然后在 codex 里输入 `/hooks`，信任 Agents Village 的 hooks。
- **Gemini CLI：** `pet-village install --gemini`，hooks 会加到 `~/.gemini/settings.json`，不会动你原有的设置。
- **Antigravity：** `pet-village install --antigravity`，在 `~/.gemini/config/hooks.json` 里加一组名为 `pet-village` 的 hooks。Antigravity 没有权限请求的 hook，所以村民不会举「Allow?」牌。
- **Qwen Code：** `pet-village install --qwen`，hooks 会加到 `~/.qwen/settings.json`。Qwen Code 的 hook 事件和 Claude Code 一样，等你批准时村民也会举「Allow?」牌。
- **Factory Droid：** `pet-village install --droid`，hooks 会加到 `~/.factory/settings.json`。Droid 也用 Claude Code 的 hook 事件，等你批准时村民会举「Allow?」牌。如果你自己的 `~/.factory/hooks.json` 设置了同样的事件，Droid 会用那边的，`install` 会提醒你。
- **GitHub Copilot CLI：** `pet-village install --copilot`，会单独写一个 `~/.copilot/hooks/pet-village.json`，不碰你其他的 hook 文件。Copilot 请求权限时村民会举「Allow?」牌；hook 不输出任何内容，所以 Copilot 自己的批准流程照常。`uninstall --copilot` 会删掉这个文件。
- **OpenCode：** `pet-village install --opencode`，会加一个单独的小插件 `~/.config/opencode/plugins/pet-village.js`。它发送消息时不等待回复，所以不会拖慢 OpenCode；OpenCode 请求权限时村民会举「Allow?」牌。`uninstall --opencode` 会删掉这个文件。
- **任意命令：** `pet-village run -- npm test`，成功时村民开心，失败时生病，退出码照常返回。
- **你自己的工具：** `pet-village send needs --agent mybot --project shop --label "选个颜色"`，或者向 `POST http://localhost:4747/api/event` 发送 JSON。
- **另一台电脑上的会话：** 用 `ssh -R 4747:127.0.0.1:4747 you@devbox` 连过去，在 devbox 上运行一次 `pet-village install`。

`pet-village status` 用文字显示同样的信息，`pet-village today` 总结你的一天，`pet-village doctor` 检查连接是否正常。

## 工作原理

<p align="center"><img src="docs/how-it-works.png" width="880" alt="工作原理：各个代理的 hook、Claude Code 状态栏和代理自己的日志文件，把简短的消息（例如 Edit cart.ts、套餐 42%、token 数）发给运行在 127.0.0.1:4747 的 Agents Village，再显示在村子页面、置顶小窗和终端里。全部在你自己的电脑上，不联网，不需要密钥。"></p>

一个很小的 Node 程序在你自己的电脑上监听。hook 用几个词告诉它每个会话在做什么，页面在画布上画出村子。没有构建步骤，没有框架，也没有依赖。

## 隐私

- 村子只监听你自己的电脑（`127.0.0.1`），不会访问互联网。
- hook 只发送很短的标签，例如 `Edit cart.ts` 或 `Run npm`。提示词、回答、代码、完整路径和命令参数都不会发送。
- Usage 面板只读取日志里的 token 数和模型名，不保留任何提示词或回答。
- 村子只听不答：工具问「Allow?」时村民只是举牌提醒你，批准还是在工具里由你自己来，Agents Village 永远不会替你批准。
- 村民、等级、最近的项目名和最近一次的套餐额度保存在 `~/.pet-village`，删掉这个文件夹就能重新开始。

## 参与贡献

没有构建步骤，也没有依赖：纯 JavaScript、一块 canvas 和 Node 自带的测试工具。

```sh
npm run demo   # 用虚拟会话试试你的修改
npm test
```

代码采用 MIT 许可证。村民角色和村庄美术不在其中：保留所有权利（见 [ART-LICENSE.md](ART-LICENSE.md)）。如果你用这份代码做新东西，请画你自己的角色。

<div align="center">

**如果这些村民让你会心一笑，点个 ⭐ 能帮更多人找到它们。**

由 [kumimo.dev](https://kumimo.dev/?ref=agents-village) 制作

</div>
