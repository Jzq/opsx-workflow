"""根据技能访谈或代码扫描所得的 JSON，从标准输入生成项目规范。"""
import argparse
import json
import re
import sys
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("platform", choices=["claude", "codex"])
parser.add_argument("project", type=Path)
args = parser.parse_args()
try:
    data = json.loads(sys.stdin.buffer.read().decode("utf-8"))
except ValueError as error:
    parser.error(f"标准输入不是合法 JSON：{error}")
if not isinstance(data, dict):
    parser.error("标准输入需要 JSON 对象")
root = args.project
claude = args.platform == "claude"
folder = ".claude" if claude else ".agents"
guide = root / ("CLAUDE.md" if claude else "AGENTS.md")
standards = root / folder / "standards"


def field(key):
    value = data.get(key)
    if not isinstance(value, str) or not value.strip():
        parser.error(f"缺少项目资料：{key}")
    return value.strip()


name, overview, stack, architecture, health, basis = map(field, (
    "name", "overview", "stack", "architecture", "health", "basis"))
specs = data.get("standards")
if not isinstance(specs, dict) or "tech-stack" not in specs or len(specs) < 2:
    parser.error("需要 tech-stack 总览和适用的专项规范")
for key, value in specs.items():
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", key) or not isinstance(value, str) or not value.strip():
        parser.error("规范文件名或正文无效")

start, end = "<!-- opsx:project:start -->", "<!-- opsx:project:end -->"
existing = guide.read_text(encoding="utf-8") if guide.exists() else ""
if existing.count(start) != existing.count(end) or existing.count(start) > 1:
    parser.error("项目文档的 OpsX 区块标记异常，请先检查")
if start in existing:
    before, rest = existing.split(start)
    _, after = rest.split(end)
else:
    before, after = existing, ""
# 区块之外的内容由项目维护，只读不改。
outside = before + after
here = Path(__file__).resolve().parent
# 优先用项目安装的流程；技能被复制到用户目录单独使用时回退到技能自带的副本。
workflow = next((item for item in (
    root / folder / ("standards/workflow.md" if claude else "skills/opsx-workflow/references/workflow.md"),
    here.parent / "references/workflow.md",
    here.parent / ".agents/skills/opsx-workflow/references/workflow.md",
) if item.exists()), None)
workflow_text = workflow.read_text(encoding="utf-8") if workflow else ""
heading = workflow_text.splitlines()[0].lstrip("# ").strip() if workflow_text else ""
# 根文档已带流程时不再展开五个阶段，避免每次会话重复加载同一套规则。
inlined = ("1. **" in outside) or (bool(heading) and heading in outside)
if inlined:
    section = f"见本文件的《{heading or '开发与交付约定'}》，此处不重复展开。"
elif claude and "workflow.md" in outside:
    section = "见已自动加载的 `.claude/standards/workflow.md`，此处不重复展开。"
elif not workflow:
    parser.error("找不到 workflow.md，请先安装 opsx-workflow")
else:
    phases = re.findall(r"^[1-5]\. \*\*(.+?)。\*\* (.+)$", workflow_text, re.M)
    if len(phases) != 5:
        parser.error("安装的流程缺少五个阶段")
    section = "\n\n".join(f"### 阶段 {i}：{title}\n\n{body}" for i, (title, body) in enumerate(phases, 1))
links = []
standards.mkdir(parents=True, exist_ok=True)
for key, value in specs.items():
    dest = standards / (key + ".md")
    # 已有规范可能是团队维护的，沿用原文；差异由技能结合源码合并。
    if not dest.exists():
        dest.write_text(value.strip() + "\n", encoding="utf-8")
    title = next((line.strip().lstrip("#").strip()
                  for line in dest.read_text(encoding="utf-8").splitlines() if line.strip()), key)
    reference = f"{folder}/standards/{key}.md"
    if key == "tech-stack" and not (claude and f"@{reference}" in outside):
        # 技术栈是每次编码都要遵守的约束：Claude 用 @ 引用自动加载，Codex 标明必读。
        links.append(f"- {title}：" + (f"@{reference}" if claude else f"编码前必读 [阅读规范]({reference})"))
    else:
        links.append(f"- {title}：[阅读规范]({reference})")
body = f"""{start}
## 项目概述 · {name}

{overview}

## 项目信息

{stack}

依据：{basis}

## 编码原则

先思考再编码；优先最简单的实现；仅修改任务所需范围；按验收目标验证。

## 规范文档（按需阅读）

{chr(10).join(links)}
- 交付前阅读 [AI 产出可理解性规范]({folder}/standards/ai-output-understandability.md)，说明实际变更、验证证据和未验证事项。

## 架构约束

{architecture}

## 五阶段开发流程

{section}

## Health Stack

{health}
{end}"""
# 首次保留原有项目指令；重复执行只更新工具管理的区块。
# 末尾换行只在没有后续内容时补，保证重复执行结果一致。
result = (before.rstrip() + "\n\n" if before.strip() else "") + body + (after if after.startswith("\n") else "\n" + after)
guide.write_text(result, encoding="utf-8")
print(guide)
