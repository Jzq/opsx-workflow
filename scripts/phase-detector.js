#!/usr/bin/env node
/**
 * 阶段检测模块 -- 配置驱动版
 *
 * 从 .claude/phase-config.json 读取 detection 配置，
 * 支持三种策略：filesystem / state-file / custom
 *
 * 导出：detectPhase(projectDir) → { phase, change, changeDir, reason, qaFailed }
 */

const fs = require("fs");
const runtime = require("./runtime");
const path = require("path");

// Claude Code 读 .claude/，Codex 读 .codex/；两端共存时按 hook 的宿主选择，旧项目仅有一份时仍可读取。
const CONFIG_PATHS = [".claude/phase-config.json", ".codex/phase-config.json"];

/**
 * 返回项目实际使用的配置路径（不存在时回退到首个候选）
 */
function findConfig(projectDir) {
  const codex = process.env.OPSX_HOST === "codex" || __dirname.endsWith(path.join(".agents", "skills", "opsx-workflow", "scripts"));
  const candidates = codex ? [...CONFIG_PATHS].reverse() : CONFIG_PATHS;
  for (const file of candidates) {
    const fullPath = path.join(projectDir, file);
    if (fs.existsSync(fullPath)) return fullPath;
  }
  return path.join(projectDir, candidates[0]);
}

// 进程内配置缓存，避免同一 hook 调用中重复读取文件
const _configCache = new Map();

/**
 * 加载配置文件（进程内缓存，同一路径只读一次）
 */
function loadConfig(projectDir) {
  const fullPath = findConfig(projectDir);
  if (_configCache.has(fullPath)) {
    return _configCache.get(fullPath);
  }
  try {
    const config = !fs.existsSync(fullPath) && fs.existsSync(path.join(projectDir,".opsx/config.json"))
      ? {} : JSON.parse(fs.readFileSync(fullPath, "utf-8"));
    const common = runtime.settings(projectDir);
    if (common.schemaVersion === 3) {
      config.reminder_mode = common.reminder_mode || "on-change";
      if (common.workspace_projects?.length) config.workspace_projects = common.workspace_projects;
      if (common.source_patterns?.length) config.source_patterns = common.source_patterns;
    }
    _configCache.set(fullPath, config);
    return config;
  } catch {
    if (fs.existsSync(path.join(projectDir, ".opsx/config.json"))) throw new Error("请核对 OpsX 共享配置和宿主阶段配置");
    _configCache.set(fullPath, null);
    return null;
  }
}

// 旧 change 兼容独立状态行，忽略 Markdown 示例。多个标记不能推导出通过。
function linesOf(file) {
  let fence = "";
  return fs.readFileSync(file, "utf8").split(/\r?\n/).filter((line) => {
    if (fence) {
      if (line.trim().startsWith(fence) && !line.trim().slice(fence.length).trim()) fence = "";
      return false;
    }
    const start = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (start) fence = start[1];
    return !start && !/^( {4}|\t)/.test(line);
  });
}

function fileContains(file, marker) {
  const kind = /^(STATUS|RESULT): /.exec(marker);
  if (!kind) return fs.readFileSync(file, "utf8").includes(marker);
  const entries = linesOf(file).map(line => line.trim())
    .filter(line => line.startsWith(kind[1] + ":"));
  if (entries.length !== 1) return false;
  // 早期任务把本机完成范围附在 DONE 后，仍须检查未完成的清单。
  return entries[0] === marker ||
    (marker === "STATUS: DONE" && /^STATUS: DONE（.*）$/.test(entries[0]));
}

function pendingTasks(dir) {
  const file = path.join(dir, "tasks.md");
  return !fs.existsSync(file) || linesOf(file).some(line => /^\s*[-*+]\s+\[ \]/.test(line));
}

// 新 change 以 workflow.json 为唯一状态源。文档保存实际证据，缺项时只回到对应阶段。
function structuredState(change, changeDir) {
  const file = path.join(changeDir, "workflow.json");
  if (!fs.existsSync(file)) return null;
  const result = (phase, reason, qaFailed = false) => ({ phase, reason, change, changeDir, qaFailed });
  const evidence = name => {
    const target = path.join(changeDir, name + ".md");
    return fs.existsSync(target) && fs.readFileSync(target, "utf8").trim();
  };
  let state;
  try { state = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch { return result(1, "workflow.json 无法解析，请核对变更状态"); }
  if (!state || !["DRAFT", "APPROVED"].includes(state.proposal) ||
      ![null, "PENDING_REVIEW", "IN_PROGRESS", "DONE"].includes(state.tasks) ||
      ![null, "PASS", "FAIL", "NEEDS_USER_TEST"].includes(state.qa) ||
      !Array.isArray(state.pending) || !state.pending.every(item => typeof item === "string")) {
    return result(1, "workflow.json 字段不完整或取值无效");
  }
  if (state.proposal !== "APPROVED" || !evidence("proposal")) return result(1, "需求尚未就绪");
  if (!state.tasks || state.tasks === "PENDING_REVIEW" || !evidence("tasks")) return result(2, "等待任务规划或评审");
  if (state.tasks === "IN_PROGRESS") return result(3, "编码执行中");
  if (state.qa === "FAIL") return result(4, "QA 未通过", true);
  if (state.pending.length || pendingTasks(changeDir) || state.qa === "NEEDS_USER_TEST")
    return result(4, "仍有未完成任务或必需验收");
  if (state.qa !== "PASS" || !evidence("qa_report")) return result(4, "等待本轮 QA 证据");
  return result(5, "QA 通过，按授权交付");
}

/**
 * 获取活跃 change 目录（排除归档和隐藏目录）
 */
function listActiveChanges(changesDir, archiveDirName) {
  try {
    return fs.readdirSync(changesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== archiveDirName && !entry.name.startsWith("."))
      .map((entry) => entry.name);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

/**
 * 解析路径中的 {change_dir} 占位符
 */
function resolvePath(templatePath, changeDir) {
  return templatePath.replace(/\{change_dir\}/g, changeDir);
}

/**
 * 评估单条检测条件
 * 返回 true/false
 */
function evaluateCondition(check, projectDir, changeDir) {
  let filePath = null;
  if (check.path) {
    const resolved = resolvePath(check.path, changeDir);
    // changeDir 已经是绝对路径时，resolved 也是绝对路径，不需要再拼 projectDir
    filePath = resolved.startsWith("/") ? resolved : path.join(projectDir, resolved);
  }

  switch (check.condition) {
    case "no_active_change":
      return !changeDir;

    case "file_missing":
      return filePath && !fs.existsSync(filePath);

    case "file_exists":
      return filePath && fs.existsSync(filePath);

    case "file_contains":
      return filePath && fs.existsSync(filePath) && fileContains(filePath, check.marker);

    case "file_not_contains":
      return filePath && (!fs.existsSync(filePath) || !fileContains(filePath, check.marker));

    case "all_of":
      return check.checks.every((c) => evaluateCondition(c, projectDir, changeDir));

    case "any_of":
      return check.checks.some((c) => evaluateCondition(c, projectDir, changeDir));

    default:
      return false;
  }
}

/**
 * filesystem 策略检测
 */
function detectFilesystem(config, projectDir, selection) {
  const fsConfig = config.detection.filesystem;
  const changesDir = path.join(projectDir, fsConfig.state_dir);
  const archiveDirName = fsConfig.archive_dir_name || "archive";

  // 按会话选择 change，避免并行任务误用其他变更的 QA 结论。
  const active = listActiveChanges(changesDir, archiveDirName);
  const selected = selection || process.env.OPSX_CHANGE;
  if (selected ? !active.includes(selected) : active.length > 1) {
    return {
      phase: 1, change: null, changeDir: null, qaFailed: false,
      reason: "请通过 OPSX_CHANGE 指定本次活跃 change：" + active.join("、"),
    };
  }
  const change = selected || active[0];
  const changeDir = change ? path.join(changesDir, change) : null;

  const state = changeDir && structuredState(change, changeDir);
  if (state) return state;

  for (const rule of fsConfig.rules) {
    if (evaluateCondition(rule, projectDir, changeDir)) {
      if (rule.phase === 5 && changeDir && pendingTasks(changeDir)) {
        return { phase: 4, change, changeDir, reason: "仍有未完成任务或必需验收", qaFailed: false };
      }
      return {
        phase: rule.phase,
        change: change || null,
        changeDir: changeDir || null,
        reason: rule.reason || "",
        qaFailed: rule.qa_failed || false,
      };
    }
  }

  // 兜底：规则未命中
  return {
    phase: 1,
    change: change || null,
    changeDir: changeDir || null,
    reason: "未匹配任何检测规则",
    qaFailed: false,
  };
}

/**
 * 校验 phase 值是否在 pipeline.phases 定义范围内
 */
function validatePhase(phase, config) {
  if (typeof phase !== "number" || !Number.isInteger(phase) || phase < 1) return 1;
  if (config && config.pipeline && config.pipeline.phases) {
    const validPhases = Object.keys(config.pipeline.phases).map(Number);
    if (!validPhases.includes(phase)) return 1;
  }
  return phase;
}

/**
 * state-file 策略检测
 */
function detectStateFile(config, projectDir) {
  const sfConfig = config.detection.state_file || {};
  const statePath = path.join(projectDir, sfConfig.path || ".claude/phase-state.json");

  try {
    const state = JSON.parse(fs.readFileSync(statePath, "utf-8"));
    return {
      phase: validatePhase(state.phase, config),
      change: state.change || null,
      changeDir: state.changeDir || null,
      reason: state.reason || "",
      qaFailed: state.qa_failed || false,
    };
  } catch {
    // 状态文件不存在或格式错误，返回初始状态
    const template = sfConfig.template || {};
    return {
      phase: template.phase || 1,
      change: template.change || null,
      changeDir: null,
      reason: template.reason || "状态文件不存在，默认阶段1",
      qaFailed: false,
    };
  }
}

/**
 * custom 策略检测 -- 调用自定义脚本
 */
function detectCustom(config, projectDir) {
  const scriptPath = path.join(projectDir, config.detection.custom.script);
  try {
    const { execSync } = require("child_process");
    const output = execSync(`node "${scriptPath}"`, {
      cwd: projectDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
      encoding: "utf-8",
      timeout: 5000,
    });
    return JSON.parse(output.trim());
  } catch (e) {
    return {
      phase: 1,
      change: null,
      changeDir: null,
      reason: `自定义检测脚本执行失败: ${e.message}`,
      qaFailed: false,
    };
  }
}

/**
 * 核心检测入口
 */
function detectPhase(projectDir, session = runtime.sessionId()) {
  try {
    const active = runtime.active(projectDir, session);
    if (active) return active;
    return legacyPhase(projectDir, runtime.choose(projectDir,session)?.name);
  } catch (error) {
    return {phase:1,status:"BLOCKED",reason:error.message,qaFailed:false};
  }
}

function legacyPhase(projectDir, selection) {
  const config = loadConfig(projectDir);

  // 无配置文件时，尝试旧版 openspec/changes/ 兼容
  if (!config || !config.detection) {
    return detectLegacy(projectDir, selection);
  }

  const strategy = config.detection.strategy || "state-file";

  switch (strategy) {
    case "filesystem":
      return detectFilesystem(config, projectDir, selection);
    case "state-file":
      return detectStateFile(config, projectDir);
    case "custom":
      return detectCustom(config, projectDir);
    default:
      return {
        phase: 1,
        change: null,
        changeDir: null,
        reason: `未知检测策略: ${strategy}`,
        qaFailed: false,
      };
  }
}

/**
 * 旧版兼容：无 phase-config.json 时尝试直接读取 openspec/changes/
 */
function detectLegacy(projectDir, selection) {
  const changesDir = path.join(projectDir, "openspec/changes");
  const active = listActiveChanges(changesDir, "archive");
  const selected = selection || process.env.OPSX_CHANGE;
  if (selected ? !active.includes(selected) : active.length > 1) {
    return { phase: 1, change: null, changeDir: null, qaFailed: false, reason: "请指定 OPSX_CHANGE" };
  }
  const change = selected || active[0];
  if (!change) {
    return { phase: 1, change: null, changeDir: null, reason: "无活跃change(legacy)", qaFailed: false };
  }
  const changeDir = path.join(changesDir, change);
  const state = structuredState(change, changeDir);
  if (state) return state;
  const proposalPath = path.join(changeDir, "proposal.md");
  if (!fs.existsSync(proposalPath) || !fileContains(proposalPath, "STATUS: APPROVED")) {
    return { phase: 1, change, changeDir, reason: "proposal 未批准(legacy)", qaFailed: false };
  }
  const tasksPath = path.join(changeDir, "tasks.md");
  if (!fs.existsSync(tasksPath)) {
    return { phase: 2, change, changeDir, reason: "tasks.md 不存在(legacy)", qaFailed: false };
  }
  if (fileContains(tasksPath, "STATUS: PENDING_REVIEW")) {
    return { phase: 2, change, changeDir, reason: "tasks 待审核(legacy)", qaFailed: false };
  }
  if (fileContains(tasksPath, "STATUS: IN_PROGRESS")) {
    return { phase: 3, change, changeDir, reason: "编码执行中(legacy)", qaFailed: false };
  }
  if (fileContains(tasksPath, "STATUS: DONE")) {
    const qaPath = path.join(changeDir, "qa_report.md");
    if (!fs.existsSync(qaPath)) {
      return { phase: 4, change, changeDir, reason: "质量门禁(legacy)", qaFailed: false };
    }
    if (!pendingTasks(changeDir) && fileContains(qaPath, "RESULT: PASS")) {
      return { phase: 5, change, changeDir, reason: "QA通过(legacy)", qaFailed: false };
    }
    return { phase: 4, change, changeDir, reason: "QA未通过(legacy)", qaFailed: true };
  }
  return { phase: 2, change, changeDir, reason: "tasks 状态未明确(legacy)", qaFailed: false };
}

/**
 * 写入状态文件（state-file 策略用）
 */
function writePhaseState(projectDir, phaseInfo) {
  const config = loadConfig(projectDir);
  if (!config || (config.detection.strategy || "state-file") !== "state-file") return false;

  const sfConfig = config.detection.state_file || {};
  const statePath = path.join(projectDir, sfConfig.path || ".claude/phase-state.json");
  const state = {
    phase: phaseInfo.phase,
    reason: phaseInfo.reason,
    change: phaseInfo.change || null,
    changeDir: phaseInfo.changeDir || null,
    qa_failed: phaseInfo.qaFailed || false,
    updated_at: new Date().toISOString(),
  };

  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n");
    return true;
  } catch {
    return false;
  }
}

// CLI 调用
if (require.main === module) {
  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const result = detectPhase(projectDir);
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
}

module.exports = { detectPhase, writePhaseState, loadConfig, findConfig, CONFIG_PATHS };
