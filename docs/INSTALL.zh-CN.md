# Claude Zotero Reader 安装与使用教程

**语言：** [English](INSTALL.md) | 简体中文

本文面向第一次使用 Claude Zotero Reader 的用户，目标是把 Zotero 里的 PDF 一键交给 MinerU 解析，再由 Claude Code 生成快读、精读或写作级精读 Markdown 笔记，并把笔记作为 Zotero linked attachment 挂回原条目。

> **本项目是 [`zxc-heu/mineru-zotero-reader`](https://github.com/zxc-heu/mineru-zotero-reader) 的完整重写版。** 上游项目驱动 OpenAI Codex CLI；本仓库把 agent 层重构为以 **Claude Code**（通过 `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_MODEL` 接入 GLM 等第三方 Anthropic 兼容端点）为默认阅读引擎，并重新设计了文件清理、状态记录、规则文件结构。Codex CLI 也作为可选阅读引擎保留，可在 Zotero 菜单中切换（见 8.1 节）。如果你从上游迁移过来，请先卸载旧的 `codexzoterobridge-*.xpi`，再安装本仓库的 `claudezoterobridge-*.xpi`。

## 阅读笔记规则就是普通 Markdown —— 自由编辑

阅读笔记的规则全部放在仓库根的 [`references/`](../references) 目录下，是**纯 Markdown 文件**。Claude Code 在运行时读取它们并按其中规则生成笔记。规则文件不会被编译、不会被配置解析器吃掉、也没被 UI 藏起来 —— 它就是你和模型之间的契约文本。

直接编辑这些文件就能改变笔记的行为：增加章节、改模板小标题、收紧或放松边界、切换语言、注入你自己的研究风格……所有改动下次运行时立即生效，不需要重新打包。

| 文件 | 控制什么 |
|---|---|
| [`references/global.md`](../references/global.md) | 源选择、MinerU 入口、输出布局、清理规则 —— 每次运行都加载 |
| [`references/quickread.md`](../references/quickread.md) | 快读目的、字数边界、**模板小标题**（`快读结论` / `是否相关` / `一句话总结` / `研究问题` / `主要方法` / `主要结论` / `是否值得精读` / `判断理由` / `快读风险与回查建议` / `保存前自检`） |
| [`references/deepread.md`](../references/deepread.md) | 精读目的、图表策略、**模板小标题**（`一句话总结` / `研究背景与问题` / `核心研究目标` / `方法路线` / `数据来源与研究对象` / `关键模型 / 公式` / `关键图表解读` / `主要结果` / `作者结论` / `创新点` / `局限性` / `可复用内容` / `MinerU/OCR 解析风险` / `保存前自检`） |
| [`references/writing-read.md`](../references/writing-read.md) | 写作级精读目的、**模板小标题**（结构拆解 / 写作模式 / 公式与图表复用） |
| [`references/formula-style.md`](../references/formula-style.md) | Markdown 内 LaTeX 约定（行内 `$...$`，独立 `$$...$$`），表格单元公式规则 |
| [`references/one-click.md`](../references/one-click.md) | Zotero 一键阅读桥接协议（标记块、Claude 该做/不该做的事） |
| [`references/zotero-attach.md`](../references/zotero-attach.md) | 普通会话里手动挂回 Zotero 的规则 |
| [`references/personal-research-workflow.md`](../references/personal-research-workflow.md) | 三层阅读流程（快读/精读/写作级精读）的完整中文说明，可作为模板参考 |

[`SKILL.md`](../SKILL.md) 里的"路由表"决定每种任务模式下 Claude 读取哪些规则文件。如果你新增了模式或重命名了文件，记得同步更新这个表。

## 1. 安装前你将需要什么

| 项目                             | 用途                                                                  |
| ------------------------------ | ------------------------------------------------------------------- |
| Zotero Desktop                 | 管理论文 PDF                                                            |
| Zotero 桥接插件 XPI                | 安装到 Zotero，提供右键菜单、调用 Claude Code CLI、把笔记挂回 Zotero                   |
| Claude Code CLI                | 被 Zotero 桥接插件调用，生成阅读笔记                                              |
| Anthropic 兼容环境变量               | 让 Claude Code 调用第三方模型（`ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_MODEL`） |
| MinerU API Token               | 上传 PDF 并获取 MinerU Markdown 解析结果                                      |
| uv                             | 运行 MinerU 解析脚本                                                      |
| Claude Zotero Reader skill     | 提供 MinerU 解析脚本、阅读规则和 Zotero 桥接插件                                    |

注意：Zotero 桥接插件是一个 `.xpi` 文件，需要在 Zotero 的 Add-ons 里安装，不是在 Claude Code 里安装。

## 2. 安装 Claude Code CLI

Claude Code 官方推荐通过 npm 全局安装：

```powershell
npm install -g @anthropic-ai/claude-code
```

安装完成后，关闭并重新打开终端，再检查：

```powershell
claude --version
```

如果 Zotero 后续提示找不到 `claude`，可以在 Zotero 高级设置中配置：

```text
extensions.claudeZoteroBridge.claudePath
```

填入 `claude.cmd` 的完整路径（Windows 上通常是 `C:\Users\<你的用户名>\AppData\Roaming\npm\claude.cmd`）。

## 3. 配置第三方模型（GLM 或其它 Anthropic 兼容网关）

本工具链默认调用第三方 Anthropic 兼容端点（如智谱 GLM）。把以下三个变量写入 **用户级环境变量**（这样桌面启动的 Zotero 才能继承）：

```powershell
[Environment]::SetEnvironmentVariable("ANTHROPIC_BASE_URL", "https://open.bigmodel.cn/api/anthropic", "User")
[Environment]::SetEnvironmentVariable("ANTHROPIC_AUTH_TOKEN", "你的第三方网关 API Key", "User")
[Environment]::SetEnvironmentVariable("ANTHROPIC_MODEL", "glm-5.2", "User")
```

设置完成后 **关闭并重新打开 Zotero**（必要时重启 Windows 资源管理器或注销重登，让新环境变量生效）。

在终端中快速自检：

```powershell
claude -p "hello"
```

如果能正常返回模型输出，说明 Claude Code 已能调用第三方模型。Zotero 插件启动阅读任务前也会自动跑一次类似的探针调用。

### 常见配置问题

- `401 / authentication_error`：`ANTHROPIC_AUTH_TOKEN` 拼错或过期，去第三方网关后台重新生成。
- `404 / model not found`：`ANTHROPIC_MODEL` 写错，确认网关支持的模型 ID。
- `ECONNREFUSED / ENOTFOUND`：`ANTHROPIC_BASE_URL` 域名或网络代理问题。
- Zotero 启动后读不到新变量：完全退出 Zotero（任务栏图标也退出）后重新启动；必要时重启 Windows。
- 不要把 `ANTHROPIC_AUTH_TOKEN` 截图或粘贴给别人。

## 4. 安装 uv

桥接插件在需要解析新 PDF 时会调用：

```text
uv run --python 3.12 python scripts/mineru_precise_parse.py ...
```

因此本机需要可执行的 `uv`。在 Windows 终端运行官方安装脚本：

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

安装后重新打开终端，再检查：

```powershell
uv --version
```

## 5. 获取 MinerU API Token

打开 MinerU API 文档和管理页面：

```text
https://mineru.net/apiManage/docs
```

本项目使用 MinerU 的"精准解析 API"。该 API 需要 Token；Token 在 MinerU 的 `API 管理` 页面创建。

![MinerU API 管理入口](images/mineru-api-manage-menu.png)

进入 `API 管理` 后，在 `Token 管理` 区域点击 `创建 Token`。页面会显示 Token 的状态、创建时间和过期时间。Token 通常有有效期，到期后需要重新创建。

![MinerU 创建 Token](images/mineru-token-create.png)

注意：

- Token 只在创建或复制时可见，教程和 issue 中不要公开粘贴完整 Token。
- 如果 Token 过期、删除或填错，MinerU 解析会失败。
- 本项目只需要 API Token，不需要把 MinerU 网页保持打开。
- MinerU API 调用时的鉴权格式是 `Authorization: Bearer <Token>`；本项目脚本会自动使用 `MINERU_API_TOKEN` 生成该鉴权信息。

## 6. 配置 `MINERU_API_TOKEN`

### 临时配置（不推荐）

只对当前 PowerShell 窗口有效：

```powershell
$env:MINERU_API_TOKEN="你的 MinerU Token"
```

桌面启动的 Zotero 通常读不到这个临时变量。

### 推荐配置：用户级环境变量

```powershell
[Environment]::SetEnvironmentVariable("MINERU_API_TOKEN", "你的 MinerU Token", "User")
```

设置后，关闭并重新打开 Zotero。检查当前终端是否能读到：

```powershell
echo $env:MINERU_API_TOKEN
```

只确认有值即可，不要把完整 Token 截图发给别人。

## 7. 安装 Claude Zotero Reader skill

推荐默认安装到：

```text
C:\Users\<你的用户名>\.claude\skills\claude-zotero-reader
```

用 Git 安装：

```powershell
git clone https://github.com/NozomiMizore/claude-zotero-reader "$env:USERPROFILE\.claude\skills\claude-zotero-reader"
```

如果你已经下载了 zip，也可以手动解压。最终目录里应该能看到：

```text
SKILL.md
README.md
scripts\
references\
assets\
bridge-src\
```

### 可以安装到其他位置吗

可以。Zotero 桥接插件按下面顺序查找 skill：

1. Zotero 高级设置：`extensions.claudeZoteroBridge.skillRoot`
2. 用户环境变量：`CLAUDE_ZOTERO_READER_SKILL_ROOT`
3. 默认路径：`%USERPROFILE%\.claude\skills\claude-zotero-reader`
4. 通用 skill 路径：`%USERPROFILE%\.agents\skills\claude-zotero-reader`

如果你安装在自定义路径，例如：

```text
D:\tools\claude-zotero-reader
```

就需要在 Zotero 高级设置中把下面这个偏好项设为该路径：

```text
extensions.claudeZoteroBridge.skillRoot = D:\tools\claude-zotero-reader
```

也可以用用户级环境变量：

```powershell
[Environment]::SetEnvironmentVariable("CLAUDE_ZOTERO_READER_SKILL_ROOT", "D:\tools\claude-zotero-reader", "User")
```

设置后重启 Zotero。

有效的 skill 根目录必须包含：

```text
scripts\mineru_precise_parse.py
```

否则 Zotero 会提示找不到 MinerU 解析脚本。

## 8. 安装 Zotero 桥接插件

> 0.4.0 起，XPI 文件名改为 `claudezoterobridge-installable@polygon.org.xpi`。如果你之前装过 0.3.x 的 `codexzoterobridge-*.xpi`，请先在 Zotero Add-ons 中卸载旧版，再安装新版。

仓库内自带预构建的 XPI，直接安装即可：

```text
<仓库根>\assets\zotero-bridge\claudezoterobridge-installable@polygon.org.xpi
```

如果你想从 `bridge-src/` 重新打包（修改过桥接源码时），在仓库根目录执行：

```powershell
# 用 zip 命令保持 forward-slash 路径（Zotero 加载更稳）
cd bridge-src; zip -r ../assets/zotero-bridge/claudezoterobridge-installable@polygon.org.xpi . ; cd ..
```

在 Zotero 中安装：

1. 打开 Zotero。
2. 进入 `Tools` / `Add-ons`。
3. 点击齿轮按钮，选择 `Install Add-on From File...`。
4. 选择上面的 `.xpi` 文件。
5. 按提示重启 Zotero。

安装成功后，右键 Zotero 条目或 PDF 附件时，应能看到一键阅读相关菜单：

- 快读
- 精读
- 写作级精读
- 阅读引擎：Claude Code / Codex（单选，默认 Claude Code）
- 检查 <引擎> 状态

## 8.1 切换到 Codex（可选）

pipeline 默认使用 Claude Code。如果想让 Codex CLI 执行阅读：

1. 安装 Codex CLI 并完成 `codex login`；使用第三方提供方时，在 `~/.codex/config.toml` 中配置 `model_providers`（Codex 自行读取该文件，bridge 不注入环境变量）。
2. Zotero 中右键 → 一键阅读 → 阅读引擎：Codex（选择结果存入 `extensions.claudeZoteroBridge.backend`）。
3. 点击"检查 Codex 状态..."验证探针。
4. 之后快读/精读/写作级精读都会由 `codex exec` 执行；阅读笔记路径、挂回 Zotero、清理逻辑完全不变。

如果你后来移动了 skill 目录，只需要更新 `extensions.claudeZoteroBridge.skillRoot`，不需要重新安装 XPI；但如果仓库发布了新版 XPI，则需要重新安装新版 XPI。

## 9. 第一次使用

推荐先用一篇不太大的 PDF 测试。

1. 在 Zotero 中选中一条有 PDF 附件的文献。
2. 右键 → 一键阅读 → 检查 Claude Code 状态...，确认探针通过。
3. 右键 → 一键阅读 → 快读。
4. 等待进度提示完成。
5. 在 PDF 所在的 Zotero storage 目录中检查生成文件。

成功运行后，PDF 同目录会保留这些文件（其他中间产物自动清理）：

```text
paper.pdf                # 原 PDF
paper.md                 # MinerU 解析得到的 Markdown（阅读引擎的阅读源）
paper_mineru\
  └─ images\             # 笔记中引用的图片资源
paper_quickread.md       # 快读笔记（同时挂回 Zotero）
paper_quickread.status.json   # 运行状态记录
```

如果选择 `精读`，对应文件名是 `paper_deepread.md` + `paper_deepread.status.json`；写作级精读是 `paper_writing-read.md`。

**自动清理策略**：MinerU 解析后，`paper_mineru/` 内只保留 `images/`，所有 `<uuid>_*.json`、`<uuid>_origin.pdf`、`full.md` 等中间文件由脚本删除。bridge 在笔记挂回成功后，会再删除外层的 `paper_mineru_task_result.json` 和 `claude-zotero-reader-*.log`。如果你想保留日志用于排错，把 Zotero 偏好 `extensions.claudeZoteroBridge.cleanupLogs` 设为 `false`。

如果是从旧版本（Codex 时代或早期 Claude 版本）迁移过来的目录有大量历史中间文件，可一次性手动清理：

```powershell
uv run --python 3.12 python scripts/mineru_precise_parse.py --cleanup-only "<路径\to\paper.pdf>"
```

## 10. 选择哪种阅读模式

| 模式    | 适合场景         | 输出特点                              |
| ----- | ------------ | --------------------------------- |
| 快读    | 判断论文是否值得继续读  | 结论、相关性、方法价值、是否建议精读                |
| 精读    | 把论文转成可复用研究笔记 | 研究问题、方法链条、数据、图表、公式、局限             |
| 写作级精读 | 为论文写作或综述准备材料 | 更关注文章结构、表达方式、图表组织和可借鉴写法           |

如果同名笔记已经存在，插件会跳过，避免覆盖旧笔记。

## 11. 如何判断运行成功

打开生成的 `.status.json`，重点看这些字段：

```json
{
  "stage": "completed",
  "sourceMarkdownExists": true,
  "mineruDownloadFailure": false,
  "fallback": false,
  "zoteroLinked": true
}
```

含义：

- `stage: completed`：任务完成。
- `sourceMarkdownExists: true`：MinerU Markdown 存在。
- `mineruDownloadFailure: false`：MinerU 结果下载没有失败。
- `fallback: false`：没有降级到 Zotero 全文缓存。
- `zoteroLinked: true`：Markdown 笔记已挂回 Zotero。
- `claudePath`：实际调用的阅读引擎 CLI 路径。
- `backend` / `engineLabel`：本次任务使用的阅读引擎（Claude Code / Codex）。
- `skillRoot`：Zotero 桥接插件实际使用的 skill 目录。
- `mineruScriptPath`：实际调用的 MinerU 解析脚本路径。

`noteMarkerWarning: true` 目前是已知非阻塞现象，表示 Claude Code 日志里可能出现多个笔记标记块；桥接器会提取最终有效笔记。只要最终 `.md` 正常生成、`stage` 是 `completed`，通常不影响使用。

## 12. 最终自检清单

安装完成后，按顺序检查：

```powershell
claude --version
claude -p "hello"
uv --version
echo $env:ANTHROPIC_BASE_URL
echo $env:ANTHROPIC_MODEL
echo $env:MINERU_API_TOKEN
```

再确认：

- Zotero 已安装 `claudezoterobridge-installable@polygon.org.xpi`。
- Zotero 右键菜单里能看到一键阅读相关菜单。
- 如果 skill 不在默认路径，`extensions.claudeZoteroBridge.skillRoot` 已指向正确目录。
- 运行一篇小 PDF 的快读，`.status.json` 中 `stage` 为 `completed`。

## 13. 常见问题

### Zotero 右键菜单里没有一键阅读

按顺序检查：

1. XPI 是否已在 Zotero Add-ons 中启用。
2. 安装 XPI 后是否重启 Zotero。
3. 右键的是 Zotero 条目或 PDF 附件，而不是普通集合空白处。
4. XPI 是否来自当前 skill 目录下重新打包的 `claudezoterobridge-installable@polygon.org.xpi`。

### Zotero 提示 Claude Code 不可用 / 认证失败

1. 在终端运行 `claude -p "hello"`，确认能正常返回模型输出。
2. 确认用户级环境变量已配置 `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_MODEL`。
3. **完全退出 Zotero 后重新启动**（桌面启动的 Zotero 必须能继承用户级环境变量）。
4. 如果使用第三方网关，确认账户额度和 API Key 状态。

### Zotero 提示找不到 Claude Code CLI

先检查：

```powershell
claude --version
```

如果终端能找到但 Zotero 找不到，在 Zotero 高级设置中配置：

```text
extensions.claudeZoteroBridge.claudePath      # Claude Code 引擎
extensions.claudeZoteroBridge.codexPath       # Codex 引擎
```

填入 `claude.cmd` 的完整路径，例如：

```text
C:\Users\<你的用户名>\AppData\Roaming\npm\claude.cmd
```

### Zotero 提示找不到 `scripts\mineru_precise_parse.py`

这是 skill 路径配置问题。检查：

1. `extensions.claudeZoteroBridge.skillRoot` 是否指向 skill 根目录。
2. 该目录下是否存在 `scripts\mineru_precise_parse.py`。
3. 如果使用环境变量 `CLAUDE_ZOTERO_READER_SKILL_ROOT`，设置后是否重启 Zotero。

### XPI 与 skill 版本不匹配

如果你更新了 skill 仓库，但没有重新打包安装 XPI，Zotero 可能仍在运行旧桥接器。解决办法：

1. 从 `bridge-src\` 重新打包 XPI（见第 8 节）。
2. 在 Zotero Add-ons 中重新安装。
3. 重启 Zotero。

### `uv` 不在 PATH

终端运行：

```powershell
uv --version
```

如果失败，重新运行 uv 官方安装脚本，或确认 `%USERPROFILE%\.cargo\bin` 或 `%LOCALAPPDATA%\uv` 在 PATH 中。

### MinerU 解析失败

按顺序检查：

1. `MINERU_API_TOKEN` 是否存在。
2. Token 是否过期。
3. `uv --version` 是否可用。
4. PDF 是否能正常打开。
5. PDF 文件名或路径是否过长、包含异常字符。
6. 查看同目录下 `claude-zotero-reader-*-mineru-*.log`。

### Token 设置了，但 Zotero 仍然读不到

如果你用的是用户级环境变量，设置后必须重启 Zotero。必要时退出 Zotero 后重新打开 Windows，再启动 Zotero。

如果只是临时运行了：

```powershell
$env:MINERU_API_TOKEN="..."
```

桌面启动的 Zotero 通常读不到这个值。请改用用户级环境变量。

### Claude Code 返回用量限制 / 限流

这不是 MinerU 或 Zotero 的问题。第三方网关（如 GLM）有自己的额度与速率限制。等待额度恢复，或切换到有可用额度的网关 / API Key 后再重试。

### 已经有 `paper.md` 还会重新解析吗

不会。对于 `paper.pdf`，如果同目录已经存在 `paper.md`，插件会直接使用已有 Markdown，不再调用 MinerU，除非你手动删除或改名该 Markdown 后重新运行。

### 已经有 `_quickread.md` 或 `_deepread.md`，再次点击会怎样

插件会跳过同名笔记，避免覆盖旧笔记。如果你确实要重新生成，需要先手动处理旧笔记文件。

### 生成的 Markdown 中文显示乱码

优先用支持 UTF-8 的编辑器打开，例如 VS Code、Typora、Obsidian。Windows 终端或旧编辑器可能只是显示编码不对，不代表文件本身损坏。

### 日志文件在哪里

日志与 PDF 在同一个 Zotero storage 目录中，常见文件名：

```text
claude-zotero-reader-quickread-*.log
claude-zotero-reader-quickread-mineru-*.log
claude-zotero-reader-deepread-*.log
claude-zotero-reader-deepread-mineru-*.log
paper_quickread.status.json
paper_deepread.status.json
```

排错时优先看 `.status.json`，再看 `*-mineru-*.log` 和普通 `claude-zotero-reader-*.log`。
