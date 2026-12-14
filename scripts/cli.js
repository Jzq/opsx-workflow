const path = require("node:path");
const fs = require("node:fs");
const runtime = require("./runtime");
const { doctor, upgrade } = require("./project");
const { ensure } = runtime;
const commands = ["start", "status", "select", "advance", "verify", "reopen", "doctor", "upgrade"];
function dispatch(cmd, args) {
  const options = {};
  const sep = args.indexOf("--");
  const argv = sep === -1 ? [] : args.splice(sep).slice(1);
  if (["start", "select"].includes(cmd)) options.name = args.shift();
  while (args.length) {
    const arg = args.shift();
    if (["--dry-run", "--rollback", "--all"].includes(arg)) options[arg.slice(2)] = true;
    else {
      ensure(
        [
          "--risk",
          "--baseline",
          "--project",
          "--session",
          "--level",
          "--require",
          "--scope",
          "--note",
          "--result",
          "--check",
        ].includes(arg) && args.length,
        "未知选项或缺少参数 " + arg,
      );
      options[arg.slice(2)] = args.shift();
    }
  }
  ensure(commands.includes(cmd), "未知命令 " + cmd);
  ensure(!argv.length || cmd === "verify", "仅 verify 接受验证命令");
  ensure(!options.baseline || argv.length, "基线比较需要验证命令");
  if (options.risk) {
    ensure(
      ["start", "advance"].includes(cmd) &&
        [
          "migration",
          "protocol",
          "architecture",
          "permission",
          "release",
          "production",
          "unclear",
        ].includes(options.risk),
      "风险类型或命令无效",
    );
    options.level = "L3";
  }
  const root = fs.realpathSync(options.project || ".");
  if (cmd === "doctor") {
    const report = doctor(root);
    if (!report.valid) process.exitCode = 1;
    return report;
  }
  if (cmd === "upgrade") return upgrade(root, options);
  if (cmd === "status" && options.all) {
    const projects = require("./phase-detector").loadConfig(root)?.workspace_projects || [];
    const list = projects.length ? projects : ["."];
    const entries = list.map((name) => {
      const sub = path.resolve(root, name);
      ensure(sub === root || sub.startsWith(root + path.sep), "子仓库路径无效");
      if (!fs.existsSync(sub)) return { project: name, status: "BLOCKED", reason: "缺少子仓库" };
      ensure(
        fs.realpathSync(sub) === root || fs.realpathSync(sub).startsWith(root + path.sep),
        "子仓库指向工作区外",
      );
      return { project: name, ...runtime.perform(sub, "status", options, []) };
    });
    return {
      status: entries.every((e) => e.phase === 5 && !e.qaFailed && (!e.level || e.status === "PASS"))
        ? "PASS"
        : "PARTIAL",
      entries,
    };
  }
  if (cmd === "start" && !options.level) options.level = "L2";
  return runtime.perform(root, cmd, options, argv);
}
function main(cmd, args) {
  try {
    console.log(JSON.stringify(dispatch(cmd, args), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
if (require.main === module) main(process.argv[2], process.argv.slice(3));
module.exports = { commands, main };
