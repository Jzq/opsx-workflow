// CLI、独立技能和两种宿主的 Hook 共用。业务状态跟随仓库，会话选择只在本工作副本生效。
const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { execFileSync, spawnSync } = require("node:child_process");
const hash = (data) => createHash("sha256").update(data).digest("hex");
const exists = fs.existsSync;
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
function ensure(condition, message) {
  if (!condition) throw new Error(message);
}
function id(name) {
  ensure(
    typeof name === "string" && /^[a-zA-Z0-9][\w.-]{0,119}$/.test(name) && name !== "archive",
    "无效的任务名或检查名",
  );
  return name;
}
function atomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + "." + randomUUID();
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    fs.renameSync(tmp, file);
  } finally {
    if (exists(tmp)) fs.unlinkSync(tmp);
  }
}
function local(root) {
  return path.join(root, ".opsx/local");
}
function lock(root, fn) {
  const dir = local(root);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "update.lock");
  try {
    fs.writeFileSync(file, String(process.pid), { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    throw new Error("已有写入操作，请稍后重试。异常中断时先核对锁中的进程 " + file);
  }
  try {
    return fn();
  } finally {
    fs.unlinkSync(file);
  }
}
function binding(root, session) {
  return path.join(local(root), "sessions", hash(session || "terminal") + ".json");
}
function sessionId(event = {}) {
  return (
    process.env.OPSX_SESSION ||
    event.session_id ||
    process.env.CODEX_THREAD_ID ||
    process.env.CLAUDE_CODE_SESSION_ID ||
    "terminal"
  );
}
function settings(root) {
  const file = path.join(root, ".opsx/config.json");
  if (!exists(file)) return {};
  const cfg = read(file);
  ensure(cfg.schemaVersion === 3, "不支持的 .opsx/config.json 版本");
  return cfg;
}
function changes(root) {
  const base = path.join(root, "openspec/changes");
  return exists(base)
    ? fs
        .readdirSync(base, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name !== "archive" && !e.name.startsWith("."))
        .map((e) => e.name)
    : [];
}
function fileOf(root, name, light = false) {
  return path.join(
    light ? path.join(local(root), "tasks") : path.join(root, "openspec/changes"),
    id(name),
    "workflow.json",
  );
}
function choose(root, session) {
  const key = binding(root, session);
  if (process.env.OPSX_CHANGE) {
    const name = id(process.env.OPSX_CHANGE);
    return { name, light: exists(fileOf(root, name, true)) };
  }
  if (exists(key)) {
    const selected = read(key);
    // 升级任务后其他会话的旧绑定也必须指向同一份状态。
    if (
      selected.light &&
      !exists(fileOf(root, selected.name, true)) &&
      exists(fileOf(root, selected.name))
    )
      selected.light = false;
    return selected;
  }
  const names = changes(root);
  return names.length === 1 ? { name: names[0] } : null;
}
// 忽略运行时账本和验收输出，保留源码、未跟踪文件、依赖、配置与验收范围的内容摘要。
function snapshot(root) {
  let revision = null,
    files = [];
  const git = (args) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024,
    });
  let repo = false;
  try {
    repo = git(["rev-parse", "--is-inside-work-tree"]).trim() === "true";
  } catch {}
  if (repo) {
    try {
      revision = git(["rev-parse", "--verify", "HEAD"]).trim();
    } catch {}
    files = git(["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "."])
      .split("\0")
      .filter(Boolean);
  } else {
    function walk(dir) {
      for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = path.join(dir, entry.name);
        if (
          ["node_modules", ".venv", ".git", "__pycache__", ".pytest_cache"].includes(entry.name) ||
          rel === ".opsx/local"
        )
          continue;
        if (entry.isDirectory()) walk(rel);
        else if (entry.isFile() || entry.isSymbolicLink()) files.push(rel);
      }
    }
    walk("");
  }
  const digest = createHash("sha256");
  for (const file of [...new Set(files)].sort()) {
    const normalized = file.split(path.sep).join("/");
    if (
      normalized.startsWith(".opsx/local/") ||
      /^openspec\/changes\/[^/]+\/(workflow\.json|qa_report\.md|walkthrough\.md)$/.test(normalized)
    )
      continue;
    const full = path.join(root, file);
    const stat = fs.lstatSync(full, { throwIfNoEntry: false });
    if (!stat) continue;
    digest.update(JSON.stringify([normalized, stat.mode]));
    if (stat.isSymbolicLink()) digest.update(hash(fs.readlinkSync(full)));
    else if (stat.isFile()) {
      const h = createHash("sha256");
      const fd = fs.openSync(full, "r");
      try {
        const block = Buffer.allocUnsafe(65536);
        let n;
        while ((n = fs.readSync(fd, block, 0, block.length, null))) h.update(block.subarray(0, n));
      } finally {
        fs.closeSync(fd);
      }
      digest.update(h.digest());
    } else if (repo && stat.isDirectory()) digest.update(git(["ls-files", "-s", "--", file]));
  }
  return { revision, digest: digest.digest("hex") };
}
const outcomes = ["PASS", "FAIL", "BLOCKED", "NEEDS_USER_TEST", "NOT_APPLICABLE"];
// 必验清单也属于验收范围。工作流账本本身不计入源码摘要，单独绑定清单避免改项后复用旧结论。
function criteria(state) {
  return hash(JSON.stringify([state.change, state.level, state.risk, [...state.required].sort()]));
}
function inspect(root, file, state = read(file), getSnapshot = () => snapshot(root)) {
  const { level, phase, change, required, evidence } = state;
  ensure(
    state.schemaVersion === 3 &&
      ["L1", "L2", "L3"].includes(level) &&
      [1, 2, 3, 4, 5].includes(phase) &&
      change === path.basename(path.dirname(file)) &&
      Array.isArray(required) &&
      required.length &&
      required.every(id) &&
      evidence &&
      typeof evidence === "object",
    "任务状态无效 " + file,
  );
  const dir = path.dirname(file);
  const has = (name) =>
    exists(path.join(dir, name + ".md")) && fs.readFileSync(path.join(dir, name + ".md"), "utf8").trim();
  const result = (step, status, reason) => ({
    level,
    risk: state.risk,
    phase: step,
    change,
    changeDir: dir,
    status,
    reason,
    qaFailed: status === "FAIL",
    required,
    evidence,
  });
  if (level === "L3") {
    if (phase === 1 || !has("proposal")) return result(1, "DRAFT", "等待需求证据");
    if (phase === 2 || !has("design") || !has("tasks"))
      return result(2, "PENDING_REVIEW", "等待方案和任务");
  }
  if (phase < 4) return result(phase, "IN_PROGRESS", "执行中");
  const checks = required.map((k) => (Object.hasOwn(evidence, k) ? evidence[k] : null));
  if (checks.some(Boolean)) {
    const now = getSnapshot();
    const expected = criteria(state);
    if (checks.some((c) => c && (c.digest !== now.digest || c.criteria !== expected)))
      return result(4, "STALE", "验收后工作区或必验清单已变化，需重新验证");
  }
  for (const kind of ["FAIL", "BLOCKED", "NEEDS_USER_TEST"]) {
    if (checks.some((c) => c?.result === kind)) return result(4, kind, "存在失败或待验收项");
  }
  if (
    checks.some(
      (c) => !c || !["PASS", "NOT_APPLICABLE"].includes(c.result) || (!c.note && c.exitCode !== 0),
    )
  )
    return result(4, "PARTIAL", "必需检查未完成");
  if (!checks.some((c) => c.result === "PASS"))
    return result(4, "NOT_APPLICABLE", "至少需要一项实际通过的检查");
  if (level === "L3" && (/^\s*[-*+]\s+\[ \]/m.test(has("tasks")) || !has("qa_report")))
    return result(4, "PARTIAL", "仍有待办或缺少 qa_report.md");
  return result(phase, "PASS", phase === 5 ? "已通过，按授权交付" : "检查通过，可进入复盘");
}
function active(root, session = sessionId()) {
  const selected = choose(root, session);
  if (!selected) return null;
  const file = fileOf(root, selected.name, selected.light);
  if (exists(file) && read(file).schemaVersion === 3) return inspect(root, file);
  if (selected.light || !changes(root).includes(selected.name))
    return { phase: 1, status: "BLOCKED", reason: "选择已失效，请重新 select", change: selected.name };
  return null;
}
function perform(root, cmd, opt, argv) {
  const session = opt.session || sessionId();
  if (cmd !== "status" && process.env.OPSX_CHANGE) {
    ensure(
      !["start", "select"].includes(cmd) || process.env.OPSX_CHANGE === opt.name,
      "先解除冲突的 OPSX_CHANGE",
    );
  }
  const key = binding(root, session);
  if (cmd === "status") return require("./phase-detector").detectPhase(root, session);
  const update = () => {
    if (cmd === "start" || cmd === "select") {
      if (cmd === "start") require("./project").bootstrap(root);
      const name = id(opt.name);
      const light = cmd === "start" ? opt.level !== "L3" : exists(fileOf(root, name, true));
      const file = fileOf(root, name, light);
      if (cmd === "start") {
        ensure(["L1", "L2", "L3"].includes(opt.level), "指定 --level L1、L2 或 L3");
        ensure(
          !exists(fileOf(root, name, true)) && !exists(path.dirname(fileOf(root, name))),
          "已有同名任务，请 select",
        );
        const required = [...new Set((opt.require || "test").split(",").map(id))];
        atomic(file, {
          schemaVersion: 3,
          level: opt.level,
          risk: opt.risk,
          phase: light ? 3 : 1,
          change: name,
          required,
          evidence: {},
        });
      } else ensure(exists(file) || changes(root).includes(name), "未找到任务");
      atomic(key, { name, light });
      return require("./phase-detector").detectPhase(root, session);
    }
    const sel = choose(root, session);
    ensure(sel, "请先 select 指定任务");
    const file = fileOf(root, sel.name, sel.light);
    ensure(exists(file), "旧任务保留原有状态规则，不能直接改写");
    const initial = fs.readFileSync(file, "utf8");
    const state = JSON.parse(initial);
    const current = inspect(root, file, state);
    if (cmd === "reopen") {
      ensure(state.phase >= 3, "尚未进入编码");
      state.phase = 3;
      state.evidence = {};
    } else if (cmd === "advance" && opt.level) {
      ensure(["L2", "L3"].includes(opt.level) && opt.level > state.level, "只能提高风险等级");
      state.level = opt.level;
      state.risk = opt.risk;
      state.phase = opt.level === "L3" ? 1 : 3;
      state.evidence = {};
      if (opt.require)
        state.required = [...new Set([...state.required, ...opt.require.split(",").map(id)])];
      if (state.level === "L3") {
        const next = fileOf(root, sel.name);
        ensure(!exists(path.dirname(next)), "目标 change 已存在");
        atomic(next, state);
        atomic(key, { name: sel.name, light: false });
        fs.unlinkSync(file);
        return inspect(root, next);
      }
    } else if (cmd === "advance") {
      ensure(current.phase === state.phase && state.phase < 5, "材料缺失、验证失效或已完成");
      if (state.phase === 4) ensure(current.status === "PASS", "验收未通过");
      state.phase++;
      ensure(inspect(root, file, state).phase === state.phase, "下一阶段所需材料不完整");
    } else if (cmd === "verify") {
      ensure(
        state.phase === 4 || (state.phase === 3 && state.level !== "L3"),
        "完整任务先进入质量阶段，复测先 reopen",
      );
      const check = id(opt.check || "test");
      ensure(state.required.includes(check), "检查不在必验清单");
      const before = snapshot(root);
      const item = {
        ...before,
        criteria: criteria(state),
        at: new Date().toISOString(),
        scope: opt.scope || "local",
      };
      if (argv.length) {
        ensure(!opt.result, "执行命令时不能预设验收结果");
        // 不经过 shell。仅记录程序名和参数摘要，避免保存凭据或测试输出。
        const execute = (cwd) =>
          spawnSync(argv[0], argv.slice(1), { cwd, stdio: ["ignore", 2, 2], timeout: 1800000 });
        // 同一命令在用户指定的隔离目录中运行，只比较退出码，不把同码失败认定为同一缺陷。
        if (opt.baseline) {
          const base = fs.realpathSync(opt.baseline);
          ensure(
            fs.statSync(base).isDirectory() &&
              base !== root &&
              !base.startsWith(root + path.sep) &&
              !root.startsWith(base + path.sep),
            "基线目录须与项目隔离",
          );
          const initial = snapshot(base);
          const previous = execute(base);
          item.baseline = {
            ...initial,
            exitCode: previous.status,
            error: previous.error?.code,
            changed: initial.digest !== snapshot(base).digest,
          };
        }
        const run = execute(root);
        if (opt.note) item.note = opt.note;
        if (run.error) item.error = run.error.code;
        if (run.signal) item.signal = run.signal;
        item.command = path.basename(argv[0]);
        item.argvHash = hash(JSON.stringify(argv));
        item.exitCode = run.status;
        item.result = run.error
          ? "BLOCKED"
          : run.status !== 0
            ? "FAIL"
            : item.baseline && (item.baseline.exitCode === null || item.baseline.changed)
              ? "BLOCKED"
              : "PASS";
        if (item.result !== "PASS") process.exitCode = run.status || 1;
      } else {
        ensure(outcomes.includes(opt.result) && opt.note?.trim(), "人工记录需 --result 和 --note 证据");
        Object.assign(item, { result: opt.result, note: opt.note, manual: true });
      }
      state.evidence[check] = item;
      state.phase = 4;
    } else throw new Error("未知状态命令");
    if (cmd === "verify") {
      // 外部命令可能需要数分钟。只在保存证据时加锁并复核起始状态，防止覆盖其他会话的操作。
      lock(root, () => {
        ensure(
          exists(file) && fs.readFileSync(file, "utf8") === initial,
          "验证期间任务状态已变化，未写入本轮结果",
        );
        atomic(file, state);
      });
    } else atomic(file, state);
    const result = inspect(root, file, state);
    if (cmd === "verify" && result.status === "STALE") process.exitCode ||= 1;
    return result;
  };
  return cmd === "verify" ? update() : lock(root, update);
}
module.exports = {
  ensure,
  id,
  atomic,
  read,
  settings,
  sessionId,
  choose,
  changes,
  snapshot,
  perform,
  inspect,
  active,
  lock,
};
