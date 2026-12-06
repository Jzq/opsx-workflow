"""根据技能访谈或代码扫描所得的 JSON，从标准输入生成项目规范。"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True  # 分发的技能目录只读，生成项目时仅写目标仓库。
from project_standards import prepare_standards, project_paths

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
folder = ".claude" if claude else ".codex"
guide = root / ("CLAUDE.md" if claude else "AGENTS.md")
standards = root / folder / "standards"


def field(key):
    value = data.get(key)
    if not isinstance(value, str) or not value.strip():
        parser.error(f"缺少项目资料：{key}")
    return value.strip()


name, overview, stack, architecture, health, basis = map(field, (
    "name", "overview", "stack", "architecture", "health", "basis"))
overview, stack, architecture, health, basis = (
    project_paths(text, folder) for text in (overview, stack, architecture, health, basis)
)
specs = data.get("standards")
if not isinstance(specs, dict):
    parser.error("需要 tech-stack 总览和适用的专项规范")
for key, value in specs.items():
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", key) or not isinstance(value, str) or not value.strip():
        parser.error("规范文件名或正文无效")

start, end = "<!-- opsx:project:start -->", "<!-- opsx:project:end -->"
existing = guide.read_text(encoding="utf-8") if guide.exists() else ""
if existing.count(start) != existing.count(end) or existing.count(start) > 1:
    parser.error("项目文档的 OpsX 区块标记异常，请先检查")
if start in existing and existing.index(end) < existing.index(start):
    parser.error("项目文档的 OpsX 区块顺序异常")
if start in existing:
    before, rest = existing.split(start)
    _, after = rest.split(end)
else:
    before, after = existing, ""
# 清除工具自己的安装提示。旧版没有区块标记，只认逐字匹配的原厂前缀。
size, digest = ((356, "4c03511cd5fc4818efb6c8f75ea2c487eb0058eca187045d724534fa1978d1d3") if claude
                else (7303, "97c81f821741386640cc453e880fc1d988620e03d58175a7bd2e3be64b89dcd9"))
raw = before.encode("utf-8")
if hashlib.sha256(raw[:size]).hexdigest() == digest:
    before = raw[size:].decode("utf-8")
before = re.sub(r"(?ms)^<!-- opsx:bootstrap:start -->\n.*?^<!-- opsx:bootstrap:end -->\n?", "", before)

here = Path(__file__).resolve().parent
references = here.parent / "references"
bundled_workflow = (references / "workflow.md").read_text(encoding="utf-8")
project_workflow = standards / "workflow.md"
rules = project_workflow.read_text(encoding="utf-8") if project_workflow.is_file() else bundled_workflow
phase_pattern = r"^([1-5])\. \*\*(.+?)。\*\* (.+)$"
# 从完整模板补回旧手册缺失的阶段，仓库已定制的阶段说明继续生效。
phases = {n: (title, body) for n, title, body in re.findall(phase_pattern, bundled_workflow, re.M)}
if list(phases) != list("12345"):
    parser.error("技能自带的流程模板缺少完整五阶段")
phases.update({n: (title, body) for n, title, body in re.findall(phase_pattern, rules, re.M)})
section = "\n\n".join(f"### 阶段 {n}：{title}\n\n{body}" for n, (title, body) in phases.items())
# 已有手写提交规范优先。旧调用可以省略开发者，按目标仓库的 Git 身份解析。
manual = before + after
host = "Claude Code" if claude else "Codex"
delivery = "- **归档与推送**：QA 通过后按授权归档当前 change，核对待提交文件并提交。推送前用 `git log -1 --format=%B` 核对实际提交信息末行的署名，确认远端和分支后再推送。"
if not re.search(r"^.*(?:提交|commit).*Co-Authored-By:[ \t]+[^\s`]", manual, re.M | re.I):
    trailer_pattern = r"`(Co-Authored-By: [^`\r\n]+)`"
    # 兼容旧版项目资料中已经明确写入的完整署名。
    agreed = re.search(trailer_pattern, stack)
    developer = data.get("developer")
    if developer is not None:
        developer = field("developer")
        if len(developer.splitlines()) != 1 or "`" in developer:
            parser.error("开发者用户名必须为单行文本且不含反引号")
    if not agreed and not developer:
        try:
            git = subprocess.run(["git", "config", "--get", "user.name"], cwd=root,
                                 capture_output=True, text=True, check=False)
            developer = git.stdout.strip() if git.returncode == 0 else ""
        except FileNotFoundError:
            developer = ""
    if agreed:
        trailer = agreed.group(1)
    elif developer and len(developer.splitlines()) == 1 and "`" not in developer:
        trailer = f"Co-Authored-By: {developer} via {host}"
    else:
        trailer = f"Co-Authored-By: <开发者用户名> via {host}"
    delivery += f"\n- **提交规范**：所有 git commit 末尾加 `{trailer}`"
    if "<开发者用户名>" in trailer:
        delivery += "。提交前确认开发者用户名并替换占位符。"
section += "\n\n" + delivery
host_rules = "在当前会话按验收证据推进。跨会话时，在本次 change 记录下一步、阻塞条件和已有证据。"
if not claude:
    goals = (references / "goals.md").read_text(encoding="utf-8").strip()
    host_rules = goals.replace("## Codex Goal", "### Codex Goal", 1)
try:
    documents = prepare_standards(standards, references, folder, data.get("standard_keys"),
                                  specs, architecture, bundled_workflow)
except ValueError as error:
    parser.error(str(error))

# 仅替换预设的源码范围。升级时保留项目维护者已经调整的门禁。
config_path = root / folder / "phase-config.json"
if config_path.exists():
    config = json.loads(config_path.read_text(encoding="utf-8"))
    patterns = data.get("source_patterns")
    if patterns is None:
        candidates = ("src", "app", "lib", "tests", "backend/app", "backend/src", "backend/tests",
                      "frontend/src", "frontend/tests")
        patterns = [name + "/" for name in candidates if (root / name).is_dir()]
    if not isinstance(patterns, list) or any(not isinstance(item, str) or not item.strip()
            or Path(item).is_absolute() or ".." in Path(item).parts for item in patterns):
        parser.error("source_patterns 应为项目内的相对源码路径列表")
    defaults = (["frontend/src/", "backend/app/", "backend/tests/", "frontend/tests/"],
                ["src/", "lib/", "app/", "tests/"])
    if patterns and config.get("source_patterns") in defaults and config["source_patterns"] != patterns:
        config["source_patterns"] = patterns
        config_path.write_text(json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

standards.mkdir(parents=True, exist_ok=True)
for key, value in documents.items():
    dest = standards / (key + ".md")
    if not dest.exists() or dest.read_text(encoding="utf-8") != value:
        dest.write_text(value, encoding="utf-8")

# 索引也涵盖团队已有的专项规范，避免升级以后已有约束变得不可发现。
usage = {"workflow": "执行五阶段流程前", "tech-stack": "编码前", "architecture": "调整模块边界前", "ddd": "修改领域逻辑前",
         "errors": "设计错误处理时", "ui": "修改界面时", "vue": "编写 Vue 前端时",
         "postgresql": "修改数据库访问或迁移时", "fastapi": "编写 FastAPI 后端时"}
links = [f"- 执行流程前读取 [阶段配置]({folder}/phase-config.json)，核对阶段检测和工具门禁。",
         f"- 编码原则详见 [Karpathy 四原则]({folder}/karpathy.md)。"]
for doc in sorted(standards.glob("*.md")):
    if doc.stem in ("existing-project-guide", "ai-output-understandability"):
        continue
    title = next((line.strip("# ").strip() for line in doc.read_text(encoding="utf-8").splitlines()
                  if line.strip()), doc.stem)
    links.append(f"- {usage.get(doc.stem, '涉及该技术时')}阅读 [{title}]({folder}/standards/{doc.name})。")
links.append(f"- 编写需求、设计、质量报告或交付说明前，阅读 [AI 产出可理解性规范]({folder}/standards/ai-output-understandability.md)。")
if not claude:
    # 已复制到新位置的旧版项目规范，同步修正手册中的精确路径。
    for doc in (root / ".agents/standards").glob("*.md"):
        dest = (root / folder if doc.name == "karpathy.md" else standards) / doc.name
        if dest.exists():
            old, new = str(doc.relative_to(root)), str(dest.relative_to(root))
            before, after = before.replace(old, new), after.replace(old, new)

body = f"""{start}
# 项目规范 · {name}

## 项目概述

{overview}

## 编码原则（Karpathy 四原则）

1. 先思考再编码。先查代码、契约和测试，确认会影响业务结果的歧义。
2. 简单优先。只实现当前需求需要的行为。
3. 外科手术式变更。沿用项目风格，控制修改范围。
4. 目标驱动执行。为每项任务定义成功标准，用实际结果验证。

## 规范文档（按需阅读）

{chr(10).join(links)}

## AI 产出可理解性规范

用白话说明需求和交付结果。复杂流程按需使用 Mermaid，静态说明不足时再提供交互演示。
分别记录实际验证、静态分析、未验证和推测。披露遗留风险及需要人工验收的事项。

## 开发流程分级

局部、可逆、验收明确且保持对外契约的小修直接定位、修改、验证和汇报。
新功能、跨模块或架构调整、数据库迁移、权限或协议变更，以及验收路径不清的工作，走完整五阶段。
采用 OpenSpec 时，按阶段将材料写入 `openspec/changes/<name>/`。用户明确指定的流程优先。

## 完整五阶段开发流程

### 自动推进与人工决策

遵循用户指定的评审点。常规实现和任务拆分自行决定。
涉及业务结果歧义、范围或验收标准变化、重大架构调整、权限扩大、生产发布或破坏性操作时，先核对授权。

{host_rules}

{section}

## 架构约束

{architecture}

## 项目信息

{stack}

依据：{basis}

## Health Stack

{health}
{end}"""
# 对手工编写的项目手册保留已有章节。同名规范索引和流程只补实际缺项。
manual = before + after
if re.search(r"^## ", manual, re.M):
    distinct = []
    for chunk in re.split(r"(?m)(?=^## )", body.removeprefix(start + "\n").removesuffix("\n" + end)):
        title, _, content = chunk.partition("\n")
        if title.startswith("# "):
            if not re.search(r"^# ", manual, re.M):
                distinct.append(chunk.strip())
            continue
        label = title.split("（")[0].strip()
        if not re.search(r"^" + re.escape(label) + r"(?:$|[ （·])", manual, re.M):
            distinct.append(chunk.strip())
        elif title.startswith("## 规范文档"):
            missing = [link for link in links if re.search(r"\]\(([^)]+)\)", link).group(1) not in manual]
            if missing:
                distinct.append("### 补充规范索引\n\n" + "\n".join(missing))
        elif title == "## 完整五阶段开发流程":
            for part in re.split(r"(?m)(?=^### )", content):
                heading = part.partition("\n")[0]
                if heading.startswith("### ") and heading.split("：")[0] not in manual:
                    distinct.append(part.strip())
                elif heading.startswith("### 阶段 5："):
                    distinct.append("#### 阶段 5 交付补充\n\n" + delivery)
    body = start + "\n" + "\n\n".join(distinct) + "\n" + end
result = (before.rstrip() + "\n\n" if before.strip() else "") + body + (after if after.startswith("\n") else "\n" + after)
guide.write_text(result, encoding="utf-8")
print(guide)
