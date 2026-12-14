const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync, execFileSync } = require("node:child_process");
const cli = path.resolve(__dirname, "../bin/opsx-workflow");
function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opsx3-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function run(dir, args, expected = 0, session = "one") {
  const r = spawnSync(process.execPath, [cli, ...args], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, OPSX_SESSION: session, OPSX_CHANGE: "" },
  });
  assert.equal(r.status, expected, r.stderr + r.stdout);
  if (expected) return r;
  return JSON.parse(r.stdout);
}
function write(dir, file, body) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), body);
}
const ok = ["verify", "--check", "unit", "--", process.execPath, "-e", "process.exit(0)"];
function build(dir, name = "a") {
  run(dir, ["start", name, "--level", "L3", "--require", "unit,device"]);
  run(dir, ["advance"], 1);
  const target = "openspec/changes/" + name + "/";
  write(dir, target + "proposal.md", "验收目标");
  assert.equal(run(dir, ["advance"]).phase, 2);
  write(dir, target + "design.md", "设计");
  write(dir, target + "tasks.md", "- [x] 编码完成");
  assert.equal(run(dir, ["advance"]).phase, 3);
  assert.equal(run(dir, ["advance"]).phase, 4);
  return target;
}
test("会话独立选择，常规任务不占用其他 change，可升级但不能降级", (t) => {
  const d = project(t);
  run(d, ["start", "long", "--level", "L3"]);
  run(d, ["start", "quick", "--level", "L1"], 0, "two");
  assert.equal(run(d, ["status"]).change, "long");
  assert.equal(run(d, ["status"], 0, "two").level, "L1");
  assert(!fs.existsSync(path.join(d, "openspec/changes/quick")));
  run(d, ["advance", "--level", "L3"], 0, "two");
  assert.equal(run(d, ["status"], 0, "two").phase, 1);
  run(d, ["advance", "--level", "L2"], 1, "two");
  run(d, ["select", "quick"]);
  assert.equal(run(d, ["status"]).change, "quick");
  run(d, ["select", "../outside"], 1);
});
test("多项验收、真实退出码、人工待验、代码变化及复测", (t) => {
  const d = project(t);
  execFileSync("git", ["init", "-q"], { cwd: d });
  write(d, "src/a.js", "a");
  const target = build(d);
  run(d, ["verify", "--check", "unit", "--", process.execPath, "-e", "process.exit(7)"], 7);
  assert.equal(run(d, ["status"]).status, "FAIL");
  assert.equal(run(d, ok).status, "PARTIAL");
  run(d, ["verify", "--check", "device", "--result", "NEEDS_USER_TEST", "--note", "缺真机"]);
  run(d, ["advance"], 1);
  run(d, ["verify", "--check", "device", "--result", "PASS"], 1);
  run(d, ["verify", "--check", "device", "--result", "PASS", "--note", "现场记录 21"]);
  write(d, target + "qa_report.md", "环境与实测证据");
  assert.equal(run(d, ["advance"]).phase, 5);
  write(d, "src/a.js", "b");
  assert.equal(run(d, ["status"]).status, "STALE");
  assert.equal(run(d, ["reopen"]).phase, 3);
  run(d, ["advance"]);
  run(d, ["advance"], 1);
});
test("2.x 可预览、迁移、幂等和回退，保留团队原件", (t) => {
  const d = project(t);
  const file = ".codex/standards/custom.md";
  write(d, file, "团队规范");
  write(d, ".codex/project-agreement.json", '{"name":"test"}');
  run(d, ["upgrade", "--dry-run"]);
  assert(!fs.existsSync(path.join(d, ".opsx")));
  run(d, ["upgrade"]);
  assert.equal(fs.readFileSync(path.join(d, ".opsx/standards/custom.md"), "utf8"), "团队规范");
  assert.equal(run(d, ["upgrade"]).changed, false);
  run(d, ["upgrade", "--rollback"]);
  assert(!fs.existsSync(path.join(d, ".opsx/config.json")));
  assert.equal(fs.readFileSync(path.join(d, file), "utf8"), "团队规范");
});
test("独立目录共用会话，工作区按仓汇总并识别缺失仓库", (t) => {
  const d = project(t);
  write(d, ".opsx/config.json", JSON.stringify({ schemaVersion: 3, workspace_projects: [] }));
  write(d, ".codex/phase-config.json", JSON.stringify({ workspace_projects: ["app", "api"] }));
  for (const child of ["app", "api"]) {
    const root = path.join(d, child);
    fs.mkdirSync(root);
    run(root, ["start", child, "--require", "unit"]);
    run(root, ok);
    run(root, ["advance"]);
  }
  const status = () => run(d, ["status", "--all"]);
  assert.deepEqual(
    status().entries.map((e) => e.change),
    ["app", "api"],
  );
  assert.equal(status().status, "PASS");
  write(d, "api/src/x.py", "changed");
  assert.equal(status().status, "PARTIAL");
  assert.equal(status().entries[1].status, "STALE");
  fs.renameSync(path.join(d, "api"), path.join(d, "old-api"));
  assert.equal(status().entries[1].status, "BLOCKED");
});
function event(dir, script, body) {
  const result = spawnSync(process.execPath, [path.resolve(__dirname, "../scripts", script + ".js")], {
    cwd: dir,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: "",
      OPSX_HOST: "codex",
      OPSX_SESSION: "",
      OPSX_CHANGE: "",
    },
    encoding: "utf8",
    input: JSON.stringify({ cwd: dir, session_id: "one", ...body }),
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout || "{}").hookSpecificOutput || {};
}
test("风险升级、前置源码限制和结束提醒不记录工具输入", (t) => {
  const d = project(t);
  assert.equal(run(d, ["start", "schema", "--level", "L1", "--risk", "migration"]).level, "L3");
  const edit = {
    tool_name: "apply_patch",
    tool_input: { command: "*** Update File: src/a.js\n+private-content" },
  };
  assert.equal(
    event(d, "phase-guard", { hook_event_name: "PreToolUse", ...edit }).permissionDecision,
    "deny",
  );
  event(d, "observe", { hook_event_name: "PostToolUse", ...edit });
  event(d, "observe", { hook_event_name: "Stop" });
  const log = fs.readFileSync(path.join(d, ".opsx/local/events.jsonl"), "utf8");
  assert(!log.includes("private-content"));
  assert.deepEqual(
    log
      .trim()
      .split("\n")
      .map((v) => JSON.parse(v).event),
    ["PostToolUse", "Stop"],
  );
});
test("既有失败和新增失败分别记录，基线不能替代本轮验收", (t) => {
  const d = project(t),
    base = project(t);
  run(d, ["start", "qa"]);
  const cmd = [
    "verify",
    "--baseline",
    base,
    "--",
    process.execPath,
    "-e",
    "process.exit(require('fs').existsSync('ok')?0:8)",
  ];
  run(d, cmd, 8);
  const status = () => run(d, ["status"]);
  assert.equal(status().evidence.test.baseline.exitCode, 8);
  assert.equal(status().status, "FAIL");
  write(base, "ok", "yes");
  run(d, cmd, 8);
  assert.equal(status().evidence.test.baseline.exitCode, 0);
  run(d, ["advance"], 1);
});
test("已有共享配置仍能迁移，拒绝覆盖和回退人工编辑", (t) => {
  const d = project(t);
  run(d, ["start", "existing"]);
  write(d, ".codex/standards/接口 规范.md", "original");
  run(d, ["upgrade"]);
  const file = ".opsx/standards/接口 规范.md";
  write(d, file, "edited");
  run(d, ["upgrade", "--rollback"], 1);
  assert.equal(fs.readFileSync(path.join(d, file), "utf8"), "edited");
  write(d, file, "original");
  run(d, ["upgrade", "--rollback"]);
  assert(fs.existsSync(path.join(d, ".opsx/config.json")));
  write(d, ".claude/standards/接口 规范.md", "other");
  run(d, ["upgrade", "--dry-run"], 1);
});
test("验证过程不持有全仓锁，不能覆盖并发撤回的结论", (t) => {
  const d = project(t);
  run(d, ["start", "main"]);
  const invoke = (...args) => ["verify", "--", process.execPath, cli, ...args];
  assert.equal(run(d, invoke("start", "parallel", "--session", "other")).status, "PASS");
  assert.equal(run(d, ["status"], 0, "other").change, "parallel");
  const failed = run(d, invoke("reopen"), 1);
  assert.match(failed.stderr, /状态已变化/);
  assert.equal(run(d, ["status"]).phase, 3);
});
test("工作区 git -C 按子仓核对，未满足的必验项不能放行", (t) => {
  const d = project(t);
  write(
    d,
    ".opsx/config.json",
    JSON.stringify({ schemaVersion: 3, workspace_projects: ["client app"] }),
  );
  const child = path.join(d, "client app");
  fs.mkdirSync(child);
  run(child, ["start", "feature"]);
  const check = () =>
    event(d, "phase-guard", {
      hook_event_name: "PreToolUse",
      tool_name: "Bash",
      tool_input: { command: 'git -C "client app" commit -m update' },
    });
  assert.equal(check().permissionDecision, "deny");
  run(child, ["verify", "--", process.execPath, "-e", "process.exit(0)"]);
  run(child, ["advance"]);
  assert.equal(check().permissionDecision, undefined);
});
test("验收清单改动使旧结论失效，doctor 也检查轻量任务", (t) => {
  const d = project(t);
  run(d, ["start", "fix", "--require", "unit,ui"]);
  run(d, ok);
  const file = ".opsx/local/tasks/fix/workflow.json";
  const state = JSON.parse(fs.readFileSync(path.join(d, file)));
  state.required = ["unit"];
  write(d, file, JSON.stringify(state));
  assert.equal(run(d, ["status"]).status, "STALE");
  assert.match(run(d, ["doctor"], 1).stdout, /验收已失效/);
});
test("插件和独立技能分发相同的状态机及五类 Hook", () => {
  const root = path.dirname(path.dirname(cli));
  const skill = path.join(root, ".agents/skills/opsx-workflow");
  for (const file of [
    "hook-event",
    "phase-detector",
    "phase-guard",
    "phase-reminder",
    "startup-check",
    "runtime",
    "cli",
    "project",
    "observe",
  ]) {
    const script = path.join("scripts", file + ".js");
    assert.deepEqual(
      fs.readFileSync(path.join(root, script)),
      fs.readFileSync(path.join(skill, script)),
      script,
    );
  }
  for (const file of [
    "hooks/hooks.json",
    "hooks/codex.json",
    ".agents/skills/opsx-workflow/codex-hooks.json",
  ]) {
    const { hooks } = JSON.parse(fs.readFileSync(path.join(root, file)));
    for (const name of ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop"]) {
      assert.equal(hooks[name].length, 1, file + " " + name);
      assert.ok(hooks[name][0].hooks[0].command);
    }
  }
});
test("验证命令自身改变源码时禁止误报通过", (t) => {
  const d = project(t);
  run(d, ["start", "changed"]);
  run(d, ["verify", "--", process.execPath, "-e", "require('fs').writeFileSync('app.js','new')"], 1);
  assert.equal(run(d, ["status"]).status, "STALE");
  run(d, ["advance"], 1);
});
