#!/usr/bin/env node
/**
 * 阶段提醒 -- 配置驱动版（插件模式）
 *
 * 从 .claude/phase-config.json 读取 pipeline phases 配置，
 * 每次用户输入时注入当前阶段信息和允许/禁止操作列表。
 */

const { readHookEvent, projectRoot, writeHookOutput } = require("./hook-event");
const { detectPhase, loadConfig } = require("./phase-detector");

// 未命中禁止规则不代表已获用户授权。只提示当前实际适用的限制。
function restrictions(config, phase, qaFailed) {
  const guard = config?.guard || {};
  const blocked = [];
  for (const rule of guard.rules || []) {
    if (!rule.phases?.includes(phase) || (rule.when_qa_failed && !qaFailed)) continue;
    blocked.push(rule.source_only ? "编辑源码" : rule.reason || rule.tools.join("/"));
  }
  for (const rule of guard.skill_rules || []) {
    if (rule.phases?.includes(phase)) blocked.push(rule.reason || rule.skill_patterns.join("/"));
  }
  return [...new Set(blocked)];
}

// 缓存只用于提示去重，不参与门禁判断。按宿主会话、项目隔离，缓存失败仍输出提醒。
function repeated(event, projectDir, context) {
  if (!event.session_id) return false;
  const fs = require("fs");
  const path = require("path");
  const os = require("os");
  const digest = value => require("crypto").createHash("sha256").update(value).digest("hex");
  const dir = path.join(os.homedir(), ".cache", "opsx-workflow", "reminders");
  const target = path.join(dir, digest(JSON.stringify([event.session_id, projectDir])));
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const hash = digest(context);
    if (fs.existsSync(target) && fs.readFileSync(target, "utf8") === hash) return true;
    const tmp = target + "." + process.pid;
    fs.writeFileSync(tmp, hash, { flag: "wx", mode: 0o600 });
    fs.renameSync(tmp, target);
  } catch { return false; }
  return false;
}

function main() {
  const event = readHookEvent();
  const projectDir = projectRoot(event);
  const config = loadConfig(projectDir);
  const phaseInfo = detectPhase(projectDir, require("./runtime").sessionId(event));

  const phases = (config && config.pipeline && config.pipeline.phases) || {};
  const phaseConf = phases[String(phaseInfo.phase)] || {};
  const name = phaseConf.name ? `阶段${phaseInfo.phase}·${phaseConf.name}` : `阶段${phaseInfo.phase}`;

  const forbidden = restrictions(config, phaseInfo.phase, phaseInfo.qaFailed);

  let context = `# 工作流阶段检测\n`;
  context += `当前阶段：${name}\n`;
  context += `原因：${phaseInfo.reason}\n`;
  if (phaseInfo.level) context += phaseInfo.level + " " + phaseInfo.status + "\n";
  if (event.session_id && config?.reminder_mode === "on-change") {
    context += "会话选择使用 --session " + event.session_id + "\n";
  }
  if (phaseInfo.change) {
    context += `Change：${phaseInfo.change}\n`;
  }
  if (forbidden.length > 0) {
    context += `禁止的操作：${forbidden.join("、")}\n`;
  }
  if (phaseInfo.qaFailed) {
    context += `\nQA 未通过，必须返回编码阶段修复问题后再重新执行质量门禁。\n`;
  }

  // 阶段可理解性提醒（配置驱动可选字段，规范见 templates/standards/ai-output-understandability.md）
  if (phaseConf.reminder) {
    context += `\n理解优先：${phaseConf.reminder}\n`;
  }

  // Superpowers 提示
  const superpowers = phaseConf.superpowers;
  if (superpowers !== undefined) {
    context += `Superpowers：${superpowers ? "启用" : "禁用"}\n`;
  }

  // Skill 路由建议（按阶段过滤 GStack 等路由）
  if (config && config.skill_routing && config.skill_routing.enabled) {
    const routes = config.skill_routing.routes || [];
    const phaseRoutes = routes.filter(
      (r) => Array.isArray(r.phases) && r.phases.includes(phaseInfo.phase)
    );
    if (phaseRoutes.length > 0) {
      context += `\n## 可用 GStack Skill\n`;
      for (const r of phaseRoutes) {
        context += `- ${r.scenario} → 调用 ${r.skill}\n`;
      }
    }
  }

  if (config?.reminder_mode === "on-change" && repeated(event, projectDir, context)) {
    process.stdout.write("{}\n");
    return;
  }
  writeHookOutput("UserPromptSubmit", { additionalContext: context });
}

main();
