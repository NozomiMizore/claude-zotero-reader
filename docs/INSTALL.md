# Claude Zotero Reader — Installation & Usage Guide

**Languages:** English | [简体中文](INSTALL.zh-CN.md)

This guide is for first-time users of Claude Zotero Reader. It walks through handing a Zotero PDF to MinerU for parsing, then letting Claude Code generate quick-read / deep-read / writing-level Markdown notes, and finally attaching the note back to the original Zotero item as a linked attachment.

> **This project is a complete rewrite of [`zxc-heu/mineru-zotero-reader`](https://github.com/zxc-heu/mineru-zotero-reader).** The upstream project drives OpenAI Codex CLI; this repo rebuilds the agent layer around **Claude Code** (reaching a third-party Anthropic-compatible endpoint such as GLM via `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_MODEL`) as the default reading engine, and redesigns file cleanup, status tracking, and rule-file structure. Codex CLI is also supported as an optional, menu-selectable reading engine (see section 8.1). If you are migrating from upstream, uninstall the old `codexzoterobridge-*.xpi` before installing this repo's `claudezoterobridge-*.xpi`.

## Reading-note rules are plain Markdown — edit freely

The reading rules live in [`references/`](../references) at the repo root and are **plain Markdown files**. Claude Code reads them at runtime and follows whatever they say. They are not compiled, not parsed by a config loader, and not hidden behind a UI — they are the contract between you and the model.

Edit them directly to change note behavior: add sections, change template headings, tighten or relax boundaries, switch languages, inject your own research style. Every change takes effect on the next run, no rebuild required.

| File | Controls |
|---|---|
| [`references/global.md`](../references/global.md) | Source selection, MinerU entrypoints, output layout, cleanup rules — loaded every run |
| [`references/quickread.md`](../references/quickread.md) | Quick-read purpose, length budget, **template headings** |
| [`references/deepread.md`](../references/deepread.md) | Deep-read purpose, figure/table policy, **template headings** |
| [`references/writing-read.md`](../references/writing-read.md) | Writing-level purpose, **template headings** for structure / writing-pattern / formula reuse analysis |
| [`references/formula-style.md`](../references/formula-style.md) | LaTeX-in-Markdown conventions (`$...$` inline, `$$...$$` display), table-cell formula rules |
| [`references/one-click.md`](../references/one-click.md) | Zotero one-click bridge protocol (marker block, what Claude must / must not do) |
| [`references/zotero-attach.md`](../references/zotero-attach.md) | Manual-session Zotero attachment linking rules |
| [`references/personal-research-workflow.md`](../references/personal-research-workflow.md) | Full Chinese walkthrough of the three-tier reading workflow; useful as a reference template |

The route table in [`SKILL.md`](../SKILL.md) decides which rule files Claude reads for each task mode. If you add a new mode or rename a file, update the table there too.

## 1. Prerequisites

| Component | Purpose |
|---|---|
| Zotero Desktop | Manages paper PDFs |
| Zotero Bridge XPI | Installs into Zotero; provides the right-click menu, invokes Claude Code CLI, attaches notes back |
| Claude Code CLI | Called by the bridge to generate reading notes |
| Anthropic-compatible env vars | Lets Claude Code call a third-party model (`ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_MODEL`) |
| MinerU API Token | Uploads PDF and retrieves MinerU Markdown results |
| uv | Runs the MinerU parsing script |
| Claude Zotero Reader skill | Provides the MinerU script, reading rules, and Zotero bridge |

Note: the Zotero bridge is an `.xpi` add-on installed inside Zotero's Add-ons manager, not inside Claude Code.

## 2. Install Claude Code CLI

Install Claude Code globally via npm:

```powershell
npm install -g @anthropic-ai/claude-code
```

After install, close and reopen your terminal, then verify:

```powershell
claude --version
```

If Zotero later complains it can't find `claude`, configure this Zotero preference (under Advanced → Settings):

```text
extensions.claudeZoteroBridge.claudePath
```

Set it to the full path of `claude.cmd` (on Windows typically `C:\Users\<you>\AppData\Roaming\npm\claude.cmd`).

## 3. Configure a third-party model (GLM or other Anthropic-compatible gateway)

This toolchain calls a third-party Anthropic-compatible endpoint (e.g. Zhipu GLM) by default. Write these three variables to **user-level environment variables** so that Zotero, launched from the desktop, can inherit them:

```powershell
[Environment]::SetEnvironmentVariable("ANTHROPIC_BASE_URL", "https://open.bigmodel.cn/api/anthropic", "User")
[Environment]::SetEnvironmentVariable("ANTHROPIC_AUTH_TOKEN", "your-gateway-api-key", "User")
[Environment]::SetEnvironmentVariable("ANTHROPIC_MODEL", "glm-5.2", "User")
```

After setting them, **fully exit Zotero and relaunch** (sign out / restart Explorer if necessary so the new env vars propagate).

Quick self-check in a terminal:

```powershell
claude -p "hello"
```

If you get model output back, Claude Code can reach the third-party model. The Zotero bridge runs a similar probe before each reading task.

### Common configuration issues

- `401 / authentication_error`: `ANTHROPIC_AUTH_TOKEN` is wrong or expired — regenerate it in the gateway dashboard.
- `404 / model not found`: `ANTHROPIC_MODEL` typo — confirm the model IDs the gateway supports.
- `ECONNREFUSED / ENOTFOUND`: `ANTHROPIC_BASE_URL` domain or network proxy issue.
- Zotero doesn't see the new variables: fully exit Zotero (including tray icon) and relaunch; reboot Windows if needed.
- Never screenshot or paste `ANTHROPIC_AUTH_TOKEN` to anyone.

## 4. Install uv

The bridge invokes uv when parsing new PDFs:

```text
uv run --python 3.12 python scripts/mineru_precise_parse.py ...
```

Install uv via the official installer in a Windows terminal:

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

Reopen the terminal and verify:

```powershell
uv --version
```

## 5. Get a MinerU API Token

Open the MinerU API dashboard:

```text
https://mineru.net/apiManage/docs
```

This project uses MinerU's "precise parse API", which requires a token created under the `API 管理` page.

![MinerU API management entry](images/mineru-api-manage-menu.png)

Under `API 管理` → `Token 管理`, click `创建 Token`. The page shows status, creation time, and expiry. Tokens expire; recreate when needed.

![MinerU token creation](images/mineru-token-create.png)

Notes:

- The token is only visible at creation/copy time — don't paste full tokens in issues or tutorials.
- An expired, deleted, or typo'd token will break MinerU parsing.
- You only need the API token — no need to keep the MinerU webpage open.
- The MinerU API authorizes via `Authorization: Bearer <Token>`; this project's script generates that header automatically from `MINERU_API_TOKEN`.

## 6. Configure `MINERU_API_TOKEN`

### Temporary (not recommended)

Only valid for the current PowerShell window:

```powershell
$env:MINERU_API_TOKEN="your-mineru-token"
```

Desktop-launched Zotero usually can't read session-scoped variables.

### Recommended: user-level environment variable

```powershell
[Environment]::SetEnvironmentVariable("MINERU_API_TOKEN", "your-mineru-token", "User")
```

After setting, close and reopen Zotero. Verify in a terminal:

```powershell
echo $env:MINERU_API_TOKEN
```

Confirm only that a value exists — don't screenshot the full token.

## 7. Install the Claude Zotero Reader skill

Default install path:

```text
C:\Users\<you>\.claude\skills\claude-zotero-reader
```

Install via git:

```powershell
git clone https://github.com/NozomiMizore/claude-zotero-reader "$env:USERPROFILE\.claude\skills\claude-zotero-reader"
```

You can also download a zip and extract it manually. The final directory should contain:

```text
SKILL.md
README.md
scripts\
references\
assets\
bridge-src\
```

### Can I install somewhere else?

Yes. The bridge searches the skill root in this order:

1. Zotero preference: `extensions.claudeZoteroBridge.skillRoot`
2. User env var: `CLAUDE_ZOTERO_READER_SKILL_ROOT`
3. Default: `%USERPROFILE%\.claude\skills\claude-zotero-reader`
4. Generic skill path: `%USERPROFILE%\.agents\skills\claude-zotero-reader`

If you place it at a custom path like:

```text
D:\tools\claude-zotero-reader
```

set the Zotero preference:

```text
extensions.claudeZoteroBridge.skillRoot = D:\tools\claude-zotero-reader
```

or use the user env var:

```powershell
[Environment]::SetEnvironmentVariable("CLAUDE_ZOTERO_READER_SKILL_ROOT", "D:\tools\claude-zotero-reader", "User")
```

Restart Zotero after either change.

A valid skill root must contain:

```text
scripts\mineru_precise_parse.py
```

Otherwise Zotero will report it can't find the MinerU script.

## 8. Install the Zotero bridge

> As of 0.4.0 the XPI is named `claudezoterobridge-installable@polygon.org.xpi`. If you previously installed a 0.3.x `codexzoterobridge-*.xpi`, uninstall it in Zotero Add-ons before installing the new one.

The repo ships a prebuilt XPI — install it directly:

```text
<repo-root>\assets\zotero-bridge\claudezoterobridge-installable@polygon.org.xpi
```

If you've modified the bridge source and want to repackage from `bridge-src/`, run from the repo root:

```powershell
# Use zip (forward-slash paths) for reliable Zotero loading
cd bridge-src; zip -r ../assets/zotero-bridge/claudezoterobridge-installable@polygon.org.xpi . ; cd ..
```

Install in Zotero:

1. Open Zotero.
2. Go to `Tools` → `Add-ons`.
3. Click the gear button → `Install Add-on From File...`.
4. Pick the `.xpi` file.
5. Restart Zotero when prompted.

After install, right-clicking a Zotero item or PDF attachment should reveal the one-click reading submenu:

- 快读 (Quick read)
- 精读 (Deep read)
- 写作级精读 (Writing-level read)
- 阅读引擎：Claude Code / Codex (engine radio items; Claude Code by default)
- 检查 <引擎> 状态... (Check engine status...)

## 8.1 Switching to Codex (optional)

The pipeline runs on Claude Code by default. To run it with the Codex CLI instead:

1. Install the Codex CLI and run `codex login`; for third-party providers, configure `model_providers` in `~/.codex/config.toml` (Codex reads that file itself — the bridge injects no environment variables).
2. In Zotero: right-click → 一键阅读 → 阅读引擎：Codex (stored in `extensions.claudeZoteroBridge.backend`).
3. Verify with the 检查 Codex 状态... menu item.
4. From then on 快读/精读/写作级精读 run via `codex exec`; note paths, Zotero attachment, and cleanup behavior are unchanged.

If you later move the skill directory, just update `extensions.claudeZoteroBridge.skillRoot` — no need to reinstall the XPI. But if a new XPI version is released, you do need to reinstall it.

## 9. First run

Pick a small PDF for the first test.

1. Select a Zotero item with a PDF attachment.
2. Right-click → 一键阅读 → 检查 Claude Code 状态...; the probe should succeed.
3. Right-click → 一键阅读 → 快读.
4. Wait for the progress notification.
5. Inspect the generated files in the Zotero storage directory of the PDF.

After a successful run, the PDF's directory keeps only these files (other intermediates are auto-cleaned):

```text
paper.pdf                # original PDF
paper.md                 # MinerU-parsed Markdown (the engine's reading source)
paper_mineru\
  └─ images\             # image assets referenced by the note
paper_quickread.md       # quick-read note (also attached back to Zotero)
paper_quickread.status.json   # run-state record
```

For `精读` the filenames are `paper_deepread.md` + `paper_deepread.status.json`; for `写作级精读` it's `paper_writing-read.md`.

**Automatic cleanup policy**: After MinerU parsing, `paper_mineru/` keeps only `images/` — all `<uuid>_*.json`, `<uuid>_origin.pdf`, `full.md`, and similar intermediates are deleted by the parser script. After the note is attached back, the bridge deletes the outer `paper_mineru_task_result.json` and `claude-zotero-reader-*.log` files. To keep logs for debugging, set Zotero preference `extensions.claudeZoteroBridge.cleanupLogs = false`.

If you're migrating from an older version (Codex era or early Claude builds) and have folders full of legacy intermediates, you can clean them in one pass:

```powershell
uv run --python 3.12 python scripts/mineru_precise_parse.py --cleanup-only "<path\to\paper.pdf>"
```

## 10. Choosing a reading mode

| Mode | Best for | Output emphasis |
|---|---|---|
| 快读 Quick read | Deciding if the paper is worth deeper reading | Conclusion, relevance, method value, recommendation |
| 精读 Deep read | Turning the paper into reusable research notes | Problem, method chain, data, figures, formulas, limitations |
| 写作级精读 Writing-level | Preparing material for writing a paper or survey | Article structure, expressions, figure organization, reusable writing patterns |

If a note with the same name already exists, the bridge skips it to avoid overwriting.

## 11. How to tell a run succeeded

Open the generated `.status.json` and check these fields:

```json
{
  "stage": "completed",
  "sourceMarkdownExists": true,
  "mineruDownloadFailure": false,
  "fallback": false,
  "zoteroLinked": true
}
```

Meaning:

- `stage: completed`: task finished.
- `sourceMarkdownExists: true`: MinerU Markdown exists.
- `mineruDownloadFailure: false`: MinerU result download did not fail.
- `fallback: false`: did not fall back to Zotero full-text cache.
- `zoteroLinked: true`: Markdown note was attached back to Zotero.
- `claudePath`: actual reading-engine CLI path invoked.
- `backend` / `engineLabel`: which engine (Claude Code / Codex) ran this task.
- `skillRoot`: skill directory the bridge used.
- `mineruScriptPath`: MinerU parsing script path invoked.

`noteMarkerWarning: true` is a known non-blocking condition meaning Claude's log contained multiple note-marker blocks; the bridge extracts the final valid one. As long as the `.md` is generated and `stage` is `completed`, it's harmless.

## 12. Final self-check

After install, run these in order:

```powershell
claude --version
claude -p "hello"
uv --version
echo $env:ANTHROPIC_BASE_URL
echo $env:ANTHROPIC_MODEL
echo $env:MINERU_API_TOKEN
```

Then confirm:

- Zotero has `claudezoterobridge-installable@polygon.org.xpi` installed.
- The one-click reading submenu is visible in Zotero's right-click menu.
- If the skill isn't at the default path, `extensions.claudeZoteroBridge.skillRoot` points to the correct directory.
- A quickread on a small PDF yields `.status.json` with `stage: completed`.

## 13. Troubleshooting

### The one-click reading submenu is missing in Zotero

Check in order:

1. Is the XPI enabled in Zotero Add-ons?
2. Did you restart Zotero after install?
3. Are you right-clicking a Zotero item or PDF attachment (not empty space in a collection)?
4. Is the XPI the `claudezoterobridge-installable@polygon.org.xpi` from this repo?

### Zotero says Claude Code is unavailable / auth failed

1. Run `claude -p "hello"` in a terminal to confirm it returns model output.
2. Confirm the user-level env vars `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_MODEL` are set.
3. **Fully exit Zotero and relaunch** so it inherits the user env vars.
4. If using a third-party gateway, verify account quota and API key status.

### Zotero can't find Claude Code CLI

Check:

```powershell
claude --version
```

If the terminal finds it but Zotero can't, set the Zotero preference:

```text
extensions.claudeZoteroBridge.claudePath      # Claude Code backend
extensions.claudeZoteroBridge.codexPath       # Codex backend
```

to the full path of `claude.cmd`, e.g.:

```text
C:\Users\<you>\AppData\Roaming\npm\claude.cmd
```

### Zotero can't find `scripts\mineru_precise_parse.py`

This is a skill-root configuration issue:

1. Is `extensions.claudeZoteroBridge.skillRoot` pointing at the skill root?
2. Does that directory contain `scripts\mineru_precise_parse.py`?
3. If you used `CLAUDE_ZOTERO_READER_SKILL_ROOT`, did you restart Zotero after setting it?

### XPI / skill version mismatch

If you updated the skill repo but didn't repackage/reinstall the XPI, Zotero may be running an older bridge. Fix:

1. Rebuild the XPI from `bridge-src\` (see section 8).
2. Reinstall in Zotero Add-ons.
3. Restart Zotero.

### `uv` is not on PATH

```powershell
uv --version
```

If this fails, rerun the uv installer and confirm `%USERPROFILE%\.cargo\bin` or `%LOCALAPPDATA%\uv` is on PATH.

### MinerU parsing fails

Check in order:

1. Does `MINERU_API_TOKEN` exist?
2. Has the token expired?
3. Does `uv --version` work?
4. Can the PDF open normally?
5. Is the PDF path too long or contain unusual characters?
6. Inspect `claude-zotero-reader-*-mineru-*.log` next to the PDF.

### Token is set but Zotero still can't read it

If you used user-level env vars, you must restart Zotero after setting them. Sometimes you need to sign out of Windows and back in, then start Zotero.

If you only ran:

```powershell
$env:MINERU_API_TOKEN="..."
```

desktop-launched Zotero won't see it. Use a user-level env var instead.

### Claude Code returns rate-limit / quota errors

This is not a MinerU or Zotero issue. Third-party gateways (e.g. GLM) enforce their own quotas and rate limits. Wait for quota to reset, or switch to a gateway / API key with available quota.

### If `paper.md` exists, will it re-parse?

No. For `paper.pdf`, if `paper.md` exists in the same directory, the bridge uses the existing Markdown and does not call MinerU again — unless you delete or rename the Markdown first.

### If `_quickread.md` or `_deepread.md` exists, what happens on re-click?

The bridge skips the existing note to avoid overwriting. To regenerate, handle the old note file manually first.

### Generated Markdown shows garbled Chinese

Open it in a UTF-8-aware editor like VS Code, Typora, or Obsidian. The Windows console or older editors may just render the encoding wrongly — the file itself is fine.

### Where are the log files?

Logs live next to the PDF in the Zotero storage directory. Typical names (when `cleanupLogs` is `false`):

```text
claude-zotero-reader-quickread-*.log
claude-zotero-reader-quickread-mineru-*.log
claude-zotero-reader-deepread-*.log
claude-zotero-reader-deepread-mineru-*.log
paper_quickread.status.json
paper_deepread.status.json
```

When debugging, start with `.status.json`, then `*-mineru-*.log`, then the regular `claude-zotero-reader-*.log`.
