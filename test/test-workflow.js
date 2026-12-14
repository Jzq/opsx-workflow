const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const root = path.join(__dirname, "..");
const cli = path.join(root, "bin/opsx-workflow");

function withProject(name, run) {
  test(name, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opsx project "));
    try {
      run(dir);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

function hook(dir, script, event, env = {}) {
  const output = execFileSync(process.execPath, [path.join(root, "scripts", script)], {
    cwd: dir, input: JSON.stringify({ cwd: dir, ...event }), encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, OPSX_CHANGE: "", ...env },
  });
  return JSON.parse(output);
}

withProject("实际预设按小修、设计、QA 和复盘重测切换", (dir) => {
  execFileSync(process.execPath, [cli, "init", dir, "--preset", "full"]);
  const detect = () => JSON.parse(execFileSync(process.execPath, [cli, "detect", dir])).phase;
  const edit = { tool_name: "Edit", tool_input: { file_path: path.join(dir, "backend/app/main.py") } };
  const commit = { tool_name: "Bash", tool_input: { command: "git commit -m fix" } };
  const guard = (event) => hook(dir, "phase-guard.js", event);
  assert.equal(detect(), 3);
  assert.deepEqual(guard(edit), {});
  const change = path.join(dir, "openspec/changes/fix");
  fs.mkdirSync(change, { recursive: true });
  const write = (file, line) => fs.writeFileSync(path.join(change, file), line);
  assert.equal(detect(), 1);
  assert.equal(guard(edit).hookSpecificOutput.permissionDecision, "deny");
  write("proposal.md", "STATUS: APPROVED");
  write("tasks.md", "STATUS: PENDING_REVIEW");
  assert.equal(detect(), 2);
  write("tasks.md", "STATUS: IN_PROGRESS");
  assert.equal(detect(), 3);
  write("tasks.md", "STATUS: DONE");
  for (const report of ["", "RESULT: FAIL", "RESULT: NEEDS_USER_TEST"]) {
    write("qa_report.md", report);
    assert.equal(detect(), 4);
    assert.equal(guard(commit).hookSpecificOutput.permissionDecision, "deny");
  }
  write("qa_report.md", "RESULT: PASS");
  assert.equal(detect(), 5);
  assert.deepEqual(guard(commit), {});
  write("qa_report.md", "复盘发现漏测，需重验");
  write("tasks.md", "STATUS: IN_PROGRESS");
  assert.equal(detect(), 3);
  write("tasks.md", "STATUS: DONE");
  assert.equal(detect(), 4);
  write("qa_report.md", "RESULT: PASS");
  assert.equal(detect(), 5);
  fs.mkdirSync(path.join(dir, "openspec/changes/other"));
  assert.equal(detect(), 1);
  const selected = hook(dir, "phase-reminder.js", {}, { OPSX_CHANGE: "fix" });
  assert.match(selected.hookSpecificOutput.additionalContext, /阶段5/);
});

withProject("minimal 重复初始化保留既有规则和状态", (dir) => {
  const init = () => execFileSync(process.execPath, [cli, "init", dir, "--preset", "minimal"]);
  init();
  fs.writeFileSync(path.join(dir, "CLAUDE.md"), "项目指定的评审点");
  fs.writeFileSync(path.join(dir, ".claude/phase-state.json"), JSON.stringify({ phase: 4 }));
  init();
  assert.equal(fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8"), "项目指定的评审点");
  assert.equal(JSON.parse(execFileSync(process.execPath, [cli, "detect", dir])).phase, 4);
});

withProject("Claude 安装可选 minimal 预设", (dir) => {
  execFileSync(process.execPath, [cli, "install", "claude", dir, "--preset", "minimal"]);
  const config = JSON.parse(fs.readFileSync(path.join(dir, ".claude/phase-config.json"), "utf8"));
  assert.equal(config.detection.strategy, "state-file");
  assert.ok(fs.existsSync(path.join(dir, ".claude/skills/opsx-workflow/SKILL.md")));
  assert.equal(fs.existsSync(path.join(dir, ".claude/hooks/check-gstack.sh")), false);
});

withProject("独立复制的 Codex 技能可初始化项目并保留既有指令", (dir) => {
  const skill = path.join(dir, ".agents/skills/opsx-workflow");
  fs.cpSync(path.join(root, ".agents/skills/opsx-workflow"), skill, { recursive: true });
  const init = () => execFileSync("python3", [path.join(skill, "scripts/init_project.py"), dir]);
  init();
  const instructions = path.join(dir, "AGENTS.md");
  const generated = fs.readFileSync(instructions, "utf8");
  assert.match(generated, /RESULT: NEEDS_USER_TEST/);
  assert.match(generated, /Codex Goal/);
  fs.appendFileSync(instructions, "\n本项目要求设计评审。\n");
  const existing = fs.readFileSync(instructions);
  init();
  assert.deepEqual(fs.readFileSync(instructions), existing);
  assert.equal(fs.existsSync(path.join(dir, ".claude")), false);
});

// 技能作为插件安装时门禁由插件 hooks 提供，项目内不再注册一份。
withProject("插件内的 Codex 技能只安装指令和阶段配置", (dir) => {
  const plugin = path.join(dir, "plugin");
  fs.mkdirSync(path.join(plugin, ".claude-plugin"), { recursive: true });
  fs.writeFileSync(path.join(plugin, ".claude-plugin/plugin.json"), '{"name":"dev-flow"}');
  fs.cpSync(path.join(root, ".agents/skills/opsx-workflow"), path.join(plugin, ".agents/skills/opsx-workflow"), { recursive: true });
  const project = path.join(dir, "project");
  fs.mkdirSync(project);
  const output = execFileSync("python3", [path.join(plugin, ".agents/skills/opsx-workflow/scripts/init_project.py"), project], { encoding: "utf8" });
  assert.match(output, /插件 hooks/);
  assert.ok(fs.existsSync(path.join(project, "AGENTS.md")));
  assert.ok(fs.existsSync(path.join(project, ".codex/phase-config.json")));
  assert.equal(fs.existsSync(path.join(project, ".codex/hooks.json")), false);
  assert.equal(fs.existsSync(path.join(project, ".agents/skills")), false);
});

withProject("Codex 安装为已有项目补齐规范，保留用户内容和定制文件", (dir) => {
  const guide = path.join(dir, "AGENTS.md");
  fs.writeFileSync(guide, "# 项目规则\n设计须确认。\n");
  const install = () => execFileSync(process.execPath, [cli, "install", "codex", dir]);
  install();
  const generated = fs.readFileSync(guide, "utf8");
  assert.ok(generated.startsWith("# 项目规则\n设计须确认。\n"));
  for (const relative of [".codex/karpathy.md", ".codex/standards/ai-output-understandability.md"]) {
    assert.ok(generated.includes(relative));
    assert.ok(fs.statSync(path.join(dir, relative)).size > 0);
  }
  const errors = path.join(dir, ".codex/standards/errors.md");
  fs.writeFileSync(errors, "项目自定义错误码");
  install();
  assert.equal(fs.readFileSync(errors, "utf8"), "项目自定义错误码");
  assert.equal(fs.readFileSync(guide, "utf8"), generated);
});

for (const [platform, relative] of [
  ["codex", ".agents/skills/opsx-workflow/references/workflow.md"],
  ["claude", ".claude/skills/opsx-workflow/references/workflow.md"],
]) {
  withProject(platform + " 安装及升级保留项目定制并提供技术栈生成规则", dir => {
    const doc = path.join(dir, relative);
    fs.mkdirSync(path.dirname(doc), { recursive: true });
    fs.writeFileSync(doc, "# 项目自定义流程\n");
    const install = () => execFileSync(process.execPath, [cli, "install", platform, dir]);
    install();
    const rules = fs.readFileSync(doc, "utf8");
    assert.ok(rules.startsWith("# 项目自定义流程"));
    assert.match(rules, /新项目直接采用用户给出的技术栈和规范/);
    assert.match(rules, /已有项目直接根据当前代码识别技术栈/);
    assert.ok(rules.includes("tech-stack.md"));
    install();
    assert.equal(fs.readFileSync(doc, "utf8"), rules);
  });
}

// 模拟 Codex：没有 CLAUDE_PROJECT_DIR，事件 cwd 可能是子目录，hook 命令先切到项目根。
function codexHook(dir, script, event, cwd = dir) {
  const { CLAUDE_PROJECT_DIR, ...env } = process.env;
  return spawnSync(process.execPath, [path.join(dir, ".agents/skills/opsx-workflow/scripts", script)], {
    cwd: dir, input: JSON.stringify({ session_id: "s", cwd, ...event }), encoding: "utf8", env,
  });
}

withProject("Codex 门禁按 Codex 事件拦截 apply_patch、提交和危险命令", (dir) => {
  execFileSync(process.execPath, [cli, "install", "codex", dir]);
  const hook = (script, event, cwd) => codexHook(dir, script, event, cwd);
  const decision = (run) => JSON.parse(run.stdout).hookSpecificOutput?.permissionDecision;
  const patch = (file) => ({
    tool_name: "apply_patch",
    tool_input: { command: `*** Begin Patch\n*** Update File: ${file}\n@@\n-a\n+b\n*** End Patch` },
  });
  const change = path.join(dir, "openspec/changes/fix");
  fs.mkdirSync(change, { recursive: true });
  const planning = hook("phase-guard.js", { hook_event_name: "PreToolUse", ...patch("backend/app/main.py") }, path.join(dir, "backend"));
  assert.equal(decision(planning), "deny");
  assert.equal(decision(hook("phase-guard.js", { hook_event_name: "PreToolUse", ...patch("openspec/changes/fix/design.md") })), undefined);
  fs.writeFileSync(path.join(change, "proposal.md"), "STATUS: APPROVED\n");
  fs.writeFileSync(path.join(change, "tasks.md"), "STATUS: DONE\n");
  assert.deepEqual(JSON.parse(hook("phase-guard.js", { hook_event_name: "PreToolUse", ...patch("backend/app/main.py") }).stdout), {});
  const commit = hook("phase-guard.js", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "git commit -m fix" } });
  assert.equal(decision(commit), "deny");
  const danger = hook("phase-guard.js", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "rm -rf /" } });
  assert.equal(danger.status, 2);
  const reminder = hook("phase-reminder.js", { hook_event_name: "UserPromptSubmit" }, path.join(dir, "backend"));
  assert.match(JSON.parse(reminder.stdout).hookSpecificOutput.additionalContext, /阶段4/);
});

withProject("Codex 安装注册门禁，保留已有 hooks，并独立生成 Codex 阶段配置", (dir) => {
  const hooks = path.join(dir, ".codex/hooks.json");
  const custom = { hooks: { PreToolUse: [{ matcher: "Write", hooks: [{ type: "command", command: "echo mine" }] }] } };
  fs.mkdirSync(path.dirname(hooks), { recursive: true });
  fs.writeFileSync(hooks, JSON.stringify(custom));
  const install = () => execFileSync(process.execPath, [cli, "install", "codex", dir]);
  install();
  const parsed = JSON.parse(fs.readFileSync(hooks, "utf8"));
  assert.deepEqual(parsed.hooks.PreToolUse[0], custom.hooks.PreToolUse[0]);
  assert.equal(parsed.hooks.PreToolUse.length, 2);
  assert.ok(fs.existsSync(path.join(dir, ".codex/phase-config.json")));
  install();
  assert.deepEqual(JSON.parse(fs.readFileSync(hooks, "utf8")), parsed);
  fs.mkdirSync(path.join(dir, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".claude/phase-config.json"), "{}");
  fs.rmSync(path.join(dir, ".codex/phase-config.json"));
  install();
  assert.equal(fs.existsSync(path.join(dir, ".codex/phase-config.json")), true);
});

test("两端门禁实现和阶段语义一致，Codex 预设使用自己的工具路径", () => {
  const skill = path.join(root, ".agents/skills/opsx-workflow");
  for (const name of ["hook-event.js", "phase-detector.js", "phase-guard.js", "phase-reminder.js", "startup-check.js"]) {
    assert.deepEqual(fs.readFileSync(path.join(skill, "scripts", name)), fs.readFileSync(path.join(root, "scripts", name)));
  }
  const codex = JSON.parse(fs.readFileSync(path.join(skill, "references/presets/full.json")));
  const claude = JSON.parse(fs.readFileSync(path.join(root, "templates/presets/full.json")));
  for (const key of ["pipeline", "detection", "guard"]) assert.deepEqual(codex[key], claude[key]);
  assert.ok(!JSON.stringify(codex).includes(".claude/"));
});

// 分别调用 Codex 技能与 Claude 插件实际公开的入口。
const generators = {
  codex: path.join(root, ".agents/skills/opsx-workflow/scripts/render_project.py"),
  claude: path.join(root, "scripts/render-project-guide.py"),
};
const payload = JSON.stringify({
  name: "示例项目", developer: "jizhiqiang", overview: "验证生成器", stack: "Python 3.12 + FastAPI", architecture: "单体应用",
  health: "本地 pytest", basis: "用户确认",
  standard_keys: ["fastapi", "architecture"],
  standards: {
    "tech-stack": "# 技术栈规范\n\n## 选型结论\nPython 3.12 + FastAPI。\n## 目录与编码约束\napp/ 放 HTTP 路由。\n## 命令入口\n在项目根运行 pytest，目前未执行。\n## 依据\n用户确认。",
    fastapi: "# FastAPI 规范\n\n适用场景：app/ 的 HTTP 接口。\n## 编码约束\n路由校验请求，交给应用层处理。\n## 验证方法\n用 TestClient 断言非法参数返回 422。\n## 依据\n用户选型及项目接口约定。",
  },
});

function generate(platform, dir, input = payload, env = {}) {
  return spawnSync("python3", [generators[platform], platform, dir], {
    input, encoding: "utf8", env: { ...process.env, ...env },
  });
}

withProject("Claude 一条命令安装、校验和生成，并可直接复用约定", dir => {
  const facts = path.join(dir, "facts.json");
  const agreement = path.join(dir, "confirmed.json");
  fs.writeFileSync(facts, JSON.stringify({ technologies: { planned: ["FastAPI", "统一异常处理"] } }));
  fs.writeFileSync(agreement, payload);
  const run = (...args) => execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  const plan = JSON.parse(run("plan", dir, "--agreement", facts));
  assert.ok(plan.documents.includes("errors"));
  assert.deepEqual(fs.readdirSync(dir).sort(), ["confirmed.json", "facts.json"]);
  const report = run("init", dir, "--preset", "minimal", "--agreement", agreement);
  assert.match(report, /"valid": true/);
  assert.equal(report.split('"valid"').length, 2);
  const guide = path.join(dir, "CLAUDE.md");
  const before = fs.readFileSync(guide, "utf8");
  assert.match(before, /完整五阶段开发流程/);
  assert.ok(fs.existsSync(path.join(dir, ".claude/standards/fastapi.md")));
  run("init", dir, "--preset", "minimal", "--reuse");
  assert.equal(fs.readFileSync(guide, "utf8"), before);
});

for (const platform of ["codex", "claude"]) {
  const folder = platform === "codex" ? ".codex" : ".claude";
  withProject(platform + " 项目手册不重复五阶段，标明技术栈规范且可重复执行", (dir) => {
    execFileSync(process.execPath, [cli, "install", platform, dir]);
    const guide = path.join(dir, platform === "codex" ? "AGENTS.md" : "CLAUDE.md");
    assert.equal(generate(platform, dir).status, 0);
    const text = fs.readFileSync(guide, "utf8");
    assert.equal((text.match(/^### 阶段 [1-5]：/gm) || []).length, 5);
    assert.ok(text.includes(folder + "/standards/tech-stack.md"));
    assert.ok(text.includes("## 开发流程分级"));
    assert.ok(text.includes("## AI 产出可理解性规范"));
    assert.ok(text.includes("RESULT: NEEDS_USER_TEST"));
    assert.ok(fs.readFileSync(path.join(dir, folder, "standards/tech-stack.md"), "utf8").includes("FastAPI"));
    assert.equal(generate(platform, dir).status, 0);
    assert.equal(fs.readFileSync(guide, "utf8"), text);
  });
}

withProject("已有根文档只更新工具区块，保留项目指令并展开一份五阶段", (dir) => {
  const guide = path.join(dir, "AGENTS.md");
  fs.writeFileSync(guide, "# 团队规则\n设计须评审。\n");
  assert.equal(generate("codex", dir).status, 0);
  assert.ok(fs.readFileSync(guide, "utf8").startsWith("# 团队规则\n设计须评审。\n"));
  fs.appendFileSync(guide, "\n区块之后的自定义说明。\n");
  assert.equal(generate("codex", dir).status, 0);
  const updated = fs.readFileSync(guide, "utf8");
  assert.ok(updated.endsWith("\n区块之后的自定义说明。\n"));
  assert.equal(updated.match(/### 阶段 1：/g).length, 1);
});

withProject("生成器拒绝非对象输入，并在非 UTF-8 区域设置下正常工作", (dir) => {
  const invalid = generate("claude", dir, "[]");
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /JSON 对象/);
  let locales = "";
  try {
    locales = execFileSync("locale", ["-a"], { encoding: "utf8" });
  } catch {}
  if (/^zh_CN\.GBK$/m.test(locales)) {
    const run = generate("claude", dir, payload, { LC_ALL: "zh_CN.GBK", PYTHONUTF8: "0" });
    assert.equal(run.status, 0, run.stderr);
    assert.ok(fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8").includes("示例项目"));
  }
});

for (const platform of ["claude", "codex"]) {
  for (const mode of ["plugin", "skill"]) {
    withProject(platform + " " + mode + " 从分发入口生成完整手册和专项规范", dir => {
      const codex = platform === "codex";
      const prefix = codex ? ".codex" : ".claude";
      const skill = (codex ? ".agents" : ".claude") + "/skills/opsx-workflow";
      const read = p => fs.readFileSync(path.join(dir, p), "utf8");
      const exists = p => fs.existsSync(path.join(dir, p));
      if (mode === "skill") execFileSync(process.execPath, [cli, "install", platform, dir]);
      else if (codex) execFileSync("python3", [path.join(root, skill, "scripts/init_project.py"), dir]);
      else execFileSync(process.execPath, [cli, "init", dir]);

      const renderer = mode === "plugin" ? generators[platform] : path.join(dir, skill, "scripts/render_project.py");
      const facts = JSON.parse(payload);
      facts.always_read = ["fastapi", "ai-output-understandability"];
      const render = () => execFileSync("python3", [renderer, platform, dir], { input: JSON.stringify(facts) });
      render();
      const guide = codex ? "AGENTS.md" : "CLAUDE.md";
      const text = read(guide);
      const delivery = text.split("### 阶段 5：")[1].split("\n## ")[0];
      const signature = "Co-Authored-By: jizhiqiang via " + (codex ? "Codex" : "Claude Code");
      assert.ok(delivery.includes("- **提交规范**：所有 git commit 末尾加 `" + signature + "`"));
      assert.match(delivery, /归档.*提交.*git log -1 --format=%B.*推送/);
      assert.equal(delivery.split("归档当前 change").length - 1, 1);
      assert.equal(text.split("openspec/changes/<name>/").length - 1, 1);
      assert.doesNotMatch(text, /### 自动推进与人工决策/);
      assert.ok(text.includes(codex ? "### Codex Goal" : "在当前 change 记录下一步"));
      for (const key of facts.always_read) {
        const filename = prefix + "/standards/" + key + ".md";
        assert.equal(text.split(filename).length - 1, 1);
        assert.ok(text.includes(codex ? "每次会话开始时必须读取 [" + key + "](" + filename + ")" : "@" + filename));
      }
      const headings = [...text.matchAll(/^## (.+)$/gm)].map(match => match[1]);
      assert.deepEqual(headings, ["项目概述", "编码原则（Karpathy 四原则）", "规范文档",
        "AI 产出可理解性规范", "开发流程分级", "完整五阶段开发流程", "架构约束", "项目信息", "Health Stack"]);
      assert.equal((text.match(/^### 阶段 [1-5]：/gm) || []).length, 5);
      for (const match of text.matchAll(/\]\(([^)]+)\)/g)) assert.ok(exists(match[1]), match[1]);
      assert.ok(exists(prefix + "/standards/architecture.md"));
      assert.ok(exists(prefix + "/standards/fastapi.md"));
      assert.ok(!exists(prefix + "/standards/workflow.md"));
      assert.ok(!text.includes(prefix + "/standards/workflow.md"));
      assert.ok(!exists(prefix + "/standards/ddd.md"));
      assert.ok(exists(prefix + "/karpathy.md"));
      assert.equal(exists(".agents/standards"), false);
      assert.equal(exists(skill + "/SKILL.md"), mode === "skill");
      assert.equal(exists(skill + "/references/authoring-standards.md"), mode === "skill");
      assert.equal(exists(".codex/hooks.json"), codex && mode === "skill");
      assert.equal(exists(codex ? ".claude" : ".codex"), false);
      render();
      assert.equal(read(guide), text);
    });
  }
}

withProject("双端共存的插件和独立技能各读取本平台配置", dir => {
  for (const platform of ["claude", "codex"]) {
    execFileSync(process.execPath, [cli, "install", platform, dir]);
    const config = path.join(dir, "." + platform, "phase-config.json");
    const data = JSON.parse(fs.readFileSync(config));
    data.pipeline.phases["3"].name = platform;
    fs.writeFileSync(config, JSON.stringify(data));
  }
  assert.match(hook(dir, "phase-reminder.js", {}).hookSpecificOutput.additionalContext, /阶段3·claude/);
  const cmd = JSON.parse(fs.readFileSync(path.join(root, "hooks/codex.json"))).hooks.UserPromptSubmit[0].hooks[0].command;
  const output = execFileSync("sh", ["-c", cmd], {
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: root, CLAUDE_PROJECT_DIR: dir },
    cwd: dir, input: JSON.stringify({ cwd: dir }),
  });
  assert.match(JSON.parse(output).hookSpecificOutput.additionalContext, /阶段3·codex/);
  assert.match(codexHook(dir, "phase-reminder.js", {}).stdout, /阶段3·codex/);
});

withProject("旧 Codex 规范、共享状态和手写手册升级后仍生效", dir => {
  fs.mkdirSync(path.join(dir, ".agents/standards"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".agents/standards/errors.md"), "# 团队错误码\n使用 E42\n");
  fs.mkdirSync(path.join(dir, ".claude"), { recursive: true });
  const shared = JSON.parse(fs.readFileSync(path.join(root, "templates/presets/minimal.json")));
  shared.source_patterns = ["custom/"];
  fs.writeFileSync(path.join(dir, ".claude/phase-config.json"), JSON.stringify(shared));
  fs.writeFileSync(path.join(dir, ".claude/phase-state.json"), '{"phase":4}');
  fs.writeFileSync(path.join(dir, "AGENTS.md"), "# 项目规范\n\n## 架构约束\n\n保留人工复核。\n");
  execFileSync(process.execPath, [cli, "install", "codex", dir]);
  assert.equal(generate("codex", dir).status, 0);
  const guide = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");
  assert.equal((guide.match(/^## 架构约束$/gm) || []).length, 1);
  assert.ok(guide.includes("保留人工复核。"));
  assert.ok(guide.includes(".codex/standards/errors.md"));
  const config = JSON.parse(fs.readFileSync(path.join(dir, ".codex/phase-config.json")));
  assert.deepEqual(config.source_patterns, ["custom/"]);
  assert.equal(config.detection.state_file.path, ".codex/phase-state.json");
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, config.detection.state_file.path))).phase, 4);
  assert.equal(fs.readFileSync(path.join(dir, ".codex/standards/errors.md"), "utf8"), "# 团队错误码\n使用 E42\n");
});

withProject("手写第五阶段升级时补足交付规则，保留团队指定署名", dir => {
  const guide = path.join(dir, "AGENTS.md");
  const original = "# 团队手册\n\n## 完整五阶段开发流程\n\n### 阶段 5：团队交付\n先通知值班同事。\n";
  for (const custom of [false, true]) {
    const teamRule = "- **提交规范**：所有 git commit 末尾加 `Co-Authored-By: team via Codex`";
    fs.writeFileSync(guide, original + (custom ? teamRule + "\n" : ""));
    assert.equal(generate("codex", dir).status, 0);
    const result = fs.readFileSync(guide, "utf8");
    assert.ok(result.includes(original));
    assert.ok(result.includes("git log -1 --format=%B"));
    assert.ok(result.includes(custom ? teamRule : "Co-Authored-By: jizhiqiang via Codex"));
    assert.equal((result.match(/Co-Authored-By:/g) || []).length, 1);
    assert.equal(generate("codex", dir).status, 0);
    assert.equal(fs.readFileSync(guide, "utf8"), result);
  }
});

withProject("缺失选定技术或专项正文只有摘要时阻止生成", dir => {
  const facts = JSON.parse(payload);
  facts.standard_keys.push("kotlin");
  let run = generate("codex", dir, JSON.stringify(facts));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /kotlin/);
  facts.standards.kotlin = "# Kotlin\n\n按需验证。";
  run = generate("codex", dir, JSON.stringify(facts));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /kotlin/);
  assert.ok(!fs.existsSync(path.join(dir, "AGENTS.md")));
});

withProject("按选型补齐模板、旧专项和宿主引用，重复生成保留手写内容", dir => {
  const folder = path.join(dir, ".codex/standards");
  fs.mkdirSync(folder, { recursive: true });
  const read = name => fs.readFileSync(path.join(folder, name + ".md"), "utf8");
  fs.writeFileSync(path.join(folder, "fastapi.md"), "# 服务规范\n\n账目写入按幂等键去重。\n## 验证方法\n待补充。\n");
  fs.writeFileSync(path.join(folder, "errors.md"), "# 团队异常规则\n\n使用 E42 表示数据冲突。\n");
  const facts = JSON.parse(payload);
  facts.standard_keys = ["fastapi", "ddd", "errors"];
  facts.standards.fastapi += "\n参考 [异常规范](.claude/standards/errors.md)。";
  assert.equal(generate("codex", dir, JSON.stringify(facts)).status, 0);
  const snapshot = fs.readdirSync(folder).sort().map(file => fs.readFileSync(path.join(folder, file), "utf8"));
  assert.match(read("errors"), /E42/);
  assert.match(read("errors"), /提交前自检/);
  assert.match(read("ddd"), /依赖方向/);
  assert.match(read("fastapi"), /按幂等键去重/);
  assert.match(read("fastapi"), /TestClient/);
  assert.ok(read("fastapi").includes("[异常规范](errors.md)"));
  assert.ok(!fs.existsSync(path.join(folder, "architecture.md")));
  assert.equal(generate("codex", dir, JSON.stringify(facts)).status, 0);
  assert.deepEqual(fs.readdirSync(folder).sort().map(file => fs.readFileSync(path.join(folder, file), "utf8")), snapshot);
  facts.standards.fastapi = facts.standards.fastapi.replace("errors.md", "unknown.md");
  // 新项目缺少被引用的规范时，在写首份文件之前返回缺项。
  const empty = path.join(dir, "empty");
  fs.mkdirSync(empty);
  assert.match(generate("codex", empty, JSON.stringify(facts)).stderr, /unknown.md/);
  assert.ok(!fs.existsSync(path.join(empty, "AGENTS.md")));
});

withProject("纯命令行项目按自己的选型生成规范", dir => {
  const facts = JSON.parse(payload);
  facts.stack = "Ruby 单文件命令行，存储在内存";
  facts.architecture = "命令行入口调用纯函数";
  facts.standard_keys = ["ruby"];
  facts.standards = {
    "tech-stack": "# 工具技术栈\n## 选型结论\nRuby。\n## 目录与编码约束\nbin 为 CLI 入口。\n## 命令入口\n在根目录运行 ruby test/test_sum.rb，目前未执行。\n## 依据\n用户确认。",
    ruby: "# Ruby 规范\n适用场景：bin/ 的命令入口。\n## 编码约束\n输入解析与纯函数分离。\n## 验证方法\n用 Minitest 核对非法输入时的退出码。\n## 依据\n项目测试约定。",
  };
  assert.equal(generate("codex", dir, JSON.stringify(facts)).status, 0);
  assert.deepEqual(fs.readdirSync(path.join(dir, ".codex/standards")).sort(),
    ["ai-output-understandability.md", "ruby.md", "tech-stack.md"]);
});

withProject("共享约定跨入口复用，拒绝另定项目决定，决定获批后替换待定项", dir => {
  const facts = JSON.parse(payload);
  facts.pending = { fastapi: ["公开标识的类型和范围。"] };
  facts.always_read = ["fastapi"];
  const source = path.join(dir, "agreed.json");
  fs.writeFileSync(source, JSON.stringify(facts));
  for (const platform of ["claude", "codex"]) {
    execFileSync(process.execPath, [cli, "install", platform, dir]);
    const folder = platform === "claude" ? ".claude" : ".agents";
    const local = path.join(dir, folder, "skills/opsx-workflow/scripts/render_project.py");
    const args = platform === "claude" ? ["--agreement", source] : ["--reuse"];
    execFileSync("python3", [local, platform, dir, ...args]);
  }
  const agreement = path.join(dir, ".opsx/project-agreement.json");
  assert.ok(fs.existsSync(agreement));
  assert.ok(!fs.existsSync(path.join(dir, ".claude/project-agreement.json")));
  assert.ok(!fs.existsSync(path.join(dir, ".codex/project-agreement.json")));
  const doc = host => fs.readFileSync(path.join(dir, "." + host, "standards/fastapi.md"), "utf8");
  assert.equal(doc("claude"), doc("codex"));
  assert.match(doc("claude"), /待确认：公开标识的类型和范围/);
  assert.match(fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8"), /^@\.claude\/standards\/fastapi.md$/m);
  assert.match(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8"), /每次会话开始时必须读取 \[fastapi\]/);
  facts.pending = {};
  facts.standards.fastapi += "\n公开标识使用不透明字符串。\n";
  const old = doc("codex");
  assert.match(generate("codex", dir, JSON.stringify(facts)).stderr, /已有项目约定不同/);
  assert.equal(doc("codex"), old);
  fs.writeFileSync(agreement, JSON.stringify(facts));
  for (const host of ["claude", "codex"]) {
    execFileSync("python3", [generators[host], host, dir, "--reuse"]);
    assert.doesNotMatch(doc(host), /待确认：公开标识/);
    assert.match(doc(host), /不透明字符串/);
  }
});

withProject("升级继承另一宿主同名非空章节；输出手改冲突保留现场", dir => {
  const where = path.join(dir, ".claude/standards");
  fs.mkdirSync(where, { recursive: true });
  fs.writeFileSync(path.join(where, "fastapi.md"), "# 原有规范\n\n## 编码约束\n写入必须检查幂等键。\n");
  assert.equal(generate("codex", dir).status, 0);
  const read = platform => fs.readFileSync(path.join(dir, "." + platform, "standards/fastapi.md"), "utf8");
  assert.match(read("codex"), /写入必须检查幂等键/);
  assert.match(read("codex"), /路由校验请求/);
  execFileSync("python3", [generators.claude, "claude", dir, "--reuse"]);
  assert.equal(read("claude"), read("codex"));
  fs.appendFileSync(path.join(where, "fastapi.md"), "\n公开数据先脱敏。\n");
  assert.match(generate("codex", dir).stderr, /手写规则/);
  assert.match(read("claude"), /公开数据先脱敏/);
  assert.doesNotMatch(read("codex"), /公开数据先脱敏/);
});

withProject("旧项目的两个宿主有不同规则时，只采用涵盖双方原文的合并稿", dir => {
  const facts = JSON.parse(payload);
  const rules = ["必须保留幂等键。", "错误响应必须关联请求编号。"];
  for (const [i, host] of ["claude", "codex"].entries()) {
    const folder = path.join(dir, "." + host, "standards");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "fastapi.md"), "# 原规范\n## 编码约束\n" + rules[i] + "\n");
  }
  assert.match(generate("codex", dir).stderr, /存在差异/);
  assert.ok(!fs.existsSync(path.join(dir, ".codex/project-agreement.json")));
  facts.standards.fastapi = facts.standards.fastapi.replace("## 验证方法", rules.join("\n") + "\n## 验证方法");
  assert.equal(generate("codex", dir, JSON.stringify(facts)).status, 0);
  assert.equal(generate("claude", dir, "").status, 0);
  for (const host of ["claude", "codex"]) {
    const body = fs.readFileSync(path.join(dir, "." + host, "standards/fastapi.md"), "utf8");
    for (const rule of rules) assert.equal(body.split(rule).length - 1, 1);
  }
});

withProject("选型调整后移除旧生成规范的执行入口，保留团队原件", dir => {
  assert.equal(generate("codex", dir).status, 0);
  const agreement = path.join(dir, ".codex/project-agreement.json");
  const facts = JSON.parse(fs.readFileSync(agreement));
  facts.standard_keys = ["architecture"];
  delete facts.standards.fastapi;
  fs.writeFileSync(agreement, JSON.stringify(facts));
  assert.equal(generate("codex", dir, "").status, 0);
  assert.ok(fs.existsSync(path.join(dir, ".codex/standards/fastapi.md")));
  assert.doesNotMatch(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8"), /standards\/fastapi\.md/);
});

for (const host of ["claude", "codex"]) {
  withProject(host + " 旧流程迁入根手册，保留团队规则并更新互引", dir => {
    const folder = path.join(dir, "." + host, "standards");
    fs.mkdirSync(folder, { recursive: true });
    const legacy = path.join(folder, "workflow.md");
    fs.writeFileSync(legacy, "# 交付流程\n\n## 评审约定\n\n发布前核对 [服务](fastapi.md) 的回归结果。\n");
    const facts = JSON.parse(payload);
    facts.standard_keys.push("workflow");
    facts.always_read = ["workflow"];
    facts.standards.workflow = "# 流程补充\n\n归档前记录灰度结果。";
    facts.standards.fastapi += "\n见 [交付流程](workflow.md)。\n";
    facts.pending = { workflow: ["灰度观察时长。"] };
    assert.equal(generate(host, dir, JSON.stringify(facts)).status, 0);
    const name = host === "codex" ? "AGENTS.md" : "CLAUDE.md";
    const readGuide = () => fs.readFileSync(path.join(dir, name), "utf8");
    const guide = readGuide();
    assert.match(guide, /归档前记录灰度结果/);
    assert.match(guide, /待确认：灰度观察时长/);
    assert.ok(guide.includes("发布前核对 [服务](." + host + "/standards/fastapi.md) 的回归结果。"));
    assert.equal(fs.existsSync(legacy), false);
    assert.ok(!guide.includes("/standards/workflow.md"));
    assert.ok(fs.readFileSync(path.join(folder, "fastapi.md"), "utf8").includes("../../" + name + "#完整五阶段开发流程"));
    assert.equal(generate(host, dir, "").status, 0);
    assert.equal(readGuide(), guide);
  });
}

withProject("独立事实输入统一归属、按条件生成，不共享约定", dir => {
  const facts = JSON.parse(payload);
  delete facts.standard_keys;
  delete facts.standards;
  facts.open_decisions = ["typescript"];
  facts.team_rules = [{ topic: "pinia", text: "缓存失效后必须重新读取。", source: "团队已确认的缓存约定" }];
  let baseline;
  for (const host of ["claude", "codex"]) {
    const project = path.join(dir, host);
    fs.mkdirSync(project);
    // 两次访谈的描述和命令状态可以不同，专项强制条款仍须一致。
    facts.architecture = host === "claude" ? "从 API 分层描述项目。" : "从模块边界描述项目。";
    facts.health = host === "claude" ? "应用尚未创建。" : "业务命令待核实。";
    facts.technologies = { planned: host === "claude"
      ? ["Vue 3", "Vue Router", "Pinia", "Vitest", "Postgres", "UnknownLib"]
      : ["unknownlib", "postgresql", "vitest", "pinia", "vue-router", "vue"] };
    const agreed = path.join(project, "previous-agreement.json");
    fs.writeFileSync(agreed, JSON.stringify(facts));
    execFileSync("python3", [generators[host], host, project, "--agreement", agreed]);
    const folder = path.join(project, "." + host, "standards");
    const files = Object.fromEntries(fs.readdirSync(folder).sort().map(file =>
      [file, fs.readFileSync(path.join(folder, file), "utf8").replaceAll(host === "claude" ? "CLAUDE.md" : "AGENTS.md", "HOST.md")]));
    assert.deepEqual(Object.keys(files), ["ai-output-understandability.md", "postgresql.md",
      "tech-stack.md", "testing.md", "ui.md", "vue.md"]);
    assert.match(files["tech-stack.md"], /尚无内置专项条款：unknownlib/);
    assert.match(files["vue.md"], /\[PINIA-01\]/);
    assert.match(files["vue.md"], /缓存失效后必须重新读取/);
    assert.match(files["testing.md"], /是否启用 TypeScript 待确认/);
    if (baseline) assert.deepEqual(files, baseline);
    baseline = files;
    assert.equal(generate(host, project, "").status, 0);
  }
});

withProject("纯后端只启用已采用的规则，待定和冲突均不落成已选项", dir => {
  const facts = JSON.parse(payload);
  delete facts.standard_keys;
  delete facts.standards;
  facts.technologies = { adopted: ["FastAPI", "pytest"], undecided: ["vue"] };
  const agreed = path.join(dir, "previous-agreement.json");
  fs.writeFileSync(agreed, JSON.stringify(facts));
  execFileSync("python3", [generators.codex, "codex", dir, "--agreement", agreed]);
  assert.deepEqual(fs.readdirSync(path.join(dir, ".codex", "standards")).sort(),
    ["ai-output-understandability.md", "fastapi.md", "tech-stack.md", "testing.md"]);
  const empty = path.join(dir, "conflict");
  fs.mkdirSync(empty);
  facts.technologies.planned = ["Vue 3"];
  const result = generate("claude", empty, JSON.stringify(facts));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /采用状态冲突/);
  assert.deepEqual(fs.readdirSync(empty), []);
});

withProject("新约定按项目编写，保留整篇团队规范和零散约束", dir => {
  const facts = JSON.parse(payload);
  const stackDoc = facts.standards["tech-stack"].split("\n## 依据")[0];
  delete facts.standards;
  delete facts.standard_keys;
  facts.technologies = { planned: ["Go", "FastAPI"] };
  facts.team_rules = [{ topic: "go", text: "必须传播请求取消。", source: "团队规约" }];
  facts.open_decisions = ["money-wire"];
  const source = { title: "示例资料", url: "https://example.org/guide", consulted: "仅供测试的资料记录" };
  facts.research = { "tech-stack": [source], go: [source] };
  const plan = spawnSync("python3", [generators.codex, "codex", dir, "--plan"], {
    input: JSON.stringify({ technologies: facts.technologies }), encoding: "utf8",
  });
  assert.equal(plan.status, 0, plan.stderr);
  assert.deepEqual(JSON.parse(plan.stdout).documents, ["ai-output-understandability", "fastapi", "go", "tech-stack"]);
  assert.deepEqual(JSON.parse(plan.stdout).research_documents, ["fastapi", "go", "tech-stack"]);
  const withErrors = spawnSync("python3", [generators.codex, "codex", dir, "--plan"], {
    input: JSON.stringify({
      technologies: { planned: [...facts.technologies.planned, "统一异常处理"] },
      open_decisions: ["error-ranges"],
    }), encoding: "utf8",
  });
  assert.equal(withErrors.status, 0, withErrors.stderr);
  const errorPlan = JSON.parse(withErrors.stdout);
  assert.ok(errorPlan.documents.includes("errors"));
  assert.ok(errorPlan.always_read.includes("errors"));
  assert.match(errorPlan.pending.errors.join("\n"), /号段待确认/);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.match(generate("codex", dir, JSON.stringify(facts)).stderr, /按项目撰写正文/);
  const original = "# 团队接口约定\r\n\r\n响应必须包含工单编号。\r\n\r\n## 依据\r\n团队 API 手册";
  facts.project_documents = {
    fastapi: { kind: "provided", source: "团队 API 手册", text: original },
    go: { kind: "authored", source: "项目接口和团队规约", read_when: "修改请求取消传播时",
      text: "# Go 服务\n适用范围：请求处理。\n## 编码约束\n业务函数接收调用方提供的 context。必须传播请求取消。\n" },
    "tech-stack": { kind: "authored", source: "项目选型", text: stackDoc.replace("Python 3.12 + FastAPI", "Go 服务 + FastAPI") },
  };
  facts.phase_actions = { "4": "从消费端取消请求，确认服务端及时退出。" };
  const lost = JSON.parse(JSON.stringify(facts));
  lost.project_documents.go.text = lost.project_documents.go.text.replace(facts.team_rules[0].text, "传播上下文。");
  assert.match(generate("codex", dir, JSON.stringify(lost)).stderr, /遗漏.*团队规约/);
  const checksOnly = JSON.parse(JSON.stringify(facts));
  checksOnly.project_documents.go.text = "# Go 服务\n适用范围：请求处理。\n## 验证方法\n取消请求。";
  checksOnly.team_rules = [];
  assert.match(generate("codex", dir, JSON.stringify(checksOnly)).stderr, /go\.md.*编码约束/);
  const unplanned = JSON.parse(JSON.stringify(facts));
  unplanned.project_documents.testing = unplanned.project_documents.go;
  assert.match(generate("codex", dir, JSON.stringify(unplanned)).stderr, /未列入.*testing/);
  const missingResearch = JSON.parse(JSON.stringify(facts));
  delete missingResearch.research.go;
  assert.match(generate("codex", dir, JSON.stringify(missingResearch)).stderr, /实际查阅.*go/);
  missingResearch.research.go = [{ ...source, url: "未打开的资料" }];
  assert.match(generate("codex", dir, JSON.stringify(missingResearch)).stderr, /go\.md.*页面链接/);
  assert.deepEqual(fs.readdirSync(dir), []);
  for (const host of ["codex", "claude"]) {
    const out = generate(host, dir, JSON.stringify(facts));
    assert.equal(out.status, 0, out.stderr);
    const doc = key => fs.readFileSync(path.join(dir, "." + host, "standards", key + ".md"), "utf8");
    assert.equal(doc("fastapi"), original);
    const agreed = fs.existsSync(path.join(dir, ".codex/project-agreement.json"))
      ? path.join(dir, ".codex/project-agreement.json") : path.join(dir, ".claude/project-agreement.json");
    assert.deepEqual(JSON.parse(fs.readFileSync(agreed, "utf8")).research, facts.research);
    assert.match(doc("go"), /必须传播请求取消/);
    assert.doesNotMatch(doc("go"), /取消请求，确认服务端及时退出|## 验证方法|## 依据/);
    const book = fs.readFileSync(path.join(dir, host === "codex" ? "AGENTS.md" : "CLAUDE.md"), "utf8");
    assert.match(book, /金额传输类型待确认/);
    assert.match(book, /修改请求取消传播时阅读 \[Go 服务\]/);
    const qaSection = book.split("### 阶段 4：")[1].split("### 阶段 5：")[0];
    assert.match(qaSection, /从消费端取消请求/);
    assert.equal(book.split("从消费端取消请求").length, 2);
    assert.equal(generate(host, dir, "").status, 0);
  }
});

withProject("局部团队条款按来源取代冲突的内置规则", dir => {
  const facts = JSON.parse(payload);
  const quote = "路由通过消息队列提交任务，禁止同步调用业务用例。";
  const vite = "客户端可读取的构建变量和静态资源不得包含服务端凭证。";
  facts.technologies = { adopted: ["fastapi", "vite"] };
  const source = { title: "示例资料", url: "https://example.org/guide", consulted: "仅供测试的资料记录" };
  facts.research = { "tech-stack": [source], fastapi: [source] };
  facts.team_rules = [{ topic: "fastapi", source: "团队 HTTP 消息契约", text: quote }];
  facts.project_documents = {
    "tech-stack": { kind: "authored", source: "已确认选型",
      text: facts.standards["tech-stack"].split("\n## 依据")[0].replace("## 命令入口", "### 前端构建配置\n" + vite + "\n## 命令入口") },
    fastapi: { kind: "authored", source: "团队 HTTP 消息契约", overrides: { "FASTAPI-01": quote },
      text: facts.standards.fastapi.split("\n## 依据")[0].replace("路由校验请求，交给应用层处理。", quote) },
  };
  delete facts.standard_keys;
  delete facts.standards;
  const omitted = JSON.parse(JSON.stringify(facts));
  omitted.project_documents["tech-stack"].text = omitted.project_documents["tech-stack"].text.replace(vite, "");
  assert.match(generate("codex", dir, JSON.stringify(omitted)).stderr, /VITE-01/);
  omitted.project_documents["tech-stack"].text += "\n## 验证方法\n" + vite;
  assert.match(generate("codex", dir, JSON.stringify(omitted)).stderr, /VITE-01/);
  const redundant = JSON.parse(JSON.stringify(facts));
  redundant.project_documents["tech-stack"].text += "\n## 依据\n团队约定";
  assert.match(generate("codex", dir, JSON.stringify(redundant)).stderr, /请把“依据”合入/);
  redundant.project_documents["tech-stack"].text = facts.project_documents["tech-stack"].text + "\n## 适用的内置条款\n" + vite;
  assert.match(generate("codex", dir, JSON.stringify(redundant)).stderr, /请把“适用的内置条款”合入/);
  const result = generate("codex", dir, JSON.stringify(facts));
  assert.equal(result.status, 0, result.stderr);
  const read = key => fs.readFileSync(path.join(dir, ".codex", "standards", key + ".md"), "utf8");
  assert.ok(read("fastapi").includes(quote));
  assert.doesNotMatch(read("fastapi"), /路由校验请求并调用业务用例/);
  assert.match(read("tech-stack"), /### 前端构建配置\n客户端可读取的构建变量和静态资源不得包含服务端凭证/);
  assert.doesNotMatch(read("tech-stack"), /^## (依据|适用的内置条款)/m);
});

withProject("按开发场景验证实施、验收与原文来源，并跨宿主重放", dir => {
  const facts = JSON.parse(payload);
  delete facts.standards;
  delete facts.standard_keys;
  facts.technologies = { planned: ["Redis"] };
  facts.standard_layout = "scenario-based";
  const source = {
    title: "Redis SET",
    url: "https://redis.io/docs/latest/commands/set/",
    section: "Options",
    consulted: "SET 的 EX 参数可在写入值时同时设置秒级过期时间。",
  };
  facts.research = { redis: [source], "tech-stack": [source] };
  facts.project_documents = {
    redis: {
      kind: "authored", source: "项目选型和 Redis 文档",
      text: "# Redis\n\n适用范围为详情缓存。\n\n## 编码约束\n\n缓存需要配置过期。\n",
    },
    "tech-stack": {
      kind: "authored", source: "项目选型",
      text: "# 技术栈\n\n## 选型结论\n\nRedis。\n\n## 目录与编码约束\n\n"
        + "### 接入详情缓存\n\n- 实施：在存储适配器里集中设置详情缓存的过期时间。\n"
        + "- 验收：写入后检查详情键具有正的剩余有效期。\n\n## 命令入口\n\n应用验收命令待落地。\n",
      coverage: [{ heading: "接入详情缓存", sources: [source.url] }],
    },
  };
  const generateFacts = () => generate("codex", dir, JSON.stringify(facts));
  assert.match(generateFacts().stderr, /redis\.md.*coverage/);

  const redis = facts.project_documents.redis;
  redis.text += "\n### 写入详情键\n\n- 实施：用带 EX 的 SET 写入详情和值的有效期。\n";
  redis.coverage = [{ heading: "写入详情键", sources: [source.url] }];
  assert.match(generateFacts().stderr, /写入详情键.*验收/);
  const implemented = redis.text;
  redis.text += "\n```text\n- 验收：此行只是示例。\n```\n";
  assert.match(generateFacts().stderr, /写入详情键.*验收/);
  redis.text = implemented;
  redis.text += "- 验收：写入后执行 TTL，检查返回值大于零且不超过配置的过期秒数。\n";
  redis.coverage[0].sources = ["https://example.org/unregistered"];
  assert.match(generateFacts().stderr, /写入详情键.*未登记/);
  redis.coverage[0].sources = [source.url];
  delete facts.research.redis[0].section;
  assert.match(generateFacts().stderr, /redis\.md.*章节/);
  facts.research.redis[0].section = "Options";
  assert.deepEqual(fs.readdirSync(dir), []);

  const output = generateFacts();
  assert.equal(output.status, 0, output.stderr);
  const pathFor = host => path.join(dir, "." + host, "standards", "redis.md");
  const doc = fs.readFileSync(pathFor("codex"), "utf8");
  assert.ok(doc.includes("[Redis SET](<" + source.url + ">)"));
  assert.match(doc, /写入详情键.*Options/);
  for (const host of ["codex", "claude"]) {
    const reused = generate(host, dir, "");
    assert.equal(reused.status, 0, reused.stderr);
    assert.equal(fs.readFileSync(pathFor(host), "utf8"), doc);
  }
});

withProject("按实际组件规划任意技术，并记录各模块的源码与验证入口", dir => {
  const facts = JSON.parse(payload);
  delete facts.standards;
  delete facts.standard_keys;
  facts.technologies = { adopted: ["Rust", "内部队列"], planned: ["Tauri"], undecided: ["部署平台"] };
  facts.components = [
    {
      name: "导入命令", responsibility: "校验数据并将任务加入队列",
      evidence: "tools/importer/Cargo.toml 和实际命令入口",
      technologies: ["Rust", "内部队列"], topics: ["import-command"],
      source_paths: ["tools/importer/"], validation: "在 tools/importer/ 运行 cargo test，待实测。",
    },
    {
      name: "桌面应用", responsibility: "展示导入结果", evidence: "用户已确认桌面技术选型",
      technologies: ["Tauri"], topics: ["desktop-workflow"],
      source_paths: ["apps/viewer/"], validation: "启动命令与验收环境待定。",
    },
  ];
  facts.project_topics = [];
  const plan = input => spawnSync("python3", [generators.codex, "codex", dir, "--plan"], {
    input: JSON.stringify(input), encoding: "utf8",
  });
  const planned = plan(facts);
  assert.equal(planned.status, 0, planned.stderr);
  const parsed = JSON.parse(planned.stdout);
  assert.deepEqual(parsed.research_documents, ["desktop-workflow", "import-command", "tech-stack"]);
  assert.deepEqual(parsed.document_components["import-command"], [facts.components[0]]);
  assert.match(parsed.pending["tech-stack"].join("\n"), /部署平台/);
  assert.deepEqual(JSON.parse(plan({ technologies: { adopted: ["Kotlin", "Room"] } }).stdout).research_documents,
    ["kotlin", "room", "tech-stack"]);
  assert.deepEqual(JSON.parse(plan({ technologies: { adopted: ["Elixir", "Broadway", "RabbitMQ"] } }).stdout).research_documents,
    ["broadway", "elixir", "rabbitmq", "tech-stack"]);
  const unmatched = { ...facts, components: [] };
  assert.match(plan(unmatched).stderr, /内部队列.*components/);
  assert.deepEqual(fs.readdirSync(dir), []);

  const source = { title: "示例来源", url: "https://example.org/guide", consulted: "测试资料", section: "Usage" };
  facts.standard_layout = "scenario-based";
  facts.research = {};
  facts.project_documents = {};
  const scenario = "### 执行变更\n\n- 实施：在负责模块的入口接入已确认的检验步骤。\n"
    + "- 验收：传入非法输入，核对错误反馈和目标状态。\n";
  for (const topic of parsed.research_documents) {
    const text = topic === "tech-stack"
      ? "# 技术栈\n\n## 选型结论\n\n按组件选型。\n\n## 目录与编码约束\n\n"
        + scenario + "\n## 命令入口\n\n各组件使用其实际入口。\n"
      : "# " + topic + "\n\n适用范围为当前组件。\n\n## 编码约束\n\n" + scenario;
    const citation = topic === "import-command"
      ? { title: "内部队列契约", reference: "docs/protocol.md#delivery", section: "Delivery", consulted: "记录队列确认边界" }
      : source;
    facts.research[topic] = [citation];
    facts.project_documents[topic] = { kind: "authored", source: "测试资料", text,
      coverage: [{ heading: "执行变更", sources: [citation.reference || citation.url] }] };
  }
  const agreement = path.join(dir, "shared.json");
  fs.writeFileSync(agreement, JSON.stringify(facts));
  execFileSync(process.execPath, [cli, "install", "codex", dir, "--preset", "minimal"]);
  for (const [host, guide] of [["codex", "AGENTS.md"], ["claude", "CLAUDE.md"]]) {
    if (host === "codex") {
      execFileSync("python3", [generators.codex, host, dir, "--agreement", agreement]);
    } else {
      execFileSync(process.execPath, [cli, "init", dir, "--preset", "minimal", "--reuse"]);
    }
    const config = JSON.parse(fs.readFileSync(path.join(dir, "." + host, "phase-config.json"), "utf8"));
    assert.equal(config.detection.strategy, "state-file");
    assert.equal(config.detection.state_file.path, "." + host + "/phase-state.json");
    assert.deepEqual(config.source_patterns, ["tools/importer/", "apps/viewer/"]);
    const handout = fs.readFileSync(path.join(dir, guide), "utf8");
    assert.match(handout, /内部队列/);
    assert.match(handout, /tools\/importer\/ 运行 cargo test/);
    assert.match(handout, /desktop-workflow\.md/);
    const importGuide = fs.readFileSync(path.join(dir, "." + host, "standards", "import-command.md"), "utf8");
    assert.match(importGuide, /内部队列契约（docs\/protocol.md#delivery）/);
  }
  assert.equal(fs.existsSync(path.join(dir, "openspec")), false);
});

withProject("按技术职责直接交付 Markdown 并逐字保留团队原文", dir => {
  const draft = path.join(dir, "draft");
  fs.mkdirSync(draft);
  const docs = {
    "tech-stack": "# 技术选型\n\n## 服务职责\n\nGo 接入调用边界。\n",
    go: "# Go 开发规范\n\n## 包和依赖方向\n\n用例包只依赖领域类型和仓储接口。\n\n## 请求边界\n\n调用链传递 context。\n",
    "team-guide": "# 团队原文\r\n\r\n## 依据\r\n仍按已采用约定执行。",
  };
  for (const [key, text] of Object.entries(docs)) fs.writeFileSync(path.join(draft, key + ".md"), text);
  const source = { title: "测试来源", url: "https://example.org/", consulted: "验证来源保存在约定中" };
  const local = { title: "请求入口", reference: "cmd/server/main.go#run",
    consulted: "run 从调用方接收 context 并将取消传播给用例。" };
  const facts = {
    name: "直接编写规范样例", developer: "测试", overview: "Markdown 导入", stack: "Go",
    architecture: "命令调用应用用例", health: "go test ./...", basis: "用户确认",
    technologies: { adopted: ["go", "统一异常处理"] }, open_decisions: ["error-ranges"],
    project_documents: {
      "tech-stack": { kind: "authored", source: "项目选型" },
      go: { kind: "authored", source: "开发指南" },
      "team-guide": { kind: "provided", source: "团队原文" },
    },
    research: { "tech-stack": [source, local], go: [local] },
  };
  const agreement = path.join(dir, "facts.json");
  fs.writeFileSync(agreement, JSON.stringify(facts));
  for (const host of ["claude", "codex"]) {
    const dest = path.join(dir, host);
    fs.mkdirSync(dest);
    const command = [generators[host], host, dest];
    const args = ["--agreement", agreement, "--standards-dir", draft];
    const goDraft = path.join(draft, "go.md");
    fs.writeFileSync(goDraft, "# Go 开发规范\n\n## 验证方法\n\n### 发起请求\n\n运行 go test ./...。\n");
    const validationOnly = spawnSync("python3", [...command, ...args], { encoding: "utf8" });
    assert.notEqual(validationOnly.status, 0);
    assert.match(validationOnly.stderr, /go\.md 缺少开发规则正文/);
    fs.writeFileSync(goDraft, docs.go);
    const rendered = spawnSync("python3", [...command, ...args], { encoding: "utf8" });
    assert.equal(rendered.status, 0, rendered.stderr);
    const folder = path.join(dest, "." + host);
    for (const [key, text] of Object.entries(docs)) {
      if (key === "tech-stack") continue;
      assert.equal(fs.readFileSync(path.join(folder, "standards", key + ".md"), "utf8"), text);
    }
    const stack = fs.readFileSync(path.join(folder, "standards/tech-stack.md"), "utf8");
    assert.ok(stack.startsWith(docs["tech-stack"]));
    assert.match(stack, /号段待确认/);
    const errors = fs.readFileSync(path.join(folder, "standards/errors.md"), "utf8");
    assert.match(errors, /号段待确认/);
    assert.match(errors, /Router 禁止手写异常转换/);
    assert.doesNotMatch(errors, /\n## 依据/);
    const saved = JSON.parse(fs.readFileSync(path.join(folder, "project-agreement.json"), "utf8"));
    assert.equal(saved.standard_layout, "markdown");
    assert.deepEqual(saved.research.go, [local]);
    execFileSync("python3", [...command, ...args]);
    execFileSync("python3", [...command, "--reuse"]);
    assert.equal(fs.readFileSync(path.join(folder, "standards/go.md"), "utf8"), docs.go);
  }
});
