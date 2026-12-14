// 工具事件用于对照变更时间，不能从日志中的“通过”推导验收结论。
const fs = require("node:fs");
const path = require("node:path");
const { readHookEvent, projectRoot, writeHookOutput } = require("./hook-event");
const { choose, sessionId, settings } = require("./runtime");
const { detectPhase } = require("./phase-detector");
function observe() {
  const event = readHookEvent();
  const root = projectRoot(event);
  if (!settings(root).schemaVersion) return;
  const session = sessionId(event);
  const selection = choose(root, session);
  if (!selection) return;
  const stop = event.hook_event_name === "Stop";
  const dir = path.join(root, ".opsx/local");
  fs.mkdirSync(dir, { recursive: true });
  const info = stop ? detectPhase(root, session) : null;
  const record = {
    at: new Date().toISOString(),
    change: selection.name,
    event: stop ? "Stop" : "PostToolUse",
    tool: event.tool_name,
    status: info?.status,
    phase: info?.phase,
  };
  fs.appendFileSync(path.join(dir, "events.jsonl"), JSON.stringify(record) + "\n", { mode: 0o600 });
  if (stop) {
    // 结束时仅记录遗漏，不循环阻塞用户离开。
    if (info.phase !== 5) process.stderr.write("OpsX 尚未交付 " + info.reason + "\n");
  } else if (["Edit", "Write", "MultiEdit", "apply_patch"].includes(event.tool_name)) {
    const current = detectPhase(root, session);
    if (current.status === "STALE")
      return writeHookOutput("PostToolUse", { additionalContext: current.reason });
  }
}
try {
  observe();
} catch (e) {
  process.stderr.write("OpsX 事件记录失败 " + e.message + "\n");
}
