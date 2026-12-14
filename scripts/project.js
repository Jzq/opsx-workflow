// 新安装共用配置。升级只增加托管文件，保留原宿主目录，冲突时提供人工合并位置。
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { ensure, read, atomic, settings, changes, inspect } = require("./runtime");
const exists = fs.existsSync;
const digest = (value) => createHash("sha256").update(value).digest("hex");
function plan(root) {
  const writes = new Map();
  function add(file, body) {
    const dest = path.join(root, file);
    if (exists(dest)) ensure(fs.readFileSync(dest, "utf8") === body, "保留已有文件，请先合并 " + file);
    else if (writes.has(file)) ensure(writes.get(file) === body, "两端资料有差异，请先合并 " + file);
    else writes.set(file, body);
  }
  const config = path.join(root, ".opsx/config.json");
  if (exists(config)) settings(root);
  else
    add(
      ".opsx/config.json",
      JSON.stringify({ schemaVersion: 3, reminder_mode: "on-change", workspace_projects: [] }, null, 2) +
        "\n",
    );
  if (!exists(path.join(root, ".opsx/.gitignore"))) add(".opsx/.gitignore", "/local/\n");
  for (const host of [".codex", ".claude"]) {
    const file = path.join(root, host, "project-agreement.json");
    if (exists(file)) {
      read(file);
      add(".opsx/project-agreement.json", fs.readFileSync(file, "utf8"));
    }
    const dir = path.join(root, host, "standards");
    if (exists(dir))
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith(".md"))
          add(".opsx/standards/" + entry.name, fs.readFileSync(path.join(dir, entry.name), "utf8"));
      }
  }
  return writes;
}
function upgrade(root, opt) {
  // 不跟随迁移目标目录的符号链接，避免写入或回退其他项目。
  for (const dir of [".opsx", ".opsx/local", ".opsx/standards"]) {
    ensure(
      !fs.lstatSync(path.join(root, dir), { throwIfNoEntry: false })?.isSymbolicLink(),
      "迁移目录是符号链接 " + dir,
    );
  }
  const file = path.join(root, ".opsx/local/migration.json");
  const preview = Boolean(opt["dry-run"]);
  if (opt.rollback) {
    ensure(exists(file), "没有可回退的迁移");
    const records = read(file);
    for (const [key, h] of Object.entries(records)) {
      ensure(
        /^\.opsx\/(config\.json|project-agreement\.json|\.gitignore|standards\/[^/\\]+\.md)$/.test(key),
        "迁移路径无效",
      );
      ensure(digest(fs.readFileSync(path.join(root, key))) === h, "迁移后有编辑，停止回退 " + key);
    }
    if (!preview) {
      for (const key of Object.keys(records)) fs.unlinkSync(path.join(root, key));
      fs.unlinkSync(file);
    }
    return { changed: !preview, rollback: true, files: Object.keys(records) };
  }
  const writes = plan(root);
  if (!preview && writes.size) {
    ensure(!exists(file), "已存在迁移记录，请先检查");
    const created = [];
    try {
      for (const [key, body] of writes) {
        const target = path.join(root, key);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, body, { flag: "wx" });
        created.push(target);
      }
      atomic(file, Object.fromEntries([...writes].map(([k, v]) => [k, digest(v)])));
    } catch (error) {
      for (const item of created.reverse()) fs.unlinkSync(item);
      throw error;
    }
  }
  return { changed: !preview && writes.size > 0, files: [...writes.keys()] };
}
function doctor(root) {
  const issues = [],
    warnings = [];
  const cfg = settings(root);
  if (!cfg.schemaVersion) warnings.push("未升级共享配置，使用 2.x 检测");
  const commands = new Set();
  for (const host of [".codex", ".claude"]) {
    const folder = path.join(root, host);
    for (const key of ["hooks.json", "settings.json", "settings.local.json"]) {
      const file = path.join(folder, key);
      if (!exists(file)) continue;
      for (const [event, entries] of Object.entries(read(file).hooks || {})) {
        for (const entry of entries)
          for (const hook of entry.hooks || []) {
            const command = hook.command || "";
            if (!/phase[_-](guard|reminder)|opsx-workflow/.test(command)) continue;
            const ident = host + event + entry.matcher;
            if (commands.has(ident)) issues.push("重复 Hook " + ident);
            commands.add(ident);
            if (command.includes("phase_guard.py")) warnings.push("检查旧 Python 守卫 " + host);
          }
      }
    }
    const file = path.join(folder, "phase-config.json");
    if (exists(file)) {
      const state = read(file);
      if (!state.pipeline?.phases || !state.detection?.strategy) issues.push("阶段配置不完整 " + host);
      for (const check of state.environment?.checks || []) {
        if (check.required && check.type === "file_exists" && !exists(path.resolve(root, check.path)))
          issues.push("缺少 " + check.name);
      }
      if (state.skill_routing?.enabled) warnings.push("核对外部技能是否可用 " + host);
    }
  }
  const skills = new Set();
  for (const host of [".agents", ".claude"]) {
    const dir = path.join(root, host, "skills");
    if (!exists(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name, "SKILL.md");
      if (!exists(file)) continue;
      const key = host + ":" + (fs.readFileSync(file, "utf8").match(/^name:\s*(.+)$/m)?.[1] || name);
      if (skills.has(key)) issues.push("重复技能 " + key);
      skills.add(key);
    }
  }
  const tasks = path.join(root, ".opsx/local/tasks");
  const files = changes(root).map((name) => path.join(root, "openspec/changes", name, "workflow.json"));
  if (exists(tasks))
    for (const entry of fs.readdirSync(tasks, { withFileTypes: true })) {
      if (entry.isDirectory()) files.push(path.join(tasks, entry.name, "workflow.json"));
    }
  // 同一轮诊断只扫描工作目录一次。
  let current;
  const getSnapshot = () => (current ||= require("./runtime").snapshot(root));
  for (const file of files) {
    const name = path.basename(path.dirname(file));
    if (!exists(file)) continue;
    try {
      const state = read(file);
      if (state.schemaVersion === 3 && inspect(root, file, state, getSnapshot).status === "STALE")
        issues.push("验收已失效 " + name);
    } catch (e) {
      issues.push(e.message);
    }
  }
  const compose = path.join(root, "docker-compose.yml");
  const rules = path.join(root, ".codex/standards/fastapi.md");
  if (
    exists(compose) &&
    exists(rules) &&
    /image:.*postgres/.test(fs.readFileSync(compose, "utf8")) &&
    /^# .*SQLite/m.test(fs.readFileSync(rules, "utf8"))
  )
    warnings.push("数据库规范与 Compose 可能不一致");
  const pkg = path.join(root, "package.json");
  if (exists(pkg) && !read(pkg).scripts?.test) warnings.push("未声明 npm test");
  return {
    valid: !issues.length,
    issues,
    warnings,
    projectHooks: commands.size,
    hostTrust: "UNKNOWN",
    schemaVersion: cfg.schemaVersion || 2,
  };
}
function bootstrap(root) {
  const dir = path.join(root, ".opsx");
  fs.mkdirSync(dir, { recursive: true });
  if (!exists(path.join(dir, "config.json")))
    atomic(path.join(dir, "config.json"), {
      schemaVersion: 3,
      reminder_mode: "on-change",
      workspace_projects: [],
    });
  if (!exists(path.join(dir, ".gitignore")))
    fs.writeFileSync(path.join(dir, ".gitignore"), "/local/\n", { flag: "wx" });
}
module.exports = { upgrade, doctor, bootstrap };
