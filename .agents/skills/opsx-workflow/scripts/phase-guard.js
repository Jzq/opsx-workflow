#!/usr/bin/env node
/**
 * 阶段操作守卫 -- 配置驱动版（插件模式）
 *
 * 从 .claude/phase-config.json 读取 guard 配置，
 * 按 pipeline phases + guard rules + skill_rules 拦截不合规操作。
 *
 * 危险命令拦截也在此处理（当 guard.dangerous_commands.enabled=true 时）。
 */

const { readHookEvent, projectRoot, writeHookOutput } = require("./hook-event");
const path = require("path");
const { detectPhase, loadConfig } = require("./phase-detector");

/**
 * 从配置获取阶段名称
 */
function getPhaseName(config, phase) {
  const phases = (config && config.pipeline && config.pipeline.phases) || {};
  const info = phases[String(phase)];
  return info ? `阶段${phase}·${info.name}` : `阶段${phase}`;
}

/**
 * 构建源码路径正则数组（锚定匹配，避免误匹配）
 *
 * 模式会先去掉前导 / 做归一化：正则前缀 (^|\/) 已匹配一个斜杠，
 * 若保留模式自带的前导 /，将要求路径中出现连续 // 才能命中，导致守卫永远不生效。
 */
function getSourcePatterns(config) {
  const patterns = (config && config.source_patterns) || [];
  return patterns
    .filter((p) => typeof p === "string" && !p.startsWith("_"))
    .map((p) => {
      const normalized = p.replace(/^\/+/, "");
      if (!normalized) return null;
      const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|\\/)${escaped}`);
    })
    .filter(Boolean);
}

function isSourceCode(filePath, config) {
  if (!filePath) return false;
  if (filePath.includes("/openspec/") || filePath.includes("/.claude/")) return false;
  const patterns = getSourcePatterns(config);
  if (patterns.length === 0) return false;
  return patterns.some((p) => p.test(filePath));
}

function deny(phaseInfo, config, message) {
  const name = getPhaseName(config, phaseInfo.phase);
  const full = `[${name}] ${message}`;
  writeHookOutput("PreToolUse", { permissionDecision: "deny", permissionDecisionReason: full });
}

function allow() {
  process.stdout.write("{}\n");
}

function main() {
  const event = readHookEvent();
  const toolName = event.tool_name || process.env.TOOL_NAME || "";
  const toolInput = event.tool_input || JSON.parse(process.env.TOOL_INPUT || "{}");
  const projectDir = projectRoot(event);

  const config = loadConfig(projectDir);
  const phaseInfo = detectPhase(projectDir, require("./runtime").sessionId(event));
  const { phase } = phaseInfo;
  const guardConfig = (config && config.guard) || {};

  // --- 危险命令拦截（与阶段无关） ---
  if (guardConfig.dangerous_commands && guardConfig.dangerous_commands.enabled) {
    if (toolName === "Bash") {
      const cmd = (toolInput.command || "").trim();
      for (const item of guardConfig.dangerous_commands.patterns) {
        if (!item || typeof item.pattern !== "string") continue;
        try {
          if (new RegExp(item.pattern).test(cmd)) {
            process.stderr.write(`BLOCKED: ${item.reason || "危险命令"}\n命令：${cmd}\n`);
            process.exit(2);
          }
        } catch (e) {
          process.stderr.write(`WARNING: 危险命令正则编译失败，安全保护已跳过: pattern="${item.pattern}" error=${e.message}\n`);
        }
      }
    }
  }

  // --- Skill 操作拦截 ---
  if (toolName === "Skill") {
    const skillName = toolInput.skill || "";

    // 检查 skill_routing（如 GStack 检查）
    const routing = config && config.skill_routing;
    const shortName = skillName.split(":").pop().replace(/^\//, "");
    const usesGStack = Array.isArray(routing?.routes) && routing.routes.some(
      (route) => route.skill === "/" + shortName
    );
    if (usesGStack && routing.enabled && routing.check_script) {
      const checkScript = config.skill_routing.check_script;
      const resolvedScript = path.resolve(projectDir, checkScript);
      if (!resolvedScript.startsWith(path.resolve(projectDir) + path.sep)) {
        deny(phaseInfo, config, `Skill 路由检查脚本路径不合法: ${checkScript}`);
        return;
      }
      try {
        const { execFileSync } = require("child_process");
        execFileSync("bash", [resolvedScript], {
          cwd: projectDir,
          env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir, HOME: process.env.HOME },
          encoding: "utf-8",
          timeout: 3000,
        });
      } catch (e) {
        const stdout = (e.stdout || "").trim();
        try {
          const parsed = JSON.parse(stdout);
          if (parsed.permissionDecision === "deny") {
            deny(phaseInfo, config, parsed.message || "Skill 依赖检查未通过");
            return;
          }
        } catch {
          // 非JSON输出
        }
        deny(phaseInfo, config, "Skill 路由依赖缺失，请检查安装");
        return;
      }
    }

    // 阶段守卫：skill_rules
    const skillRules = guardConfig.skill_rules || [];
    for (const rule of skillRules) {
      if (!rule.phases || !rule.phases.includes(phase)) continue;

      const patterns = rule.skill_patterns || [];
      const matched = patterns.some((p) => {
        try {
          return new RegExp(p).test(skillName);
        } catch {
          return skillName.includes(p);
        }
      });

      if (matched) {
        deny(phaseInfo, config, rule.reason || "当前阶段不允许此 Skill 操作");
        return;
      }
    }
  }

  // --- 通用工具守卫规则 ---
  // Codex 的文件改动统一走 apply_patch，受影响的文件列在补丁文本里。
  const files = toolName === "apply_patch"
    ? [...String(toolInput.command || "").matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm)].map((match) => match[1].trim())
    : [];
  // 跨仓补丁按文件归属分别检查。父目录的阶段和子仓库的阶段都必须允许。
  const targets = files.length ? files : [toolInput.file_path || toolInput.path || ""];
  // 从工作区根目录执行 git -C 时，提交目标由命令指定，事件 cwd 仍可能是根目录。
  const gitTargets = toolName === "Bash" ? [...String(toolInput.command || "").matchAll(
    /(?:^|[;&|])\s*git\s+(?:-C\s+(?:"([^"]+)"|'([^']+)'|(\S+))\s+)?(?:commit|push)\b/g
  )].map(match => path.resolve(event.cwd || projectDir, match[1] || match[2] || match[3] || ".")) : [];
  const scopes = new Map([[projectDir, targets]]);
  for (const name of config?.workspace_projects || []) {
    const child = path.resolve(projectDir, name);
    const local = targets.map(file => path.resolve(event.cwd || projectDir, file))
      .filter(file => file.startsWith(child + path.sep));
    if (local.length || gitTargets.some(dir => dir === child || dir.startsWith(child + path.sep))) scopes.set(child, local);
  }
  for (const [root, paths] of scopes) {
    const current = root === projectDir ? config : loadConfig(root);
    if (root !== projectDir && !current) {
      deny(phaseInfo, config, "目标仓库缺少可读取的阶段配置");
      return;
    }
    const info = root === projectDir ? phaseInfo : detectPhase(root, require("./runtime").sessionId(event));
    // 3.0 任务的验收绑定工作区摘要。改动前必须先撤回结论，避免继续使用旧证据。
    if (gitTargets.length && (info.level || info.status === "BLOCKED") && (info.phase !== 5 || info.status !== "PASS")) {
      deny(info,current,"必需验收尚未通过，禁止提交和推送");
      return;
    }
    const sourceConfig = current?.source_patterns?.length ? current : {source_patterns:["src/","app/","lib/","packages/","scripts/","test/","tests/"]};
    if (info.level && info.phase !== 3 && paths.some(file => isSourceCode(file,sourceConfig))) {
      deny(info,current,info.phase < 3 ? "需求和设计完成后再修改源码" : "先用 reopen 退回编码并重新验证");
      return;
    }
    for (const rule of current?.guard?.rules || []) {
      if (!rule.phases?.includes(info.phase) || (rule.when_qa_failed && !info.qaFailed)) continue;
      if (!rule.tools?.includes(toolName === "MultiEdit" ? "Edit" : toolName) &&
          !(files.length && rule.tools?.some(name => ["Edit", "Write"].includes(name)))) continue;
      if (rule.source_only && !paths.some(file => isSourceCode(file, current))) continue;
      if (rule.command_pattern && toolName === "Bash") {
        try {
          if (!new RegExp(rule.command_pattern).test((toolInput.command || "").trim())) continue;
        } catch {
          continue;
        }
      }
      deny(info, current, rule.reason || "当前阶段不允许此操作");
      return;
    }
  }

  allow();
}

main();
