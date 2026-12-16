var ClaudeZoteroBridge = {
  endpoint: "/connector/claude/attachLinkedFile",
  previousEndpoint: null,
  menuElements: [],
  menuListeners: [],
  activeProgressWidget: null,

  modes: {
    quickread: {
      label: "快读",
      filename: "_quickread.md",
      instruction: "快读：判断这篇论文是否值得继续精读，输出结构化快速阅读笔记。"
    },
    deepread: {
      label: "精读",
      filename: "_deepread.md",
      instruction: "精读：把论文转化为可复用的研究知识，输出结构化精读笔记。"
    }
  },

  // Reading engines. Both CLIs receive the prompt on stdin and are expected to
  // echo the final note inside the ::claude-zotero-note-start/end:: marker block
  // (the markers are just strings — they work for any agent CLI).
  backends: {
    claude: {
      id: "claude",
      label: "Claude Code",
      cliPref: "claudePath",
      defaultCli: "claude",
      configHint: "~/.claude/settings.json 的 env 块（bridge 自动读取并注入子进程）",
      probeArgs: ["-p", "ok"],
      manualTestArgs: ["-p", "hello"]
    },
    codex: {
      id: "codex",
      label: "Codex",
      cliPref: "codexPath",
      defaultCli: "codex",
      configHint: "~/.codex/config.toml 与 ~/.codex/auth.json（codex CLI 自行读取，bridge 不注入额外环境变量）",
      probeArgs: ["exec", "--skip-git-repo-check", "Reply with: ok"],
      manualTestArgs: ["exec", "--skip-git-repo-check", "hello"]
    }
  },

  async startup() {
    await Zotero.initializationPromise;
    this.registerEndpoint();
    this.registerMenus();
    Zotero.debug("Claude Zotero Bridge started");
  },

  registerEndpoint() {
    this.previousEndpoint = Zotero.Server.Endpoints[this.endpoint] || null;

    const BridgeEndpoint = function () {};
    BridgeEndpoint.prototype = {
      supportedMethods: ["POST"],
      supportedDataTypes: ["application/json"],
      permitBookmarklet: false,

      init: async function (requestData) {
        try {
          const data = requestData.data || {};
          const parentKey = String(data.parentKey || "").trim();
          const file = String(decodeMaybeUtf8Base64(data.fileBase64Utf8, data.file) || "").trim();
          const title = String(decodeMaybeUtf8Base64(data.titleBase64Utf8, data.title) || "").trim();
          const updateAttachmentKey = String(data.updateAttachmentKey || "").trim();
          const contentType = String(data.contentType || "text/markdown").trim();

          if (!parentKey) {
            return jsonResponse(400, { error: "PARENT_KEY_NOT_PROVIDED" });
          }
          if (!file) {
            return jsonResponse(400, { error: "FILE_NOT_PROVIDED" });
          }
          if (!file.toLowerCase().endsWith(".md")) {
            return jsonResponse(400, { error: "ONLY_MARKDOWN_FILES_ALLOWED" });
          }

          const parent = await Zotero.Items.getByLibraryAndKeyAsync(
            Zotero.Libraries.userLibraryID,
            parentKey
          );
          if (!parent) {
            return jsonResponse(404, { error: "PARENT_NOT_FOUND", parentKey });
          }
          if (parent.isAttachment()) {
            return jsonResponse(400, { error: "PARENT_IS_ATTACHMENT", parentKey });
          }

          if (updateAttachmentKey) {
            const attachment = await Zotero.Items.getByLibraryAndKeyAsync(
              Zotero.Libraries.userLibraryID,
              updateAttachmentKey
            );
            if (!attachment || !attachment.isAttachment()) {
              return jsonResponse(404, { error: "ATTACHMENT_NOT_FOUND", attachmentKey: updateAttachmentKey });
            }
            if (attachment.parentID !== parent.id) {
              return jsonResponse(400, {
                error: "ATTACHMENT_PARENT_MISMATCH",
                attachmentKey: updateAttachmentKey,
                parentKey
              });
            }
            attachment.setField("title", title || PathUtils.filename(file));
            attachment.attachmentPath = file;
            await attachment.saveTx();
            return jsonResponse(200, {
              attached: true,
              updated: true,
              alreadyAttached: false,
              attachmentKey: attachment.key,
              parentKey,
              file
            });
          }

          const targetPath = normalizePath(file);
          const attachmentIDs = parent.getAttachments();
          for (const attachmentID of attachmentIDs) {
            const attachment = await Zotero.Items.getAsync(attachmentID);
            if (!attachment || !attachment.isAttachment()) {
              continue;
            }
            const existingPath = attachment.getFilePath && attachment.getFilePath();
            if (existingPath && normalizePath(existingPath) === targetPath) {
              return jsonResponse(200, {
                attached: false,
                alreadyAttached: true,
                attachmentKey: attachment.key,
                parentKey,
                file
              });
            }
          }

          const item = await Zotero.Attachments.linkFromFile({
            file,
            parentItemID: parent.id,
            title: title || PathUtils.filename(file),
            contentType
          });

          return jsonResponse(201, {
            attached: true,
            alreadyAttached: false,
            attachmentKey: item.key,
            parentKey,
            file
          });
        }
        catch (e) {
          Zotero.logError(e);
          return jsonResponse(500, {
            error: "ATTACH_LINKED_FILE_FAILED",
            message: String(e && e.message || e)
          });
        }
      }
    };

    Zotero.Server.Endpoints[this.endpoint] = BridgeEndpoint;
    Zotero.debug("Claude Zotero Bridge registered " + this.endpoint);
  },

  registerMenus() {
    const windows = Zotero.getMainWindows ? Zotero.getMainWindows() : [Zotero.getMainWindow()];
    for (const win of windows) {
      if (win && win.document) {
        this.registerMenuForWindow(win);
      }
    }
  },

  registerMenuForWindow(win) {
    const doc = win.document;
    const popup = doc.querySelector("#zotero-itemmenu");
    if (!popup || doc.querySelector("#claude-zotero-bridge-read-menu")) {
      return;
    }

    const menu = createXULElement(doc, "menu");
    menu.setAttribute("id", "claude-zotero-bridge-read-menu");
    menu.setAttribute("label", "一键阅读");
    menu.setAttribute("class", "menuitem-iconic");
    menu.setAttribute("image", "chrome://claude-zotero-bridge/content/icons/bridge.svg");

    const subPopup = createXULElement(doc, "menupopup");
    subPopup.setAttribute("id", "claude-zotero-bridge-read-popup");

    for (const mode of ["quickread", "deepread"]) {
      const item = createXULElement(doc, "menuitem");
      item.setAttribute("id", "claude-zotero-bridge-read-" + mode);
      item.setAttribute("data-claude-reading-mode", mode);
      item.setAttribute("label", this.modes[mode].label);
      item.addEventListener("command", () => {
        this.runReadingMode(mode).catch((e) => {
          Zotero.logError(e);
          this.showMessage("一键阅读失败", readableError(e), 8000);
        });
      });
      subPopup.appendChild(item);
      this.menuElements.push(item);
    }

    const separator = createXULElement(doc, "menuseparator");
    subPopup.appendChild(separator);
    this.menuElements.push(separator);

    for (const backendId of ["claude", "codex"]) {
      const engineItem = createXULElement(doc, "menuitem");
      engineItem.setAttribute("id", "claude-zotero-bridge-backend-" + backendId);
      engineItem.setAttribute("data-claude-backend", backendId);
      engineItem.setAttribute("name", "claude-zotero-bridge-backend-group");
      engineItem.setAttribute("label", "阅读引擎：" + this.backends[backendId].label);
      engineItem.addEventListener("command", () => {
        this.setPref("backend", backendId);
        this.showMessage(
          "阅读引擎已切换",
          "后续一键阅读将使用 " + this.backends[backendId].label + " 执行。", 4000
        );
      });
      subPopup.appendChild(engineItem);
      this.menuElements.push(engineItem);
    }

    const engineSeparator = createXULElement(doc, "menuseparator");
    subPopup.appendChild(engineSeparator);
    this.menuElements.push(engineSeparator);

    const loginItem = createXULElement(doc, "menuitem");
    loginItem.setAttribute("id", "claude-zotero-bridge-login");
    loginItem.addEventListener("command", () => {
      this.runBackendStatusAssistant().catch((e) => {
        Zotero.logError(e);
        this.showMessage(this.getBackend().label + " 状态检查失败", readableError(e), 10000);
      });
    });
    subPopup.appendChild(loginItem);
    this.menuElements.push(loginItem);

    menu.appendChild(subPopup);
    popup.appendChild(menu);
    this.menuElements.push(menu);

    const onShowing = () => {
      const selected = this.getSelectedItems();
      const available = selected.length > 0;
      const modeItems = subPopup.querySelectorAll("[data-claude-reading-mode]");
      if (available) {
        for (const item of modeItems) {
          item.removeAttribute("disabled");
        }
      }
      else {
        for (const item of modeItems) {
          item.setAttribute("disabled", "true");
        }
      }
      const backend = this.getBackend();
      for (const engineItem of subPopup.querySelectorAll("[data-claude-backend]")) {
        if (engineItem.getAttribute("data-claude-backend") === backend.id) {
          engineItem.setAttribute("checked", "true");
        }
        else {
          engineItem.removeAttribute("checked");
        }
      }
      loginItem.setAttribute("label", "检查 " + backend.label + " 状态...");
    };
    popup.addEventListener("popupshowing", onShowing);
    this.menuListeners.push({ popup, onShowing });
  },

  async runReadingMode(mode) {
    const modeSpec = this.modes[mode];
    if (!modeSpec) {
      throw new Error("未知阅读模式：" + mode);
    }

    const selection = await this.resolveSelectedPdfTargets();
    const targets = selection.targets;
    if (!targets.length) {
      throw new Error([
        "未找到可阅读的 PDF 附件。请右键选择文献条目或 PDF 附件。",
        selection.skipped.length ? "" : null,
        selection.skipped.length ? "跳过项：" : null,
        selection.skipped.join("\n")
      ].filter(Boolean).join("\n"));
    }

    const progress = this.showProgress(
      "一键阅读",
      "准备检查阅读引擎状态"
    );
    const summary = {
      done: [],
      skipped: selection.skipped.slice(),
      failed: []
    };

    const backend = this.getBackend();
    const configuredClaudePath = this.getPref(backend.cliPref, backend.defaultCli);
    const claudePath = resolveCliPath(configuredClaudePath);
    try {
      updateProgress(progress, "正在检查 " + backend.label + " 配置", {
        current: 0,
        total: targets.length
      });
      await this.ensureBackendReady(backend, configuredClaudePath, claudePath);
    }
    catch (e) {
      updateProgress(progress, readableError(e), {
        current: 0,
        total: targets.length,
        failed: true
      });
      closeProgress(progress, 15000);
      return;
    }

    const cacheRoot = normalizeLocalPath(getCacheRoot());
    await ensureDirectory(cacheRoot);
    await ensureDirectory(cacheRoot + "\\uv-cache");
    await ensureDirectory(cacheRoot + "\\uv-python");
    await ensurePythonShim(cacheRoot);

    for (let index = 0; index < targets.length; index++) {
      const target = targets[index];
      const label = targetLabel(target);
      const notePath = noteMarkdownPath(target.pdfPath, mode);
      if (fileExists(notePath)) {
        summary.skipped.push(label + "：已存在 " + notePath);
        updateProgress(progress, batchProgressLine(index + 1, targets.length, "跳过已读：" + label), {
          current: index + 1,
          total: targets.length
        });
        continue;
      }

      updateProgress(progress, batchProgressLine(index + 1, targets.length, "正在阅读：" + label), {
        current: index + 1,
        total: targets.length
      });
      try {
        await this.runSingleReadingTarget({
          mode,
          target,
          backend,
          configuredClaudePath,
          claudePath,
          cacheRoot,
          progress
        });
        summary.done.push(label + "：" + notePath);
        updateProgress(progress, batchProgressLine(index + 1, targets.length, "完成：" + label), {
          current: index + 1,
          total: targets.length
        });
      }
      catch (e) {
        Zotero.logError(e);
        summary.failed.push(label + "：" + readableError(e));
        updateProgress(progress, batchProgressLine(index + 1, targets.length, "失败，继续下一篇：" + label), {
          current: index + 1,
          total: targets.length,
          failed: true
        });
      }
    }

    const finalSummary = buildBatchSummary(modeSpec.label, summary);
    updateProgress(progress, finalSummary, {
      current: targets.length,
      total: targets.length,
      failed: summary.failed.length > 0
    });
    closeProgress(progress, summary.failed.length ? 12000 : 3000);

    if (summary.failed.length && !summary.done.length && !summary.skipped.length) {
      throw new Error(buildBatchSummary(modeSpec.label, summary));
    }
  },

  async runSingleReadingTarget(context) {
    const target = context.target;
    const pdfDir = parentDir(target.pdfPath);
    const workspace = this.getPref("workspace", pdfDir);
    const logPath = buildLogPath(pdfDir, context.mode);
    const mineruLogPath = buildMineruLogPath(pdfDir, context.mode);
    const promptPath = buildPromptPath(pdfDir, context.mode);
    const runnerPath = buildRunnerPath(pdfDir, context.mode);
    const env = buildBridgeEnv(context.cacheRoot, context.backend);
    const status = {
      logPath,
      mineruLogPath,
      statusPath: buildStatusPath(target.pdfPath, context.mode),
      sourceMdPath: sourceMarkdownPath(target.pdfPath),
      noteMdPath: noteMarkdownPath(target.pdfPath, context.mode),
      backend: context.backend.id,
      engineLabel: context.backend.label,
      skillRoot: "",
      mineruScriptPath: ""
    };
    const monitor = startProgressMonitor(context.progress, status);

    try {
      await writeReadingStatus(status.statusPath, buildReadingStatusPayload("starting", context, status));
      const preprocess = await this.ensureSourceMarkdown(context, status, env);
      // ensureSourceMarkdown only resolves the skill root when it actually runs MinerU;
      // resolve it here too so the prompt can always point at the rules directory
      // (Codex has no skill-discovery mechanism and needs the absolute path).
      if (!status.skillRoot) {
        try {
          const skill = resolveSkillRoot(this.getPref("skillRoot", ""));
          status.skillRoot = skill.root;
          status.mineruScriptPath = skill.mineruScriptPath;
        }
        catch (e) {
          // Tolerated: source markdown already exists, MinerU script is not needed.
        }
      }
      const prompt = this.buildPrompt(context.mode, target, context.cacheRoot, preprocess, status.skillRoot);
      await IOUtils.writeUTF8(promptPath, prompt);

      const args = context.backend.id === "codex"
        ? [
          // codex exec reads the prompt from stdin when no positional prompt is given;
          // the runner script already wires `< prompt.txt > log 2>&1`.
          // Sandbox/approvals are bypassed to mirror claude's --dangerously-skip-permissions.
          "exec",
          "--dangerously-bypass-approvals-and-sandbox",
          "--skip-git-repo-check",
          "-C", workspace
        ]
        : [
          "-p",
          "--dangerously-skip-permissions",
          "--add-dir", pdfDir,
          "--add-dir", context.cacheRoot,
          "--output-format", "text"
        ];
      const invocation = await buildExecInvocation(context.claudePath, args, promptPath, logPath, env, runnerPath, workspace);
      Zotero.debug("Claude Zotero Bridge launching (" + context.backend.label + "): " + invocation.path + " " + invocation.args.join(" "));
      await writeReadingStatus(status.statusPath, buildReadingStatusPayload("claude_running", context, Object.assign({}, status, preprocess)));
      await Zotero.Utilities.Internal.exec(invocation.path, invocation.args);
      const logInfo = inspectClaudeLog(logPath);
      if (!fileExists(status.noteMdPath)) {
        const noteBody = logInfo.noteBody;
        if (!noteBody) {
          throw new Error(context.backend.label + " 任务已结束，但未找到阅读笔记文件，也未在日志中找到阅读笔记标记块：" + status.noteMdPath);
        }
        await IOUtils.writeUTF8(status.noteMdPath, noteBody.replace(/\s+$/, "") + "\n");
      }
      if (!fileExists(status.noteMdPath)) {
        throw new Error("阅读笔记写入失败，未找到文件：" + status.noteMdPath);
      }
      await this.attachNoteToParent(target.parentItem, status.noteMdPath, context.mode);
      await writeReadingStatus(status.statusPath, buildReadingStatusPayload(preprocess.fallback ? "completed_with_fallback" : "completed", context, Object.assign({}, status, preprocess, {
        zoteroLinked: true,
        noteBlockCount: logInfo.noteBlockCount,
        rawNoteMarkerBlockCount: logInfo.rawNoteMarkerBlockCount,
        noteMarkerWarning: logInfo.noteMarkerWarning,
        transportWarning: logInfo.transportWarning
      })));
      await cleanupArtifactsAfterSuccess(target.pdfPath, pdfDir, context.mode, this.getPref("cleanupLogs", "true") === "true");
    }
    catch (e) {
      await writeReadingStatus(status.statusPath, buildReadingStatusPayload("failed", context, Object.assign({}, status, {
        error: readableError(e)
      })));
      const failure = buildFailureMessage({
        backend: context.backend,
        configuredClaudePath: context.configuredClaudePath,
        claudePath: context.claudePath,
        logPath,
        error: e
      });
      throw new Error(failure.message);
    }
    finally {
      stopProgressMonitor(monitor);
      await removeFileIgnoreMissing(promptPath);
      await removeFileIgnoreMissing(runnerPath);
    }
  },

  async ensureSourceMarkdown(context, status, env) {
    if (fileExists(status.sourceMdPath)) {
      return {
        sourceMarkdownExists: true,
        mineruRan: false,
        mineruDownloadFailure: false,
        fallback: false,
        fallbackDigest: ""
      };
    }

    const skill = resolveSkillRoot(this.getPref("skillRoot", ""));
    status.skillRoot = skill.root;
    status.mineruScriptPath = skill.mineruScriptPath;
    await writeReadingStatus(status.statusPath, buildReadingStatusPayload("mineru_running", context, status));
    const args = [
      "run",
      "--python", "3.12",
      "python",
      skill.mineruScriptPath,
      context.target.pdfPath,
      "--json-summary",
      "--download-retries", "5",
      "--download-retry-delay", "8"
    ];
    const mineruRunnerPath = buildTempPath("mineru-parse", ".runner.vbs");
    let mineruError = "";
    try {
      const invocation = await buildShellInvocation("uv", args, status.mineruLogPath, env, mineruRunnerPath);
      await Zotero.Utilities.Internal.exec(invocation.path, invocation.args);
    }
    catch (e) {
      mineruError = readableError(e);
    }
    finally {
      await removeFileIgnoreMissing(mineruRunnerPath);
    }

    if (fileExists(status.sourceMdPath)) {
      return {
        sourceMarkdownExists: true,
        mineruRan: true,
        mineruDownloadFailure: false,
        fallback: false,
        fallbackDigest: ""
      };
    }

    const mineruLog = readLog(status.mineruLogPath);
    const mineruDownloadFailure = isMineruDownloadFailure(mineruLog);
    if (context.mode === "quickread") {
      const fallbackDigest = buildZoteroFullTextDigest(parentDir(context.target.pdfPath));
      if (fallbackDigest) {
        const fallback = {
          sourceMarkdownExists: false,
          mineruRan: true,
          mineruDownloadFailure,
          fallback: true,
          fallbackReason: "MinerU failed; quickread used Zotero full-text cache.",
          fallbackDigest
        };
        await writeReadingStatus(status.statusPath, buildReadingStatusPayload("mineru_failed_quickread_fallback", context, Object.assign({}, status, fallback, {
          error: mineruError || lastNonEmptyLine(mineruLog)
        })));
        return fallback;
      }
    }

    await writeReadingStatus(status.statusPath, buildReadingStatusPayload("mineru_failed", context, Object.assign({}, status, {
      sourceMarkdownExists: false,
      mineruRan: true,
      mineruDownloadFailure,
      error: mineruError || lastNonEmptyLine(mineruLog)
    })));
    throw new Error("MinerU failed before " + context.backend.label + " reading. See log: " + status.mineruLogPath);
  },

  async ensureBackendReady(backend, configuredClaudePath, claudePath) {
    const status = await runBackendProbe(backend, claudePath);
    if (!status.ok) {
      // Tailor the hint to whatever the probe actually saw, so the user gets a useful
      // message instead of a generic "reinstall everything" checklist.
      let hint;
      if (status.error && /timed out/i.test(status.error)) {
        hint = [
          "探针超时（30 秒内 " + backend.label + " 进程未退出）。",
          "最常见原因是模型网关响应极慢或卡死，可稍后重试；",
          backend.id === "codex"
            ? "如果反复出现，请检查 ~/.codex/config.toml 中模型提供方的网络可达性，或更换提供方/API Key。"
            : "如果反复出现，请检查 ANTHROPIC_BASE_URL 的网络可达性，或更换网关/API Key。"
        ].join("\n");
      }
      else if (status.error && /first-run onboarding/i.test(status.error)) {
        hint = [
          backend.label + " 进程没有任何输出，可能是首次运行尚未完成初始化。",
          "请打开一个终端，运行 `" + backend.defaultCli + "` 进入交互模式完成首次设置后退出，再回到 Zotero 重试。"
        ].join("\n");
      }
      else if (status.error && /overloaded_error|访问量过大|稍后再试|rate_limit|529|429|限流/i.test(status.error)) {
        hint = [
          "模型网关返回限流/过载（529/429）。",
          "请稍后重试，或登录网关后台查看账户额度和模型可用性。"
        ].join("\n");
      }
      else if (status.error && /authentication|auth|认证|鉴权|401|403|invalid api key|not logged in|login/i.test(status.error)) {
        hint = [
          "模型网关/CLI 返回鉴权失败（401/403）或未登录。",
          backend.id === "codex"
            ? "请运行 `codex login` 或检查 ~/.codex/auth.json；第三方提供方请检查 config.toml 中的 API Key 配置。"
            : "请确认 ~/.claude/settings.json 的 env 块里 ANTHROPIC_AUTH_TOKEN 配置正确且未过期；必要时去网关后台重新生成。"
        ].join("\n");
      }
      else {
        hint = [
          "请确认：",
          "1. 已安装 " + backend.label + " CLI（`" + backend.defaultCli + " --version` 应能输出版本号）。",
          backend.id === "codex"
            ? "2. 已完成 codex 登录或配置 ~/.codex/config.toml（模型提供方）与 ~/.codex/auth.json。"
            : "2. 已在 ~/.claude/settings.json 的 env 块里配置 ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN / ANTHROPIC_MODEL。bridge 会自动读取并注入子进程。",
          "3. 首次使用 CLI 时，请先在终端运行 `" + backend.defaultCli + "` 完成初始化。"
        ].join("\n");
      }

      throw new Error([
        backend.label + " 探针调用失败：" + (status.error || "未返回有效输出"),
        "",
        hint,
        "",
        "当前 CLI 配置：" + configuredClaudePath,
        "实际执行路径：" + claudePath,
        "探针日志：" + status.logPath,
        status.output ? "日志末尾：" + lastNonEmptyLine(status.output) : "",
        "",
        "可在终端手动运行： " + quoteWindowsCommand([claudePath].concat(backend.manualTestArgs))
      ].filter(Boolean).join("\n"));
    }
  },

  async attachNoteToParent(parentItem, notePath, mode) {
    if (!parentItem || !notePath || !fileExists(notePath)) {
      return null;
    }

    const targetPath = normalizePath(notePath);
    const attachmentIDs = parentItem.getAttachments ? parentItem.getAttachments() : [];
    for (const attachmentID of attachmentIDs) {
      const attachment = await Zotero.Items.getAsync(attachmentID);
      if (!attachment || !attachment.isAttachment()) {
        continue;
      }
      const existingPath = attachment.getFilePath && attachment.getFilePath();
      if (existingPath && normalizePath(existingPath) === targetPath) {
        return attachment;
      }
    }

    const title = this.noteAttachmentTitle(parentItem, mode);
    return Zotero.Attachments.linkFromFile({
      file: notePath,
      parentItemID: parentItem.id,
      title,
      contentType: "text/markdown"
    });
  },

  noteAttachmentTitle(parentItem, mode) {
    const modeSpec = this.modes[mode];
    const prefix = modeSpec ? modeSpec.label + "笔记" : "阅读笔记";
    const title = parentItem && parentItem.getField ? parentItem.getField("title") : "";
    return title ? prefix + " - " + title : prefix;
  },

  async runBackendStatusAssistant() {
    const backend = this.getBackend();
    const configuredClaudePath = this.getPref(backend.cliPref, backend.defaultCli);
    const claudePath = resolveCliPath(configuredClaudePath, backend.defaultCli);
    const status = await runBackendProbe(backend, claudePath);

    if (status.ok) {
      this.showMessage(
        backend.label + " 可用",
        [
          backend.label + " CLI 探针调用成功，可以使用。",
          "",
          "当前 CLI 配置：" + configuredClaudePath,
          "实际执行路径：" + claudePath,
          "",
          "配置来源：" + backend.configHint,
          backend.id === "codex" ? describeCodexConfig() : describeClaudeSettingsEnv(),
          "",
          status.output.trim()
        ].join("\n"),
        7000
      );
      return;
    }

    this.showMessage(
      backend.label + " 不可用",
      [
        backend.label + " CLI 探针调用失败：" + (status.error || "未返回有效输出"),
        "",
        "当前 CLI 配置：" + configuredClaudePath,
        "实际执行路径：" + claudePath,
        "探针日志：" + status.logPath,
        status.output ? "日志末尾：" + lastNonEmptyLine(status.output) : "",
        "",
        "配置来源：" + backend.configHint,
        backend.id === "codex" ? describeCodexConfig() : describeClaudeSettingsEnv(),
        "",
        backend.id === "codex"
          ? [
            "Codex 常见失败原因：",
            "  • 未登录 → 终端运行 `codex login`（或配置 ~/.codex/auth.json 的 OPENAI_API_KEY）",
            "  • 第三方提供方 → 检查 ~/.codex/config.toml 的 model_providers 与 env_key 对应变量",
            "  • 网关限流/过载（529/429）→ 稍后重试，或换 API Key",
            "  • 探针超时（30s 无响应）→ 提供方 baseUrl 不可达或网络代理问题"
          ].join("\n")
          : [
            "本工具链默认使用第三方模型（如 GLM）。常见失败原因：",
            "  • 网关限流/过载（529/429）→ 稍后重试，或换 API Key",
            "  • 鉴权失败（401/403）→ settings.json 里 ANTHROPIC_AUTH_TOKEN 错或过期",
            "  • 探针超时（30s 无响应）→ ANTHROPIC_BASE_URL 不可达或网络代理问题",
            "  • 无输出 → claude 首次运行未完成 onboarding，请先在终端跑一次 `claude`",
            "",
            "修改 ~/.claude/settings.json 的 env 块即可，无需再去同步 Windows 注册表环境变量。"
          ].join("\n"),
        "",
        "可在终端手动运行： " + quoteWindowsCommand([claudePath].concat(backend.manualTestArgs))
      ].filter(Boolean).join("\n"),
      20000
    );
  },

  buildPrompt(mode, target, cacheRoot, preprocess, skillRoot) {
    const modeSpec = this.modes[mode];
    const pdfPath = target.pdfPath;
    const pdfDir = parentDir(pdfPath);
    const sourceMd = sourceMarkdownPath(pdfPath);
    const noteMd = noteMarkdownPath(pdfPath, mode);
    const mineruDir = String(pdfPath).replace(/\.pdf$/i, "_mineru");
    const quickreadDigest = mode === "quickread" ? buildQuickreadSourceDigest(sourceMd) : "";
    const fallbackDigest = preprocess && preprocess.fallbackDigest ? preprocess.fallbackDigest : "";
    const zoteroMetadata = collectZoteroItemMetadata(target.parentItem);
    const metadataLines = formatZoteroMetadataLines(zoteroMetadata);
    const metadataRules = metadataLines.length ? [
      "元数据使用规则：上方 Zotero 条目元数据由插件直接从用户文献库读取，视为权威元信息。",
      "笔记中的论文基本信息（作者、发表年份、发表期刊或会议、DOI、论文链接、页码、出版商等）必须优先采用这些值；不要因为 PDF 正文没有就写\"论文未说明\"。",
      "仅当 Zotero 元数据和论文 PDF 都没有某字段时，才写\"论文未说明\"。",
      "元数据与 PDF 内容不一致时，按 Zotero 元数据填写，并在笔记元信息处简要标注差异。"
    ] : [];
    const quickreadRules = mode === "quickread" ? [
      "快读边界：快读是结构化筛选笔记，不是简陋摘要，也不替代精读。",
      "快读应保留研究问题、主要方法、主要结论、相关性判断、是否值得精读、判断理由、后续精读回查建议。",
      "快读正文建议约 1500-2500 中文字；高相关论文可略长，低相关论文应更短。",
      "源 Markdown 已存在且下方提供“快读材料摘录”时，直接基于摘录生成笔记；不要再完整读取源 Markdown。",
      "只有摘录乱码、缺失摘要/结论或明显无法支撑判断时，才允许对源 Markdown 做一次有界补读；不要把整篇 Markdown 输出到日志。",
      "快读默认不检查 _mineru 目录；只有 Markdown 无法支撑判断时，才允许回查一次。",
      "快读通常不嵌入图片；只有某张图直接影响相关性判断、方法判断或是否值得精读时，才嵌入该关键图并说明原因。",
      "快读禁止逐图逐表解释、公式重建、系统证据链整理和多轮关键词探索。",
      "快读笔记也必须包含“保存前自检”小节：检查中文 UTF-8、frontmatter、快读边界、关键图路径（若有）和后续回查建议。",
      "写入阅读笔记后只检查目标笔记文件是否存在；不要预览、二次读取或继续润色输出文件。"
    ] : [];
    const richReadingRules = mode === "deepread" ? [
      "精读角色：你是\"第一性原理思考者 + 顶级生信/机器学习论文审稿人 + 论文复现工程师\"。",
      "精读严格遵循 references/deepread.md 的 0–14 节结构（论文基本信息 / 一句话概括 / Task / Challenge & Motivation / Insight & Novelty / Method / Experiments / Biological Interpretation / Strengths / Weaknesses / 与已有工作关系 / 可复现性与复现路线 / 对自己研究的启发 / 审稿人评价 / 术语表）。不要改一级标题文字，不要合并节，不要漏节。",
      "第 0 节论文基本信息：优先采用上方注入的 Zotero 条目元数据（会议/期刊、年份、DOI、URL、页码、出版商等）；PDF 未载但 Zotero 元数据有的字段，不得写\"论文未说明\"。",
      "图表就地解读：不要单设\"逐图逐表\"章节。动机/任务示意图放进 Challenge & Motivation，架构图和模块细节图放进 Method 的对应小节，主实验与消融图表放进 Experiments 的 6.4/6.5/6.6，可视化对比图放进 6.7，生物学结果图放进 Biological Interpretation，与已有方法对比图放进与已有工作关系。每张关键图在所在小节内说明图中内容、panel 含义、作者想证明什么、是否支撑结论。位置精度：图片必须插在首次引用它的那段论述的紧邻处（段前或段后）；图表归属以它实际支撑的小节为准，不按论文出现顺序；禁止把多张图统一堆在小节或章节末尾凑数。",
      "图像策略：按论文证据需要选择关键图，不设置固定嵌图数量。",
      "必须检查源 Markdown 图片链接和 _mineru/images 资源；不能只根据图号概括图表。",
      "关键图表解读不能只列图号，必须说明图回答了什么问题、支撑什么结论、在论文论证链中处于什么位置。",
      "Strengths 与 Weaknesses 每条只写三要素（一句话概括 / 论文依据 / 你的判断），不要填表式凑字段。",
      "第 13 节审稿人评价只写 Summary / Questions for Authors / Overall Assessment；优点与局限引用第 8/9 节节号即可，不要复述。",
      "识别关键表格和参数表，避免漏掉实验条件、模型参数、评价指标和对照结果。",
      "公式规则：行内公式必须使用 $...$，独立公式使用成对 $$ 块；禁止输出裸露的 \\(...\\)、\\[...\\]、\\times、\\mathrm、^、_ 等 LaTeX 片段。",
      "Markdown 表格单元格里如需写核素、数量级或单位，也必须用行内公式，例如 $^{60}\\mathrm{Co}$、$2.48 \\times 10^7\\ \\mathrm{Bq}$、$\\mu\\mathrm{Sv}/\\mathrm{h}$。",
      "不要把完整公式、判据、模型方程或评价指标写进 Markdown 表格单元格；表格里只放短标签、数值、单位、变量名或公式编号，完整公式必须放在表格外的独立 $$ 块中。",
      "保存前检查全文不得残留裸露的 \\times、\\mathrm、\\boldsymbol 或未包裹的上标表达。",
      "对 MinerU 识别出的公式做轻度清理，尤其是松散空格的核素、上下标和矩阵表达；同时解释公式在论证链中的作用。",
      "关键结论后尽量保留源证据锚点，例如 Figure、Table、公式、Methods 小节、Results 段落或 caption。",
      "记录 MinerU/OCR 解析风险：公式识别异常、图表切分错误、caption 不完整、表格丢列、图片路径缺失或中文/英文编码异常。",
      "所有结论必须能在论文中找到依据；论文未说明的字段（代码仓库 / 数据集等）一律写\"论文未说明\"，严禁编造；DOI、venue、URL 等元信息字段按上方 Zotero 元数据规则处理。",
      "区分\"作者原文结论\"和\"你自己作为审稿人/复现工程师的分析\"；后者要明确标注。",
      "精读笔记必须包含\"保存前自检\"小节（或等价的质量控制清单），并真的逐项过一遍。",
      "保存前自检：中文应为可读 UTF-8，嵌入图片路径应能相对笔记位置解析，独立公式应使用成对 $$，图表说明应包含证据作用，Markdown 表格内不得承载完整公式。笔记物理文件名由桥接器固定为 <pdfstem>_deepread.md；忽略用户原始 prompt 里\"论文第一作者_年份_关键词_阅读笔记.md\"的命名规则，frontmatter/正文 H1 也不要用该格式作为 document title。"
    ] : [];

    return [
      "执行 Zotero PDF 一键阅读任务。不要探索 Zotero 写入 API；不要尝试创建 Zotero 条目；Zotero 插件会在阅读引擎结束后自动挂回笔记。",
      "",
      "阅读模式：" + modeSpec.label,
      "内部命令：" + mode,
      "模式要求：" + modeSpec.instruction,
      skillRoot ? "阅读规则目录（优先读取其中对应模式的规则文件）: " + skillRoot + "\\references\\" : "",
      "",
      "Zotero parent item key: " + target.parentItem.key,
      "Zotero PDF attachment key: " + target.pdfAttachment.key,
      "PDF 本地路径: " + pdfPath,
      "PDF 目录: " + pdfDir,
      "源 Markdown 目标路径: " + sourceMd,
      "MinerU 输出目录目标路径: " + mineruDir,
      "阅读笔记目标路径: " + noteMd,
      "",
      metadataLines.length ? "Zotero 条目元数据（插件直接从 Zotero 库读取，权威可靠）：" : "",
      ...metadataLines,
      metadataLines.length ? "" : "",
      ...metadataRules,
      metadataLines.length ? "" : "",
      quickreadRules.length ? "快读模式约束：" : "",
      ...quickreadRules,
      quickreadRules.length ? "" : "",
      richReadingRules.length ? "精读质量约束：" : "",
      ...richReadingRules,
      richReadingRules.length ? "" : "",
      quickreadDigest ? "快读材料摘录（插件已从源 Markdown 有界提取；优先使用这部分，不要再完整读取源 Markdown）：" : "",
      quickreadDigest,
      quickreadDigest ? "" : "",
      fallbackDigest ? "降级快读材料摘录（MinerU 未生成 Markdown；只能用于快读筛选，必须在 frontmatter 和正文中标注 degraded_fallback: true）：" : "",
      fallbackDigest,
      fallbackDigest ? "" : "",
      "执行要求：",
      "1. MinerU preprocessing has already been handled by the Zotero bridge before this run. Do not run MinerU, uv, Python parsing scripts, curl, Node, or any PDF parser.",
      "2. If the source Markdown exists, read it with bounded reads only. Do not dump the full Markdown into the log.",
      "3. If a degraded quickread digest is provided above, use only that digest and clearly mark the note as degraded fallback. Deepread should never run without source Markdown.",
      "4. 不要运行写入脚本，不要创建临时正文文件，不要把正文放进 PowerShell 命令。",
      "5. 最终回复必须包含完整阅读笔记，并且只输出一次下面的标记块；插件会在阅读引擎结束后从日志提取并写入目标路径：" + noteMd,
      "   ::claude-zotero-note-start::",
      "   <这里放完整 Markdown 阅读笔记，必须包含 YAML frontmatter>",
      "   ::claude-zotero-note-end::",
      "6. 标记块之外只返回简短结果：源 Markdown 路径、MinerU 输出目录路径、阅读笔记路径。",
      "7. 不要预览、二次读取或继续润色输出文件。",
      "8. 不要调用 Zotero helper、不要请求 Zotero local API 写入、不要检查 attach-linked-file；插件会自动挂回。",
      "9. 插件负责写入阅读笔记；如果你自己写文件，会让日志变脏。"
    ].filter((line) => line !== "").join("\n");
  },

  getSelectedItems() {
    try {
      const pane = Zotero.getActiveZoteroPane && Zotero.getActiveZoteroPane();
      if (pane && pane.getSelectedItems) {
        return pane.getSelectedItems() || [];
      }
    }
    catch (e) {
      Zotero.logError(e);
    }
    return [];
  },

  isPotentialReadingTarget(item) {
    if (!item) {
      return false;
    }
    if (item.isAttachment && item.isAttachment()) {
      return this.isPdfAttachment(item);
    }
    return item.isRegularItem && item.isRegularItem();
  },

  async resolveSelectedPdfTargets() {
    const selected = this.getSelectedItems();
    const targets = [];
    const skipped = [];
    const seen = new Set();

    for (const item of selected) {
      try {
        const target = await this.resolvePdfTarget(item);
        if (!target) {
          skipped.push(itemLabel(item) + "：未找到 PDF 附件");
          continue;
        }
        const key = target.pdfAttachment.key || normalizePath(target.pdfPath);
        if (seen.has(key)) {
          skipped.push(targetLabel(target) + "：重复选择，已跳过");
          continue;
        }
        seen.add(key);
        targets.push(target);
      }
      catch (e) {
        skipped.push(itemLabel(item) + "：" + readableError(e));
      }
    }
    return { targets, skipped };
  },

  async resolvePdfTarget(item) {
    if (!item) {
      return null;
    }

    if (item.isAttachment && item.isAttachment()) {
      if (!this.isPdfAttachment(item)) {
        return null;
      }
      const parentID = item.parentItemID;
      if (!parentID) {
        throw new Error("该 PDF 附件没有父文献条目。");
      }
      const parentItem = await Zotero.Items.getAsync(parentID);
      const pdfPath = item.getFilePath && item.getFilePath();
      if (!pdfPath) {
        throw new Error("无法取得 PDF 本地路径。");
      }
      return { parentItem, pdfAttachment: item, pdfPath };
    }

    if (!(item.isRegularItem && item.isRegularItem())) {
      return null;
    }

    const attachmentIDs = item.getAttachments ? item.getAttachments() : [];
    for (const attachmentID of attachmentIDs) {
      const attachment = await Zotero.Items.getAsync(attachmentID);
      if (!attachment || !this.isPdfAttachment(attachment)) {
        continue;
      }
      const pdfPath = attachment.getFilePath && attachment.getFilePath();
      if (pdfPath) {
        return { parentItem: item, pdfAttachment: attachment, pdfPath };
      }
    }
    return null;
  },

  isPdfAttachment(item) {
    if (!item || !(item.isAttachment && item.isAttachment())) {
      return false;
    }
    const contentType = String(item.attachmentContentType || "").toLowerCase();
    if (contentType === "application/pdf") {
      return true;
    }
    const path = item.getFilePath && item.getFilePath();
    return Boolean(path && path.toLowerCase().endsWith(".pdf"));
  },

  getBackend() {
    const id = this.getPref("backend", "claude");
    return this.backends[id] || this.backends.claude;
  },

  getPref(name, fallback) {
    const fullName = "extensions.claudeZoteroBridge." + name;
    try {
      const value = Zotero.Prefs.get(fullName, true);
      if (value !== undefined && value !== null && String(value).trim()) {
        return String(value).trim();
      }
    }
    catch (e) {
      Zotero.logError(e);
    }
    return fallback;
  },

  setPref(name, value) {
    const fullName = "extensions.claudeZoteroBridge." + name;
    try {
      Zotero.Prefs.set(fullName, String(value || ""), true);
    }
    catch (e) {
      Zotero.logError(e);
    }
  },

  showMessage(title, message, timeout) {
    try {
      const progress = new Zotero.ProgressWindow();
      progress.changeHeadline(title);
      progress.addDescription(message);
      progress.show();
      progress.startCloseTimer(timeout || 4000);
    }
    catch (e) {
      try {
        Zotero.getMainWindow().alert(title + "\n\n" + message);
      }
      catch (inner) {
        Zotero.logError(e);
        Zotero.logError(inner);
      }
    }
  },

  showProgress(title, message, state) {
    try {
      return this.createInlineProgress(title, message, state);
    }
    catch (e) {
      Zotero.logError(e);
      this.showMessage(title, message, 5000);
      return null;
    }
  },

  createInlineProgress(title, message, state) {
    const win = Zotero.getMainWindow();
    const doc = win.document;
    this.closeInlineProgressNow();

    const box = createHtmlElement(doc, "div");
    box.setAttribute("id", "claude-zotero-bridge-progress");
    box.setAttribute("style", [
      "position: fixed",
      "right: 18px",
      "bottom: 18px",
      "z-index: 2147483647",
      "width: min(420px, calc(100vw - 36px))",
      "max-height: 260px",
      "box-sizing: border-box",
      "padding: 12px 12px 10px",
      "border: 1px solid rgba(20,20,20,.18)",
      "border-radius: 8px",
      "background: rgba(255,255,255,.98)",
      "box-shadow: 0 10px 30px rgba(0,0,0,.18)",
      "font: 13px/1.45 system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      "color: #1f2328"
    ].join(";"));

    const header = createHtmlElement(doc, "div");
    header.setAttribute("style", "display:flex;align-items:center;gap:8px;margin-bottom:8px;");

    const titleEl = createHtmlElement(doc, "div");
    titleEl.textContent = title;
    titleEl.setAttribute("style", "font-weight:600;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;");

    const closeButton = createHtmlElement(doc, "button");
    closeButton.setAttribute("type", "button");
    closeButton.setAttribute("aria-label", "关闭阅读进度");
    closeButton.textContent = "×";
    closeButton.setAttribute("style", [
      "width: 24px",
      "height: 24px",
      "border: 0",
      "border-radius: 4px",
      "background: transparent",
      "font-size: 20px",
      "line-height: 20px",
      "cursor: pointer",
      "color: #4b5563"
    ].join(";"));

    const detailEl = createHtmlElement(doc, "div");
    detailEl.setAttribute("style", [
      "white-space: pre-wrap",
      "overflow: auto",
      "max-height: 165px",
      "word-break: break-word"
    ].join(";"));

    header.appendChild(titleEl);
    header.appendChild(closeButton);
    box.appendChild(header);
    box.appendChild(detailEl);

    closeButton.addEventListener("click", () => {
      handle.closed = true;
      if (handle.closeTimer) {
        clearTimeout(handle.closeTimer);
      }
      this.closeInlineProgressNow(handle);
    });

    const parent = doc.body || doc.documentElement;
    parent.appendChild(box);

    const handle = {
      win,
      box,
      titleEl,
      detailEl,
      closeTimer: null,
      closed: false
    };
    this.activeProgressWidget = handle;
    updateProgress(handle, message, state || {});
    return handle;
  },

  closeInlineProgressNow(handle) {
    const target = handle || this.activeProgressWidget;
    if (!target) {
      return;
    }
    try {
      if (target.closeTimer) {
        clearTimeout(target.closeTimer);
      }
      if (target.box && target.box.parentNode) {
        target.box.parentNode.removeChild(target.box);
      }
    }
    catch (e) {
      Zotero.logError(e);
    }
    if (!handle || this.activeProgressWidget === handle) {
      this.activeProgressWidget = null;
    }
  },

  async shutdown() {
    this.closeInlineProgressNow();
    for (const entry of this.menuListeners) {
      try {
        entry.popup.removeEventListener("popupshowing", entry.onShowing);
      }
      catch (e) {
        Zotero.logError(e);
      }
    }
    this.menuListeners = [];

    for (const elem of this.menuElements.reverse()) {
      try {
        if (elem && elem.parentNode) {
          elem.parentNode.removeChild(elem);
        }
      }
      catch (e) {
        Zotero.logError(e);
      }
    }
    this.menuElements = [];

    if (this.previousEndpoint) {
      Zotero.Server.Endpoints[this.endpoint] = this.previousEndpoint;
    }
    else {
      delete Zotero.Server.Endpoints[this.endpoint];
    }
    Zotero.debug("Claude Zotero Bridge unregistered " + this.endpoint);
  }
};

function createXULElement(doc, tagName) {
  if (doc.createXULElement) {
    return doc.createXULElement(tagName);
  }
  return doc.createElement(tagName);
}

function createHtmlElement(doc, tagName) {
  return doc.createElementNS("http://www.w3.org/1999/xhtml", tagName);
}

function parentDir(path) {
  return String(path).replace(/[\\/][^\\/]*$/, "");
}

async function buildExecInvocation(commandPath, args, inputPath, logPath, env, runnerPath, cwd) {
  const command = String(commandPath || "").trim();
  if (!command) {
    throw new Error("Claude Code CLI 路径为空。");
  }

  if (Zotero.isWin) {
    const shellCommand = buildWindowsShellCommand(command, args, inputPath, logPath, env, cwd);
    await writeWindowsHiddenRunner(runnerPath, shellCommand);
    return {
      path: "C:\\Windows\\System32\\wscript.exe",
      args: ["//B", "//Nologo", runnerPath]
    };
  }

  const cdPrefix = cwd ? "cd " + quotePosixCommand([cwd]) + " && " : "";
  const shellCommand = cdPrefix + buildPosixEnvPrefix(env) +
    quotePosixCommand([command].concat(args)) +
    " < " + quotePosixCommand([inputPath]) +
    " > " + quotePosixCommand([logPath]) + " 2>&1";
  return {
    path: "/bin/sh",
    args: ["-lc", shellCommand]
  };
}

async function buildShellInvocation(commandPath, args, logPath, env, runnerPath) {
  const command = String(commandPath || "").trim();
  if (!command) {
    throw new Error("命令路径为空。");
  }

  if (Zotero.isWin) {
    const shellCommand = buildWindowsEnvPrefix(env) +
      quoteWindowsCommand([command].concat(args)) +
      " > " + quoteWindowsCommand([logPath]) + " 2>&1";
    await writeWindowsHiddenRunner(runnerPath, shellCommand);
    return {
      path: "C:\\Windows\\System32\\wscript.exe",
      args: ["//B", "//Nologo", runnerPath]
    };
  }

  const shellCommand = buildPosixEnvPrefix(env) +
    quotePosixCommand([command].concat(args)) +
    " > " + quotePosixCommand([logPath]) + " 2>&1";
  return {
    path: "/bin/sh",
    args: ["-lc", shellCommand]
  };
}

function isAbsoluteOrRelativePath(command) {
  return /[\\/]/.test(command) || /^[a-zA-Z]:/.test(command);
}

function resolveCliPath(configuredPath, defaultCommand) {
  const command = String(configuredPath || "").trim();
  if (!command) {
    return defaultCommand || "claude";
  }
  return command;
}

function resolveSkillRoot(configuredRoot) {
  const configured = normalizeLocalPath(configuredRoot);
  if (configured) {
    return validateSkillRoot(configured, "extensions.claudeZoteroBridge.skillRoot");
  }

  const envRoot = normalizeLocalPath(getEnvironment("CLAUDE_ZOTERO_READER_SKILL_ROOT"));
  if (envRoot) {
    return validateSkillRoot(envRoot, "CLAUDE_ZOTERO_READER_SKILL_ROOT");
  }

  const candidates = [];
  const home = getHomePath();
  if (home) {
    addSkillRootCandidate(candidates, home + "\\.claude\\skills\\claude-zotero-reader");
    addSkillRootCandidate(candidates, home + "\\.agents\\skills\\claude-zotero-reader");
  }

  for (const root of candidates) {
    const mineruScriptPath = root + "\\scripts\\mineru_precise_parse.py";
    if (fileExists(mineruScriptPath)) {
      return { root, mineruScriptPath };
    }
  }

  throw new Error([
    "Claude Zotero Reader skill 路径无效，未找到 scripts\\mineru_precise_parse.py。",
    "",
    "请在 Zotero 高级设置中配置：",
    "extensions.claudeZoteroBridge.skillRoot",
    "",
    "也可以设置用户环境变量：",
    "CLAUDE_ZOTERO_READER_SKILL_ROOT",
    "",
    "已检查路径：",
    candidates.length ? candidates.join("\n") : "(无)"
  ].join("\n"));
}

function validateSkillRoot(root, source) {
  const mineruScriptPath = root + "\\scripts\\mineru_precise_parse.py";
  if (fileExists(mineruScriptPath)) {
    return { root, mineruScriptPath };
  }
  throw new Error([
    "Claude Zotero Reader skill 路径无效，未找到 scripts\\mineru_precise_parse.py。",
    "",
    "配置来源：" + source,
    "当前路径：" + root,
    "期望脚本：" + mineruScriptPath,
    "",
    "请把该配置改为 claude-zotero-reader 的根目录，或清空该配置后使用默认安装路径。"
  ].join("\n"));
}

function addSkillRootCandidate(candidates, value) {
  const root = normalizeLocalPath(value);
  if (!root) {
    return;
  }
  const key = normalizePath(root);
  for (const existing of candidates) {
    if (normalizePath(existing) === key) {
      return;
    }
  }
  candidates.push(root);
}

function isWindowsAppsPath(path) {
  return /\\WindowsApps\\/i.test(String(path || ""));
}

function getHomePath() {
  try {
    const file = Services.dirsvc.get("Home", Ci.nsIFile);
    return file && file.path;
  }
  catch (e) {
    Zotero.logError(e);
    return "";
  }
}

function fileExists(path) {
  try {
    const file = Components.classes["@mozilla.org/file/local;1"]
      .createInstance(Ci.nsIFile);
    file.initWithPath(path);
    return file.exists() && file.isFile();
  }
  catch (e) {
    Zotero.logError(e);
    return false;
  }
}

function buildLogPath(pdfDir, mode) {
  const stamp = new Date().toISOString()
    .replace(/[-:]/g, "")
    .replace(/\..+$/, "")
    .replace("T", "_");
  return pdfDir + "\\claude-zotero-reader-" + mode + "-" + stamp + ".log";
}

function buildMineruLogPath(pdfDir, mode) {
  const stamp = new Date().toISOString()
    .replace(/[-:]/g, "")
    .replace(/\..+$/, "")
    .replace("T", "_");
  return pdfDir + "\\claude-zotero-reader-" + mode + "-mineru-" + stamp + ".log";
}

function buildPromptPath(pdfDir, mode) {
  const stamp = new Date().toISOString()
    .replace(/[-:]/g, "")
    .replace(/\..+$/, "")
    .replace("T", "_");
  return pdfDir + "\\claude-zotero-reader-" + mode + "-" + stamp + ".prompt.txt";
}

function buildRunnerPath(pdfDir, mode) {
  const stamp = new Date().toISOString()
    .replace(/[-:]/g, "")
    .replace(/\..+$/, "")
    .replace("T", "_");
  return pdfDir + "\\claude-zotero-reader-" + mode + "-" + stamp + ".runner.vbs";
}

function buildTempPath(prefix, extension) {
  const stamp = new Date().toISOString()
    .replace(/[-:]/g, "")
    .replace(/\..+$/, "")
    .replace("T", "_");
  return getCacheRoot() + "\\" + prefix + "-" + stamp + extension;
}

function buildStatusPath(pdfPath, mode) {
  return String(pdfPath).replace(/\.pdf$/i, "_" + mode + ".status.json");
}

// After a successful run, remove bridge artifacts that are no longer needed.
// MinerU-internal intermediates inside <stem>_mineru/ are already cleaned by the Python
// script during extraction; this only handles outer-level files.
//   - <stem>_mineru_task_result.json: only used for MinerU resume, which never happens
//     once <stem>.md exists (bridge skips MinerU entirely).
//   - claude-zotero-reader-*.log: useful for debugging failures, dead weight on success.
// Kept: <stem>.pdf, <stem>.md, <stem>_<mode>.md, <stem>_<mode>.status.json, images/.
async function cleanupArtifactsAfterSuccess(pdfPath, pdfDir, mode, cleanupLogs) {
  const stem = String(pdfPath).replace(/\.pdf$/i, "");
  await removeFileIgnoreMissing(stem + "_mineru_task_result.json");

  if (cleanupLogs) {
    await removeFilesByGlob(pdfDir, "claude-zotero-reader-*.log");
  }
}

// Bridge runs on Windows; IOUtils doesn't expose glob, so list dir and filter.
async function removeFilesByGlob(dir, globPattern) {
  let entries = [];
  try {
    entries = await IOUtils.getChildren(dir);
  }
  catch (e) {
    Zotero.logError(e);
    return;
  }
  const regex = globToRegex(globPattern);
  for (const entry of entries) {
    try {
      const info = await IOUtils.stat(entry);
      if (info.type !== "regular") {
        continue;
      }
      const base = entry.split(/[\\/]/).pop();
      if (regex.test(base)) {
        await IOUtils.remove(entry, { retry: true });
      }
    }
    catch (e) {
      Zotero.logError(e);
    }
  }
}

function globToRegex(pattern) {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp("^" + escaped + "$", "i");
}

function sourceMarkdownPath(pdfPath) {
  return String(pdfPath).replace(/\.pdf$/i, ".md");
}

function buildZoteroFullTextDigest(pdfDir) {
  const cachePath = pdfDir + "\\.zotero-ft-cache";
  try {
    if (!fileExists(cachePath)) {
      return "";
    }
    const raw = Zotero.File.getContents(cachePath) || "";
    return truncateText(String(raw).replace(/\r\n/g, "\n"), 12000);
  }
  catch (e) {
    Zotero.logError(e);
    return "";
  }
}

function buildQuickreadSourceDigest(sourceMdPath) {
  try {
    if (!fileExists(sourceMdPath)) {
      return "";
    }
    const raw = Zotero.File.getContents(sourceMdPath) || "";
    return compactMarkdownForQuickread(raw);
  }
  catch (e) {
    Zotero.logError(e);
    return "";
  }
}

function compactMarkdownForQuickread(raw) {
  const maxDigestLength = 24000;
  const maxFrontLength = 7000;
  const maxSectionLength = 2600;
  let text = String(raw || "").replace(/\r\n/g, "\n");
  text = text
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/<img\b[^>]*>/gi, "")
    .replace(/<table[\s\S]*?<\/table>/gi, "\n[表格内容已省略，快读阶段不逐表展开]\n");
  text = text.split("\n").filter((line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return true;
    }
    if (/^<!--/.test(trimmed)) {
      return false;
    }
    if (/^\|.*\|$/.test(trimmed) && trimmed.length > 180) {
      return false;
    }
    return true;
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();

  if (!text) {
    return "";
  }

  const parts = [
    "## 文首材料",
    truncateText(text, maxFrontLength)
  ];
  const headings = [];
  const headingPattern = /^#{1,4}\s+.+$/gm;
  let match;
  while ((match = headingPattern.exec(text)) !== null) {
    headings.push({ title: match[0], index: match.index });
  }

  const sectionKeywords = [
    "abstract", "summary", "introduction", "background", "method", "materials",
    "experiment", "result", "discussion", "conclusion", "limitation",
    "摘要", "关键词", "引言", "背景", "方法", "材料", "实验", "结果", "讨论", "结论", "总结", "局限"
  ];
  const seen = new Set();
  for (let i = 0; i < headings.length; i++) {
    const heading = headings[i];
    const lower = heading.title.toLowerCase();
    if (!sectionKeywords.some((keyword) => lower.includes(keyword))) {
      continue;
    }
    const end = i + 1 < headings.length ? headings[i + 1].index : text.length;
    const section = text.slice(heading.index, end).trim();
    const key = heading.title.replace(/\s+/g, " ").toLowerCase();
    if (!section || seen.has(key)) {
      continue;
    }
    seen.add(key);
    parts.push("## 结构段落摘录：" + heading.title.replace(/^#{1,4}\s+/, ""));
    parts.push(truncateText(section, maxSectionLength));
    if (parts.join("\n\n").length >= maxDigestLength) {
      break;
    }
  }

  return truncateText(parts.join("\n\n"), maxDigestLength);
}

function truncateText(text, maxLength) {
  const value = String(text || "");
  if (value.length <= maxLength) {
    return value;
  }
  return value.slice(0, Math.max(0, maxLength - 28)).replace(/\s+$/, "") + "\n[后续内容已省略]";
}

function noteMarkdownPath(pdfPath, mode) {
  const suffixes = {
    quickread: "_quickread.md",
    deepread: "_deepread.md"
  };
  return String(pdfPath).replace(/\.pdf$/i, suffixes[mode] || "_" + mode + ".md");
}

function collectZoteroItemMetadata(parentItem) {
  if (!parentItem || !parentItem.getField) {
    return null;
  }
  try {
    const fieldSpecs = [
      ["title", "标题"],
      ["shortTitle", "简短标题"],
      ["date", "日期"],
      ["publicationTitle", "期刊"],
      ["conferenceName", "会议名称"],
      ["proceedingsTitle", "论文集"],
      ["publisher", "出版商"],
      ["volume", "卷"],
      ["issue", "期"],
      ["pages", "页码"],
      ["DOI", "DOI"],
      ["url", "URL"],
      ["ISSN", "ISSN"],
      ["ISBN", "ISBN"],
      ["language", "语言"]
    ];
    const metadata = { fields: [], creators: [], tags: [], abstract: "", extra: "", itemType: "" };
    try {
      metadata.itemType = Zotero.ItemTypes.getName(parentItem.getTypeID()) || "";
    }
    catch (e) {
      Zotero.logError(e);
    }
    for (const [field, label] of fieldSpecs) {
      let value = "";
      try {
        value = String(parentItem.getField(field) || "").trim();
      }
      catch (e) {
        value = "";
      }
      if (value) {
        metadata.fields.push({ field, label, value });
      }
    }
    try {
      const creators = parentItem.getCreators ? parentItem.getCreators() : [];
      for (const creator of creators || []) {
        if (!creator) {
          continue;
        }
        const name = creator.fieldMode === 1
          ? String(creator.lastName || "").trim()
          : (String(creator.firstName || "").trim() + " " + String(creator.lastName || "").trim()).trim();
        if (name) {
          metadata.creators.push(name);
        }
      }
    }
    catch (e) {
      Zotero.logError(e);
    }
    try {
      const tags = parentItem.getTags ? parentItem.getTags() : [];
      for (const tag of tags || []) {
        if (tag && tag.tag) {
          metadata.tags.push(String(tag.tag));
        }
      }
    }
    catch (e) {
      Zotero.logError(e);
    }
    try {
      const abstract = String(parentItem.getField("abstractNote") || "").trim();
      if (abstract) {
        metadata.abstract = abstract.length > 1500 ? abstract.slice(0, 1500) + "…" : abstract;
      }
    }
    catch (e) {
      Zotero.logError(e);
    }
    try {
      const extra = String(parentItem.getField("extra") || "").trim();
      if (extra) {
        metadata.extra = extra.length > 300 ? extra.slice(0, 300) + "…" : extra;
      }
    }
    catch (e) {
      Zotero.logError(e);
    }
    return metadata;
  }
  catch (e) {
    Zotero.logError(e);
    return null;
  }
}

function formatZoteroMetadataLines(metadata) {
  if (!metadata) {
    return [];
  }
  const lines = [];
  if (metadata.itemType) {
    lines.push("  条目类型: " + metadata.itemType);
  }
  for (const entry of metadata.fields || []) {
    lines.push("  " + entry.label + ": " + entry.value);
  }
  if (metadata.creators && metadata.creators.length) {
    lines.push("  作者: " + metadata.creators.join("; "));
  }
  if (metadata.abstract) {
    lines.push("  摘要: " + metadata.abstract);
  }
  if (metadata.tags && metadata.tags.length) {
    lines.push("  标签: " + metadata.tags.join("; "));
  }
  if (metadata.extra) {
    lines.push("  附加: " + metadata.extra);
  }
  return lines;
}

function buildReadingStatusPayload(stage, context, extra) {
  const target = context.target || {};
  const parentItem = target.parentItem || {};
  const title = parentItem.getField ? (parentItem.getField("title") || "") : "";
  return Object.assign({
    stage,
    updatedAt: new Date().toISOString(),
    mode: context.mode,
    pdfPath: target.pdfPath || "",
    parentItemKey: parentItem.key || "",
    pdfAttachmentKey: target.pdfAttachment ? (target.pdfAttachment.key || "") : "",
    title,
    zoteroMetadata: collectZoteroItemMetadata(parentItem),
    backend: context.backend ? context.backend.id : "",
    engineLabel: context.backend ? context.backend.label : "",
    claudePath: context.claudePath || "",
    configuredClaudePath: context.configuredClaudePath || ""
  }, extra || {});
}

async function writeReadingStatus(statusPath, payload) {
  if (!statusPath) {
    return;
  }
  try {
    await IOUtils.writeUTF8(statusPath, "\uFEFF" + safeJsonStringify(payload || {}) + "\n");
  }
  catch (e) {
    Zotero.logError(e);
  }
}

function safeJsonStringify(value) {
  return JSON.stringify(sanitizeJsonValue(value), null, 2);
}

function sanitizeJsonValue(value) {
  if (typeof value === "string") {
    return sanitizeJsonString(value);
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeJsonValue);
  }
  if (value && typeof value === "object") {
    const cleaned = {};
    for (const key of Object.keys(value)) {
      cleaned[sanitizeJsonString(key)] = sanitizeJsonValue(value[key]);
    }
    return cleaned;
  }
  return value;
}

function sanitizeJsonString(value) {
  return String(value || "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "\uFFFD")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/g, "\uFFFD")
    .replace(/(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "$1\uFFFD");
}

async function runBackendProbe(backend, claudePath) {
  const cacheRoot = normalizeLocalPath(getCacheRoot());
  await ensureDirectory(cacheRoot);
  const logPath = buildTempPath(backend.id + "-probe", ".log");
  const runnerPath = buildTempPath(backend.id + "-probe", ".runner.vbs");
  const env = buildBridgeEnv(cacheRoot, backend);
  const args = backend.probeArgs.slice();

  // Use a short, deterministic prompt and a hard timeout. The previous version had no
  // timeout, so when the third-party gateway hung (529 overloaded, network stalls, etc.)
  // the spawned claude.exe would block forever and so would this await — Zotero UI froze.
  const PROBE_TIMEOUT_MS = 30000;
  let timedOut = false;

  try {
    const invocation = await buildShellInvocation(claudePath, args, logPath, env, runnerPath);
    const execPromise = Zotero.Utilities.Internal.exec(invocation.path, invocation.args);
    const timeoutPromise = new Promise((resolve) => {
      setTimeout(() => {
        timedOut = true;
        resolve();
      }, PROBE_TIMEOUT_MS);
    });
    await Promise.race([execPromise, timeoutPromise]);
  }
  catch (e) {
    const output = readLog(logPath);
    return { ok: false, output, logPath, error: readableError(e) };
  }
  finally {
    await removeFileIgnoreMissing(runnerPath);
  }

  const output = readLog(logPath);

  if (timedOut) {
    return {
      ok: false,
      output,
      logPath,
      error: "probe timed out after " + (PROBE_TIMEOUT_MS / 1000) + "s"
    };
  }

  // Command-not-found: claude binary missing from PATH / pref
  const commandMissing = /not found|not recognized|cannot find|no such file|系统找不到|不是内部或外部命令|is not recognized as/i.test(output);
  if (commandMissing) {
    return { ok: false, output, logPath };
  }

  // API-level errors: gateway returned an error response. The previous version treated
  // these as success because the claude process still exited 0 — that hid real auth/quota/
  // overload failures from the user and gave a misleading "可用" message.
  // Patterns cover both claude (API Error: 529 ...) and codex (stream error, unexpected
  // status, usage limit ...) output.
  const apiErrorMatch = output.match(/API Error:\s*(\d{3})|overloaded_error|authentication_error|rate_limit_error|permission_error|invalid api key|该模型当前访问量过大|访问量过大|稍后再试|认证失败|鉴权失败|额度|限流|stream error|unexpected status|usage limit|exceeded your|not logged in|No API key|OPENAI_API_KEY|missing environment variable/i);
  if (apiErrorMatch) {
    return {
      ok: false,
      output,
      logPath,
      error: apiErrorMatch[0]
    };
  }

  // Empty output with no error and no timeout is suspicious — usually means the CLI is
  // stuck on first-run onboarding (theme/consent/login prompt). Treat as not ready.
  if (!output.trim()) {
    return {
      ok: false,
      output,
      logPath,
      error: backend.defaultCli + " produced no output — possibly stuck on first-run onboarding; run `" + backend.defaultCli + "` once interactively in a terminal to complete it"
    };
  }

  return { ok: true, output, logPath };
}

function getCacheRoot() {
  // Use %LOCALAPPDATA% rather than %TMP%: Windows Storage Sense and third-party
  // "PC cleaner" tools purge files out of Temp while leaving empty directory
  // skeletons behind, which twice hollowed out the uv-managed cpython install
  // (missing python.exe / Lib source files) and broke the MinerU stage.
  // LocalAppData is the standard location for persistent per-user app caches
  // and is left alone by temp cleaners.
  try {
    const localAppData = Services.dirsvc.get("LocalAppData", Ci.nsIFile);
    return normalizeLocalPath(localAppData.path) + "\\claude-zotero-reader-cache";
  }
  catch (e) {
    Zotero.logError(e);
    return normalizeLocalPath(getHomePath()) + "\\.claude\\claude-zotero-reader-cache";
  }
}

function normalizeLocalPath(path) {
  return String(path || "").replace(/[\s\u00A0]+$/g, "");
}

function buildBridgeEnv(cacheRoot, backend) {
  const root = normalizeLocalPath(cacheRoot);

  // Start with bridge-controlled vars: extend PATH, point uv at the cache, and strip
  // Zotero's bundled Mozilla-Python pollution. These apply to both engines — the
  // bridge itself runs uv/MinerU, and the agent's shells inherit this env too.
  const env = {
    PATH: root + ";" + getEnvironment("PATH"),
    UV_CACHE_DIR: root + "\\uv-cache",
    UV_PYTHON_INSTALL_DIR: root + "\\uv-python",
    // Zotero ships its own Mozilla/XPCOM-bundled Python and sets PYTHONHOME / PYTHONPATH
    // to its install dir at runtime. If these leak into uv-spawned cpython, the new
    // interpreter looks for its stdlib inside Zotero's directory and dies with
    // "No module named 'encodings'" before mineru_precise_parse.py even runs.
    // Clear them explicitly.
    PYTHONHOME: "",
    PYTHONPATH: ""
  };

  // Claude backend: overlay the env block from ~/.claude/settings.json. This is the
  // single source of truth for Claude Code's third-party endpoint configuration
  // (ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN / ANTHROPIC_MODEL / tier aliases /
  // API_TIMEOUT_MS / etc.). Users no longer need to mirror these vars into the Windows
  // user-level registry; whatever they put in settings.json is what the spawned
  // claude.exe sees.
  // Codex backend: no overlay — codex reads ~/.codex/config.toml and auth.json itself.
  if (!backend || backend.id === "claude") {
    const settingsEnv = readClaudeSettingsEnv();
    for (const [key, value] of Object.entries(settingsEnv)) {
      env[key] = String(value == null ? "" : value);
    }
  }

  return env;
}

// Read and parse ~/.claude/settings.json, returning the `env` object (or {} on any
// failure — missing file, JSON parse error, no env block). Cached reads are not used
// because settings.json can change between runs; re-reading each time is cheap (<2 KB).
// Produce a short human-readable summary of which key Claude-relevant vars resolved from
// settings.json, for display in the bridge's status dialog. Token values are masked.
function describeClaudeSettingsEnv() {
  const env = readClaudeSettingsEnv();
  const keys = ["ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_MODEL",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL",
    "API_TIMEOUT_MS"];
  const lines = [];
  for (const key of keys) {
    if (!(key in env)) {
      lines.push("  " + key + " = (未在 settings.json 中配置)");
      continue;
    }
    if (/TOKEN|KEY|SECRET|PASSWORD/i.test(key)) {
      lines.push("  " + key + " = 已设置（隐藏，长度 " + String(env[key]).length + "）");
    }
    else {
      lines.push("  " + key + " = " + env[key]);
    }
  }
  return lines.join("\n");
}

// Codex reads its own configuration — bridge never injects env for it. Summarize the
// presence of ~/.codex files (content never read here beyond existence) for the status
// dialog so users can see at a glance whether codex is configured on this machine.
function describeCodexConfig() {
  const home = getHomePath();
  if (!home) {
    return "  (无法定位用户主目录)";
  }
  const lines = [];
  const configPath = home + "\\.codex\\config.toml";
  const authPath = home + "\\.codex\\auth.json";
  lines.push("  " + configPath + " : " + (fileExists(configPath) ? "存在" : "不存在"));
  lines.push("  " + authPath + " : " + (fileExists(authPath) ? "存在（内容不读取）" : "不存在（未 `codex login`，也未写入 OPENAI_API_KEY）"));
  return lines.join("\n");
}

function readClaudeSettingsEnv() {
  const home = getHomePath();
  if (!home) {
    return {};
  }
  const settingsPath = home + "\\.claude\\settings.json";
  if (!fileExists(settingsPath)) {
    return {};
  }
  let raw;
  try {
    raw = Zotero.File.getContents(settingsPath) || "";
  }
  catch (e) {
    Zotero.logError(e);
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.env && typeof parsed.env === "object") {
      return parsed.env;
    }
  }
  catch (e) {
    Zotero.logError(new Error("Failed to parse " + settingsPath + ": " + readableError(e)));
  }
  return {};
}

function startProgressMonitor(progress, status) {
  if (!progress || typeof setInterval !== "function") {
    return null;
  }

  let last = "";
  const timer = setInterval(() => {
    const current = inferProgressStatus(status);
    if (current && current !== last) {
      last = current;
      updateProgress(progress, current);
    }
  }, 5000);
  return timer;
}

function stopProgressMonitor(timer) {
  if (timer && typeof clearInterval === "function") {
    clearInterval(timer);
  }
}

function inferProgressStatus(status) {
  const engine = status.engineLabel || "Claude Code";
  if (fileExists(status.noteMdPath)) {
    return progressLine(4, "阅读笔记已生成，正在挂回 Zotero");
  }
  if (fileExists(status.sourceMdPath)) {
    return progressLine(3, "PDF 已解析，正在生成阅读笔记");
  }

  const tail = readTail(status.mineruLogPath || status.logPath) + "\n" + readTail(status.logPath);
  if (/MinerU|mineru|mineru_precise_parse|parse/i.test(tail)) {
    return progressLine(2, "MinerU 正在解析 PDF");
  }
  if (/claude|codex|anthropic|GLM|openai|tokens?|tool/i.test(tail)) {
    return progressLine(1, engine + " 已启动，正在准备阅读环境");
  }
  return progressLine(1, "正在启动 " + engine);
}

function progressLine(step, text) {
  return "第 " + step + " 步：" + text;
}

function batchProgressLine(current, total, text) {
  return "[" + current + "/" + total + "] " + text;
}

function buildBatchSummary(modeLabel, summary) {
  return [
    modeLabel + "批处理完成。",
    "完成：" + summary.done.length + " 篇",
    "跳过：" + summary.skipped.length + " 篇",
    "失败：" + summary.failed.length + " 篇",
    "",
    summary.done.length ? "已完成：\n" + summary.done.join("\n") : "",
    summary.skipped.length ? "已跳过：\n" + summary.skipped.join("\n") : "",
    summary.failed.length ? "失败：\n" + summary.failed.join("\n") : ""
  ].filter(Boolean).join("\n");
}

function targetLabel(target) {
  if (!target) {
    return "未知文献";
  }
  const title = target.parentItem && target.parentItem.getField
    ? target.parentItem.getField("title")
    : "";
  if (title) {
    return title;
  }
  return target.pdfPath || (target.pdfAttachment && target.pdfAttachment.key) || "未知文献";
}

function itemLabel(item) {
  if (!item) {
    return "未知条目";
  }
  const title = item.getField ? item.getField("title") : "";
  if (title) {
    return title;
  }
  const path = item.getFilePath && item.getFilePath();
  return path || item.key || "未知条目";
}

function updateProgress(progress, message, state) {
  try {
    if (!progress) {
      return;
    }
    if (progress.closed) {
      return;
    }
    if (progress.detailEl) {
      progress.detailEl.textContent = String(message || "");
      progress.detailEl.style.color = state && state.failed ? "#991b1b" : "#1f2328";
      return;
    }
    if (progress.addDescription) {
      progress.addDescription(message);
    }
  }
  catch (e) {
    Zotero.logError(e);
  }
}

function closeProgress(progress, timeout) {
  try {
    if (!progress) {
      return;
    }
    if (progress.closeTimer !== undefined) {
      if (progress.closeTimer) {
        clearTimeout(progress.closeTimer);
      }
      progress.closeTimer = setTimeout(() => {
        if (progress.closed) {
          return;
        }
        if (progress.box && progress.box.parentNode) {
          progress.box.parentNode.removeChild(progress.box);
        }
        progress.closed = true;
      }, timeout || 4000);
      return;
    }
    if (progress.startCloseTimer) {
      progress.startCloseTimer(timeout || 4000);
    }
  }
  catch (e) {
    Zotero.logError(e);
  }
}


async function ensureDirectory(path) {
  try {
    await IOUtils.makeDirectory(path, { ignoreExisting: true });
  }
  catch (e) {
    Zotero.logError(e);
  }
}

async function ensurePythonShim(cacheRoot) {
  if (!Zotero.isWin || !fileExists("C:\\Windows\\py.exe")) {
    return;
  }
  const shimPath = cacheRoot + "\\python.cmd";
  const body = "@echo off\r\nC:\\Windows\\py.exe -3 %*\r\n";
  await IOUtils.writeUTF8(shimPath, body);
}

async function removeFileIgnoreMissing(path) {
  try {
    const file = Components.classes["@mozilla.org/file/local;1"]
      .createInstance(Ci.nsIFile);
    file.initWithPath(path);
    if (file.exists() && file.isFile()) {
      file.remove(false);
    }
  }
  catch (e) {
    Zotero.logError(e);
  }
}

function readTail(path) {
  try {
    const content = Zotero.File.getContents(path);
    if (!content) {
      return "日志为空。";
    }
    const lines = String(content).split(/\r?\n/).filter(Boolean);
    return "CLI 日志末尾：\n" + lines.slice(-12).join("\n");
  }
  catch (e) {
    return "无法读取 CLI 日志：" + readableError(e);
  }
}

function readLog(path) {
  try {
    return Zotero.File.getContents(path) || "";
  }
  catch (e) {
    Zotero.logError(e);
    return "";
  }
}

function inspectClaudeLog(path) {
  const log = readLog(path);
  const result = {
    noteBody: "",
    noteBlockCount: 0,
    rawNoteMarkerBlockCount: 0,
    noteMarkerWarning: false,
    transportWarning: false
  };
  if (!log) {
    return result;
  }
  const pattern = /(?:^|\r?\n)\s*::claude-zotero-note-start::\s*\r?\n([\s\S]*?)\r?\n\s*::claude-zotero-note-end::\s*(?=\r?\n|$)/g;
  let match;
  let note = "";
  while ((match = pattern.exec(log)) !== null) {
    result.rawNoteMarkerBlockCount += 1;
    const candidate = (match[1] || "").replace(/\r\n/g, "\n").trim();
    if (candidate && !/^<这里放完整 Markdown 阅读笔记/.test(candidate) && !/^<杩欓噷鏀惧畬鏁/.test(candidate)) {
      result.noteBlockCount += 1;
      note = candidate;
    }
  }
  if (note) {
    result.noteBody = note;
  }
  result.noteMarkerWarning = result.rawNoteMarkerBlockCount > 1 || result.noteBlockCount > 1;
  result.transportWarning = /ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket hang up|rate.?limit|429|overloaded|timeout|timed out/i.test(log);
  return result;
}

function isMineruDownloadFailure(log) {
  return /Download failed|download failed|curl download failed|UNEXPECTED_EOF_WHILE_READING|completed without full_zip_url|SSL\/TLS|schannel|Connection reset|timed out|timeout/i.test(String(log || ""));
}

function lastNonEmptyLine(text) {
  const lines = String(text || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1] : "";
}

function buildFailureMessage(context) {
  const log = readLog(context.logPath);
  const tail = readTail(context.logPath);
  const backend = context.backend || { id: "claude", label: "Claude Code", cliPref: "claudePath" };
  const base = [
    "阅读引擎：" + backend.label,
    "当前 CLI 配置：" + context.configuredClaudePath,
    "实际执行路径：" + context.claudePath,
    "日志文件：" + context.logPath
  ].join("\n");

  if (/rate.?limit|overloaded|429|usage limit|quota|credit|billing|额度|限流/i.test(log)) {
    return {
      title: backend.label + " 用量限制",
      message: [
        backend.label + " CLI 返回用量/限流错误，阅读任务未继续。",
        "",
        backend.id === "codex"
          ? "请检查 ~/.codex/config.toml 中的模型提供方与 API Key 配置，以及对应账户的额度。"
          : "注意：本机使用第三方模型（如 GLM），限流由第三方网关决定。请检查 ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN / ANTHROPIC_MODEL 是否正确，以及第三方账户的额度。",
        "",
        base,
        "",
        tail,
        "",
        readableError(context.error)
      ].filter(Boolean).join("\n")
    };
  }

  if (/401|403|invalid api key|authentication|unauthorized|forbidden|auth/i.test(log)) {
    return {
      title: backend.label + " 认证失败",
      message: [
        backend.label + " CLI 认证失败，阅读任务未继续。",
        backend.id === "codex"
          ? "请运行 `codex login` 或检查 ~/.codex/auth.json；使用第三方提供方时检查 config.toml 里模型提供方的 API Key 配置。"
          : "请确认环境变量 ANTHROPIC_AUTH_TOKEN 与 ANTHROPIC_BASE_URL 配置正确，且 Zotero 启动时能继承这些环境变量。",
        "",
        base,
        "",
        tail,
        "",
        readableError(context.error)
      ].join("\n")
    };
  }

  if (/ANTHROPIC_BASE_URL|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_MODEL|environment variable/i.test(log) && /missing|not set|undefined|未设置/i.test(log)) {
    return {
      title: backend.label + " 环境变量缺失",
      message: [
        backend.label + " 缺少必要的环境变量，阅读任务未继续。",
        backend.id === "codex"
          ? "请在 ~/.codex/config.toml 的模型提供方里配置 env_key，并在用户环境变量中设置对应的 API Key。"
          : "请配置：ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN / ANTHROPIC_MODEL。",
        backend.id === "codex"
          ? ""
          : "环境变量需在启动 Zotero 前注入（建议写入用户级环境变量）。",
        "",
        base,
        "",
        tail,
        "",
        readableError(context.error)
      ].join("\n")
    };
  }

  if (/python.+CommandNotFoundException|python.+not recognized|无法将.*python.*识别/i.test(log)) {
    return {
      title: "Python 命令不可用",
      message: [
        "后台环境找不到 `python` 命令。",
        "新版插件已加入临时 python.cmd 兼容层；请确认正在使用最新 XPI 后重试。",
        "",
        base,
        "",
        tail,
        "",
        readableError(context.error)
      ].join("\n")
    };
  }

  if (/MinerU|mineru_precise_parse|MINERU/i.test(log) && /ERROR|failed|Traceback|Exit code: 1/i.test(log)) {
    return {
      title: "MinerU 解析失败",
      message: [
        "MinerU/PDF 解析阶段失败，未创建空附件。",
        "",
        base,
        "",
        tail,
        "",
        readableError(context.error)
      ].join("\n")
    };
  }

  if (/attach-linked-file|attachLinkedFile|Zotero.*挂回|ATTACH_LINKED_FILE_FAILED/i.test(log)) {
    return {
      title: "Zotero 挂回失败",
      message: [
        "阅读笔记可能已经生成，但挂回 Zotero 失败。",
        "",
        base,
        "",
        tail,
        "",
        readableError(context.error)
      ].join("\n")
    };
  }

  return {
    title: "阅读任务失败",
    message: [
      backend.label + " CLI 可执行，但阅读流程失败。",
      "",
      base,
      "",
      tail,
      "",
      "可在 Zotero 高级设置中修改 extensions.claudeZoteroBridge." + backend.cliPref + "。",
      "",
      readableError(context.error)
    ].join("\n")
  };
}

function quoteWindowsCommand(parts) {
  return parts.map((part) => {
    const value = String(part);
    if (!/[ \t\n\v"]/.test(value)) {
      return value;
    }
    return '"' + value.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/g, "$&$&") + '"';
  }).join(" ");
}

function quotePowerShellString(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function quotePosixCommand(parts) {
  return parts.map((part) => {
    return "'" + String(part).replace(/'/g, "'\\''") + "'";
  }).join(" ");
}

function buildWindowsEnvPrefix(env) {
  const entries = Object.entries(env || {});
  if (!entries.length) {
    return "";
  }
  return entries.map(([key, value]) => {
    return "set \"" + key + "=" + normalizeEnvValue(value) + "\" && ";
  }).join("");
}

function normalizeEnvValue(value) {
  return String(value == null ? "" : value).replace(/[\s\u00A0]+$/g, "");
}

function buildWindowsShellCommand(command, args, inputPath, logPath, env, cwd) {
  const cdPrefix = cwd ? "cd /d " + quoteWindowsCommand([cwd]) + " && " : "";
  return cdPrefix + buildWindowsEnvPrefix(env) +
    quoteWindowsCommand([command].concat(args)) +
    " < " + quoteWindowsCommand([inputPath]) +
    " > " + quoteWindowsCommand([logPath]) + " 2>&1";
}

async function writeWindowsHiddenRunner(path, command) {
  const script = [
    "Set shell = CreateObject(\"WScript.Shell\")",
    "code = shell.Run(" + quoteVbsString("C:\\Windows\\System32\\cmd.exe /d /s /c " + command) + ", 0, True)",
    "WScript.Quit code",
    ""
  ].join("\r\n");
  await writeUtf16LeText(path, script);
}

function quoteVbsString(value) {
  return "\"" + String(value).replace(/"/g, "\"\"") + "\"";
}

async function writeUtf16LeText(path, text) {
  const value = String(text);
  const bytes = new Uint8Array(2 + value.length * 2);
  bytes[0] = 0xFF;
  bytes[1] = 0xFE;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    const offset = 2 + index * 2;
    bytes[offset] = code & 0xFF;
    bytes[offset + 1] = code >> 8;
  }
  await IOUtils.write(path, bytes);
}

function buildPosixEnvPrefix(env) {
  const entries = Object.entries(env || {});
  if (!entries.length) {
    return "";
  }
  return entries.map(([key, value]) => {
    return key + "=" + quotePosixCommand([value]) + " ";
  }).join("");
}

function getEnvironment(name) {
  try {
    return Services.env.get(name) || "";
  }
  catch (e) {
    Zotero.logError(e);
    return "";
  }
}

function normalizePath(path) {
  return String(path).replace(/\\/g, "/").toLowerCase();
}

function decodeMaybeUtf8Base64(encodedValue, plainValue) {
  if (!encodedValue) {
    return plainValue || "";
  }
  const binary = atob(String(encodedValue));
  const bytes = [];
  for (let index = 0; index < binary.length; index++) {
    bytes.push(binary.charCodeAt(index));
  }
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder("utf-8").decode(new Uint8Array(bytes));
  }
  let escaped = "";
  for (const byte of bytes) {
    escaped += "%" + ("00" + byte.toString(16)).slice(-2);
  }
  return decodeURIComponent(escaped);
}

function readableError(e) {
  if (!e) {
    return "未知错误";
  }
  return String(e.message || e);
}

function jsonResponse(status, value) {
  return [status, "application/json; charset=utf-8", JSON.stringify(value)];
}

function install(data, reason) {}

async function startup(data, reason) {
  await ClaudeZoteroBridge.startup();
}

async function shutdown(data, reason) {
  if (reason === APP_SHUTDOWN) {
    return;
  }
  await ClaudeZoteroBridge.shutdown();
}

function uninstall(data, reason) {}
