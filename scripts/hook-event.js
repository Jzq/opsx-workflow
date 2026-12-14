// Claude Code 用标准输入传递事件；无事件的本地诊断沿用环境变量入口。
const fs = require("fs");
const path = require("path");
const { CONFIG_PATHS } = require("./phase-detector");

function readHookEvent() {
  const input = process.stdin.isTTY ? "" : fs.readFileSync(0, "utf8").trim();
  return input ? JSON.parse(input) : {};
}

function projectRoot(event) {
  if (process.env.CLAUDE_PROJECT_DIR) return process.env.CLAUDE_PROJECT_DIR;
  const fallback = path.resolve(event.cwd || process.cwd());
  // Codex 只给事件目录，可能是命令的工作目录或子目录：向上找到带阶段配置的项目根。
  for (const start of new Set([fallback, process.cwd()])) {
    for (let dir = path.resolve(start); ; dir = path.dirname(dir)) {
      if (fs.existsSync(path.join(dir, ".opsx/config.json")) || CONFIG_PATHS.some((file) => fs.existsSync(path.join(dir, file)))) return dir;
      if (path.dirname(dir) === dir) break;
    }
  }
  return fallback;
}

function writeHookOutput(hookEventName, fields) {
  const hookSpecificOutput = { hookEventName, ...fields };
  process.stdout.write(JSON.stringify({ hookSpecificOutput }) + "\n");
}

module.exports = { readHookEvent, projectRoot, writeHookOutput };
