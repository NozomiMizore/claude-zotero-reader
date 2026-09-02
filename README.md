# Claude Zotero Reader

**Languages:** English | [简体中文](#中文版)

> **Origin declaration.** This project is a rewrite version of [`zxc-heu/mineru-zotero-reader`](https://github.com/zxc-heu/mineru-zotero-reader). The upstream project drives OpenAI Codex CLI; this fork rebuilds the agent layer around **Claude Code** (running on a third-party Anthropic-compatible endpoint such as GLM) as the default engine, and reworks the file-cleanup, status-tracking, and rule-file structure. Codex CLI is also supported as an optional, selectable reading engine via the Zotero menu.

> **⚠️ i18n status.** The workflow currently **defaults to Chinese**: the Zotero one-click menu labels (`快读` / `精读` / `写作级精读` / engine selection / status check), the bridge prompt templates, the `references/*.md` rule files' template headings, and the default note output are all written in Chinese. A full English-language workflow (English menu labels, English prompt templates, English default rule files) is **TODO** — not yet implemented. The English README and `docs/INSTALL.md` are documentation-only translations; they do not switch the runtime language. If you need an English workflow today, edit `references/*.md` and the prompt strings in `bridge-src/bootstrap.js` yourself.

Claude Zotero Reader is a Claude Code skill for reading Zotero PDF attachments through a Zotero + MinerU + Markdown workflow. It converts academic PDFs to MinerU Markdown, then creates quick-read, deep-read, or writing-level reading notes while keeping Zotero as the source library.

![Claude Zotero Reader workflow](docs/images/claude-zotero-reader-workflow.svg)

## Example Gallery

The skill adds a Zotero one-click reading menu and writes generated Markdown notes back as Zotero linked attachments. A single PDF can produce quick-read, deep-read, and writing-level reading notes for different research needs.

<p>
  <img src="docs/images/example-zotero-linked-notes.png" alt="Generated notes attached in Zotero" width="50%">
  <img src="docs/images/example-zotero-one-click-menu.png" alt="Zotero one-click reading menu" width="48%">
</p>

### Quick Read

Quick read is for deciding whether a paper is worth further reading. It gives a compact conclusion, relevance judgment, one-sentence summary, research problem, and main method.

<img src="docs/images/example-quickread-note.png" alt="Quick-read note example" width="100%">

### Deep Read

Deep read is for understanding the paper's argument, method route, evidence, and key figures or tables. It turns the paper into a structured research note rather than a loose abstract.

<table>
  <tr>
    <td width="100%"><img src="docs/images/example-deepread-summary.png" alt="Deep-read summary example"></td>
    <td width="100%"></td>
  </tr>
</table>

### Writing-Level Read

Writing-level read focuses on reusable writing logic. It breaks down article structure, evidence placement, argument flow, and sentence patterns that can be adapted without copying.

<table>
  <tr>
    <td width="100%"><img src="docs/images/example-writing-read-structure.png" alt="Writing-level structure analysis example"></td>
    <td width="100%"></td>
  </tr>
</table>

Important distinction: the Zotero Bridge XPI must be installed in Zotero. On the Claude Code side, users need Claude Code CLI plus the `claude-zotero-reader` skill. Claude Code is configured to talk to a third-party Anthropic-compatible endpoint (e.g. GLM) via environment variables — there is no interactive `login` flow.

## Reading-Note Rules Are Plain Markdown — Edit Freely

The reading-note rules are **plain Markdown files under [`references/`](references/)**. Claude Code reads them at runtime and follows whatever they say. They are not compiled, not config-parsed, and not hidden behind a UI — they are the contract between you and the model.

Edit them to fit your workflow. Add a section, change the template headings, tighten or relax the boundaries, switch languages, inject your own research style — every change takes effect on the next run, no rebuild required.

| File | Controls |
|---|---|
| [`references/global.md`](references/global.md) | Source selection, MinerU entrypoints, output layout, cleanup rules — applied to every run |
| [`references/quickread.md`](references/quickread.md) | Quick-read purpose, length budget, **template headings** (`快读结论` / `是否相关` / `一句话总结` / `研究问题` / `主要方法` / `主要结论` / `是否值得精读` / `判断理由` / `快读风险与回查建议` / `保存前自检`) |
| [`references/deepread.md`](references/deepread.md) | Deep-read purpose, figure/table policy, **template headings** (`一句话总结` / `研究背景与问题` / `核心研究目标` / `方法路线` / `数据来源与研究对象` / `关键模型 / 公式` / `关键图表解读` / `主要结果` / `作者结论` / `创新点` / `局限性` / `可复用内容` / `MinerU/OCR 解析风险` / `保存前自检`) |
| [`references/writing-read.md`](references/writing-read.md) | Writing-level purpose, **template headings** for structure / writing-pattern / formula reuse analysis |
| [`references/formula-style.md`](references/formula-style.md) | LaTeX-in-Markdown conventions (`$...$` inline, `$$...$$` display), table-cell formula rules |
| [`references/one-click.md`](references/one-click.md) | The Zotero one-click bridge protocol (marker block, what Claude must / must not do) |
| [`references/zotero-attach.md`](references/zotero-attach.md) | Manual-session Zotero attachment linking rules |
| [`references/personal-research-workflow.md`](references/personal-research-workflow.md) | Long-form Chinese walkthrough of the three-tier reading workflow; useful as a reference template |

The route table in [`SKILL.md`](SKILL.md) decides which files Claude reads for each task mode. If you add a new mode or rename a file, update the table there too.

## Installation Guide

For a step-by-step installation and usage guide, including Claude Code CLI setup, third-party model configuration (`ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_MODEL`), MinerU API Token setup, custom `skillRoot` paths, Zotero XPI installation, first-run checks, and troubleshooting, see:

- English: [`docs/INSTALL.md`](docs/INSTALL.md)
- 简体中文: [`docs/INSTALL.zh-CN.md`](docs/INSTALL.zh-CN.md)

## Install Zotero Bridge

The bridge ships as source under `bridge-src/` and is also published as a prebuilt XPI under `assets/zotero-bridge/`. The Zotero add-on id is:

```text
claudezoterobridge@polygon.org
```

Build from source (run from the repo root):

```powershell
Compress-Archive -Path bridge-src\* -DestinationPath claudezoterobridge-installable@polygon.org.zip -Force
Rename-Item claudezoterobridge-installable@polygon.org.zip claudezoterobridge-installable@polygon.org.xpi
```

Or install the prebuilt copy directly:

```text
assets/zotero-bridge/claudezoterobridge-installable@polygon.org.xpi
```

If the skill is installed outside the default `~/.claude/skills/claude-zotero-reader` path, configure this Zotero preference:

```text
extensions.claudeZoteroBridge.skillRoot
```

## Reading Engine Selection

The pipeline runs on Claude Code by default. If you also have the Codex CLI installed and logged in (`codex login`, or a configured `~/.codex/config.toml` provider), you can switch engines at any time:

Right-click a PDF → 一键阅读 → **阅读引擎：Claude Code / Codex** (radio items; the choice is stored in `extensions.claudeZoteroBridge.backend`).

- Claude Code reads its endpoint config from the `env` block of `~/.claude/settings.json` (injected automatically).
- Codex reads `~/.codex/config.toml` and `~/.codex/auth.json` on its own; the bridge injects nothing.
- The status-check menu item and all failure hints adapt to the selected engine.

## First-Run Check

After installation, verify the workflow with two small tests:

1. Install `claudezoterobridge-installable@polygon.org.xpi` in Zotero.
2. Right-click any PDF attachment → 一键阅读 → 检查 <引擎> 状态...; the probe should succeed (returns `hello`-class output from the model endpoint).
3. Run 快读 (quickread) on a PDF that already has sibling MinerU Markdown; MinerU should not reparse it (`status.json` records `mineruRan: false`).
4. Run 精读 (deepread) on a PDF that needs MinerU parsing; upload, parse, result download, Markdown save, and Zotero linked attachment should all complete (`status.json` records `stage: completed`, `zoteroLinked: true`).
5. Open the generated Markdown note and verify image paths and formula rendering.

## Cleanup Behavior

Cleanup is fully automatic. After a successful run:

- `<stem>_mineru/` keeps only `images/`. All MinerU internals (`<uuid>_origin.pdf`, `content_list*.json`, `model.json`, `layout.json`, `full.md`, `mineru_task_result.json`) are deleted by the parser script.
- The outer `<stem>_mineru_task_result.json` and `claude-zotero-reader-*.log` files are deleted by the bridge.
- `<stem>.pdf`, `<stem>.md`, `<stem>_<mode>.md`, `<stem>_<mode>.status.json`, and `<stem>_mineru/images/` are always kept.

If you need to reclaim space from a folder parsed by an older version, run:

```powershell
uv run --python 3.12 python scripts/mineru_precise_parse.py --cleanup-only "<path-to-pdf.pdf>"
```

Set Zotero preference `extensions.claudeZoteroBridge.cleanupLogs = false` to keep logs after success for debugging.

## License

Claude Zotero Reader is released under the MIT License. See [LICENSE](LICENSE).

---

# 中文版

**语言：** [English](#claude-zotero-reader) | 简体中文

> **来源声明。** 本项目是 [`zxc-heu/mineru-zotero-reader`](https://github.com/zxc-heu/mineru-zotero-reader) 的重写版。上游项目驱动 OpenAI Codex CLI；本仓库把 agent 层重构为以 **Claude Code**（通过第三方 Anthropic 兼容端点，如 GLM）为默认引擎，并重新设计了文件清理、状态记录、规则文件结构。Codex CLI 也作为可选阅读引擎保留，可在 Zotero 菜单中切换。

> **ℹ️ 国际化状态。** 当前工作流**默认中文**：Zotero 一键阅读菜单标签（`快读` / `精读` / `写作级精读` / `阅读引擎切换` / `状态检查`）、bridge 的 prompt 模板、`references/*.md` 规则文件的模板小标题、笔记默认输出全部是中文。完整的英文工作流（英文菜单标签、英文 prompt 模板、英文默认规则文件）是 **TODO**，尚未实现。本仓库的英文 README 和 `docs/INSTALL.md` 只是文档级翻译，**不会切换运行时语言**。如果你现在就需要英文工作流，请自行编辑 `references/*.md` 与 `bridge-src/bootstrap.js` 中的 prompt 字符串。

Claude Zotero Reader 是一个 Claude Code skill，通过 Zotero + MinerU + Markdown 工作流阅读 Zotero 中的 PDF 附件。它把学术论文 PDF 转成 MinerU Markdown，再生成快读、精读或写作级精读笔记，同时让 Zotero 继续作为文献主库。

![Claude Zotero Reader 工作流](docs/images/claude-zotero-reader-workflow.svg)

## 示例画廊

这个 skill 在 Zotero 里添加了一键阅读右键菜单，并把生成的 Markdown 笔记作为 linked attachment 挂回 Zotero。同一篇 PDF 可以按需生成快读、精读、写作级精读三种笔记。

<p>
  <img src="docs/images/example-zotero-linked-notes.png" alt="挂回 Zotero 的笔记" width="50%">
  <img src="docs/images/example-zotero-one-click-menu.png" alt="Zotero 一键阅读菜单" width="48%">
</p>

### 快读

快读用于判断论文是否值得继续读。输出结构化的结论、相关性判断、一句话总结、研究问题和主要方法。

<img src="docs/images/example-quickread-note.png" alt="快读笔记示例" width="100%">

### 精读

精读用于理解论文的论证、方法路线、证据、关键图表。把论文转化为结构化研究笔记，而不是松散的摘要。

<table>
  <tr>
    <td width="100%"><img src="docs/images/example-deepread-summary.png" alt="精读总结示例"></td>
  </tr>
</table>

### 写作级精读

写作级精读关注可复用的写作逻辑：文章结构、证据组织、论证流、可改写但不必照搬的句式。

<table>
  <tr>
    <td width="100%"><img src="docs/images/example-writing-read-structure.png" alt="写作级结构拆解示例"></td>
  </tr>
</table>

关键区别：Zotero 必须安装 Zotero Bridge XPI；Claude Code 端需要 Claude Code CLI 加上 `claude-zotero-reader` skill。Claude Code 通过环境变量接入第三方 Anthropic 兼容端点（如 GLM）——没有交互式 `login` 流程。

## 阅读笔记规则就是普通 Markdown —— 自由编辑

阅读笔记规则全部放在仓库根的 [`references/`](references/) 目录下，是**纯 Markdown 文件**。Claude Code 运行时读取它们并按其中规则生成笔记。规则文件不会被编译、不会被配置解析器吃掉、也没被 UI 藏起来 —— 它就是你和模型之间的契约文本。

直接编辑这些文件就能改变笔记的行为：增加章节、改模板小标题、收紧或放松边界、切换语言、注入你自己的研究风格……所有改动下次运行立即生效，无需重新打包。

| 文件 | 控制什么 |
|---|---|
| [`references/global.md`](references/global.md) | 源选择、MinerU 入口、输出布局、清理规则 —— 每次运行都加载 |
| [`references/quickread.md`](references/quickread.md) | 快读目的、字数边界、**模板小标题**（`快读结论` / `是否相关` / `一句话总结` / `研究问题` / `主要方法` / `主要结论` / `是否值得精读` / `判断理由` / `快读风险与回查建议` / `保存前自检`） |
| [`references/deepread.md`](references/deepread.md) | 精读目的、图表策略、**模板小标题**（`一句话总结` / `研究背景与问题` / `核心研究目标` / `方法路线` / `数据来源与研究对象` / `关键模型 / 公式` / `关键图表解读` / `主要结果` / `作者结论` / `创新点` / `局限性` / `可复用内容` / `MinerU/OCR 解析风险` / `保存前自检`） |
| [`references/writing-read.md`](references/writing-read.md) | 写作级精读目的、**模板小标题**（结构拆解 / 写作模式 / 公式与图表复用） |
| [`references/formula-style.md`](references/formula-style.md) | Markdown 内 LaTeX 约定（行内 `$...$`，独立 `$$...$$`），表格单元公式规则 |
| [`references/one-click.md`](references/one-click.md) | Zotero 一键阅读桥接协议（标记块、Claude 该做/不该做的事） |
| [`references/zotero-attach.md`](references/zotero-attach.md) | 普通会话里手动挂回 Zotero 的规则 |
| [`references/personal-research-workflow.md`](references/personal-research-workflow.md) | 三层阅读流程（快读/精读/写作级精读）的完整中文说明，可作为模板参考 |

[`SKILL.md`](SKILL.md) 里的"路由表"决定每种任务模式下 Claude 读取哪些规则文件。如果你新增了模式或重命名了文件，记得同步更新这个表。

## 安装指南

详细的中文安装与使用教程（包含 Claude Code CLI 安装、第三方模型环境变量配置 `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_MODEL`、MinerU API Token 获取、自定义 `skillRoot` 路径、Zotero XPI 安装、首次运行检查、问题排查）：

- English: [`docs/INSTALL.md`](docs/INSTALL.md)
- 简体中文: [`docs/INSTALL.zh-CN.md`](docs/INSTALL.zh-CN.md)

## 安装 Zotero 桥接

桥接以源码形式放在 `bridge-src/`，仓库内也提供预构建 XPI。Zotero 插件 ID：

```text
claudezoterobridge@polygon.org
```

从源码打包（在仓库根目录执行）：

```powershell
# 用 zip 命令保持 forward-slash 路径（Zotero 加载更稳）
cd bridge-src; zip -r ../assets/zotero-bridge/claudezoterobridge-installable@polygon.org.xpi . ; cd ..
```

或直接安装预构建版本：

```text
assets/zotero-bridge/claudezoterobridge-installable@polygon.org.xpi
```

如果 skill 没装在默认路径 `~/.claude/skills/claude-zotero-reader`，配置 Zotero 偏好：

```text
extensions.claudeZoteroBridge.skillRoot
```

## 阅读引擎切换

pipeline 默认使用 Claude Code。如果本机也装了 Codex CLI 并已完成登录（`codex login`，或配置了 `~/.codex/config.toml` 的第三方提供方），可以随时切换引擎：

右键 PDF → 一键阅读 → **阅读引擎：Claude Code / Codex**（单选项；选择结果存入 `extensions.claudeZoteroBridge.backend`）。

- Claude Code 从 `~/.claude/settings.json` 的 `env` 块读取端点配置，bridge 自动注入。
- Codex 自行读取 `~/.codex/config.toml` 与 `~/.codex/auth.json`，bridge 不注入任何环境变量。
- 状态检查菜单项与失败提示会自动适配所选引擎。

## 首次运行检查

安装完成后，用两个小测试验证工作流：

1. 在 Zotero 里安装 `claudezoterobridge-installable@polygon.org.xpi`。
2. 右键任意 PDF 附件 → 一键阅读 → 检查 <引擎> 状态...；探针应通过（返回 `hello` 类输出）。
3. 对一个已经有同目录 MinerU Markdown 的 PDF 跑一次 `快读`；MinerU 不应重复解析（`status.json` 中 `mineruRan: false`）。
4. 对一个需要 MinerU 解析的 PDF 跑一次 `精读`；上传、解析、下载、Markdown 保存、挂回 Zotero 都应完成（`status.json` 中 `stage: completed`、`zoteroLinked: true`）。
5. 打开生成的 Markdown 笔记，检查图片路径与公式渲染。

## 清理行为

清理完全自动。成功运行后：

- `<stem>_mineru/` 只保留 `images/`。MinerU 内部产物（`<uuid>_origin.pdf`、`content_list*.json`、`model.json`、`layout.json`、`full.md`、`mineru_task_result.json`）由解析脚本删除。
- 外层 `<stem>_mineru_task_result.json` 与 `claude-zotero-reader-*.log` 由 bridge 删除。
- `<stem>.pdf`、`<stem>.md`、`<stem>_<mode>.md`、`<stem>_<mode>.status.json`、`<stem>_mineru/images/` 始终保留。

如果是从旧版本迁移过来的目录有大量历史中间文件，可一次性手动清理：

```powershell
uv run --python 3.12 python scripts/mineru_precise_parse.py --cleanup-only "<路径\to\paper.pdf>"
```

如果想保留日志用于排错，把 Zotero 偏好 `extensions.claudeZoteroBridge.cleanupLogs` 设为 `false`。

## 许可证

Claude Zotero Reader 以 MIT 协议发布。见 [LICENSE](LICENSE)。
