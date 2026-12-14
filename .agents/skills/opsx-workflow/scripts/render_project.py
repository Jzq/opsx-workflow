"""根据技能访谈或代码扫描所得的 JSON，从标准输入生成项目规范。"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True  # 分发的技能目录只读，生成项目时仅写目标仓库。
from stack_rules import derive
from project_standards import prepare_standards, project_paths, section_key, sections, workflow_links, current_workflow_wording
from project_agreement import (lock_project, read_agreement, inherited_rules, check_edits, digest,
                               state_path, write_json, write_text, contains_rules)

def has_development_rules(text):
    # 新导入的自写规范须有开发正文，沿用的旧约定和团队原文由原入口处理。
    verification = {"验证方法", "验证入口", "验收方法", "验收步骤", "验证与验收"}
    for title, chunk in sections(text):
        if section_key(title).rstrip("：:") in verification:
            continue
        for line in chunk.splitlines():
            content = line.strip()
            if content and not content.startswith(("#", "适用范围", "适用场景")):
                return True
    return False


def read_standard_drafts(data, directory):
    entries = data.get("project_documents") if isinstance(data, dict) else None
    if not directory.is_dir() or not isinstance(entries, dict):
        raise ValueError("--standards-dir 需要 Markdown 草稿目录及 project_documents 元数据")
    entries = entries.copy()
    drafts = sorted(directory.glob("*.md"))
    if not drafts:
        raise ValueError("草稿目录没有 Markdown 规范")
    # 正文直接取自编辑好的文件。保留 CRLF 和末尾空行，供团队原文逐字节落地。
    for file in drafts:
        if not isinstance(entries.get(file.stem), dict):
            raise ValueError(f"{file.name} 未在项目约定中登记")
        text = file.read_bytes().decode("utf-8")
        if entries[file.stem].get("kind") == "authored" and not has_development_rules(text):
            raise ValueError(f"{file.name} 缺少开发规则正文，请写清改动位置、实现约束和边界处理")
        entries[file.stem] = {**entries[file.stem], "text": text}
    return {**data, "project_documents": entries, "standard_layout": "markdown"}


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("platform", choices=["claude", "codex"])
parser.add_argument("project", type=Path)
inputs = parser.add_mutually_exclusive_group()
inputs.add_argument("--agreement", type=Path, help="从已确认的项目约定初始化")
inputs.add_argument("--reuse", action="store_true", help="直接复用本项目已有的约定")
parser.add_argument("--standards-dir", type=Path, help="读取已经写好的 Markdown 规范草稿")
parser.add_argument("--plan", action="store_true", help="只列出技术规范、内置模板、项目强制条款和待定项")
args = parser.parse_args()
root = args.project
claude = args.platform == "claude"
folder = ".claude" if claude else ".codex"
try:
    project_lock = lock_project(root)
    if args.agreement:
        supplied = json.loads(args.agreement.read_text(encoding="utf-8"))
    elif args.reuse or sys.stdin.isatty():
        supplied = None
    else:
        raw = sys.stdin.buffer.read().decode("utf-8")
        supplied = json.loads(raw) if raw.strip() else None
    if args.standards_dir is not None and supplied is not None and not args.plan:
        supplied = read_standard_drafts(supplied, args.standards_dir)
    agreement, data = read_agreement(root, folder, supplied)
except (ValueError, OSError) as error:
    parser.error(str(error))
if not isinstance(data, dict):
    parser.error("标准输入需要 JSON 对象")
guide = root / ("CLAUDE.md" if claude else "AGENTS.md")
standards = root / folder / "standards"


def field(key):
    value = data.get(key)
    if not isinstance(value, str) or not value.strip():
        parser.error(f"缺少项目资料：{key}")
    return value.strip()


if args.plan:
    try:
        print(json.dumps(derive(data, plan=True), ensure_ascii=False, indent=2))
    except ValueError as error:
        parser.error(str(error))
    sys.exit(0)

name, overview, stack, architecture, health, basis = map(field, (
    "name", "overview", "stack", "architecture", "health", "basis"))
overview, stack, architecture, health, basis = (
    workflow_links(project_paths(text, folder), folder) for text in (overview, stack, architecture, health, basis)
)
try:
    if args.standards_dir is not None and supplied is None:
        data = read_standard_drafts(data, args.standards_dir)
    agreement_facts = data
    data = derive(data, legacy=agreement.exists() or args.agreement is not None)
except ValueError as error:
    parser.error(str(error))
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
size, bootstrap_digest = ((356, "4c03511cd5fc4818efb6c8f75ea2c487eb0058eca187045d724534fa1978d1d3") if claude
                else (7303, "97c81f821741386640cc453e880fc1d988620e03d58175a7bd2e3be64b89dcd9"))
raw = before.encode("utf-8")
if hashlib.sha256(raw[:size]).hexdigest() == bootstrap_digest:
    before = raw[size:].decode("utf-8")
before = re.sub(r"(?ms)^<!-- opsx:bootstrap:start -->\n.*?^<!-- opsx:bootstrap:end -->\n?", "", before)

here = Path(__file__).resolve().parent
references = here.parent / "references"
bundled_workflow = (references / "workflow.md").read_text(encoding="utf-8")
try:
    legacy_path = standards / "workflow.md"
    legacy_bytes = legacy_path.read_bytes() if legacy_path.is_file() else None
    keys = data.get("standard_keys")
    if not isinstance(keys, list) or any(not isinstance(k, str) or not re.fullmatch(
            r"[a-z0-9]+(?:-[a-z0-9]+)*", k) for k in keys):
        raise ValueError("请按选型填写 standard_keys")
    selected = set(keys) | {"tech-stack", "workflow", "ai-output-understandability"}
    inherited = data.get("inherited_standards", {})
    if not isinstance(inherited, dict) or any(k not in selected or not isinstance(v, str)
                                               for k, v in inherited.items()):
        raise ValueError("inherited_standards 必须只包含适用的历史规范")
    first = not agreement.exists() or not any(state_path(root, host).exists() for host in (".claude", ".codex"))
    # 即使曾生成过指纹，也要在移除旧路径前收集其中的手写流程。
    imported = inherited_rules(root, selected if first else {"workflow"}, references, specs)
    for key, text in imported.items():
        if key in inherited and inherited[key] != text:
            if key != "workflow" or not contains_rules(text, inherited[key], folder):
                raise ValueError(f"{key}.md 与导入的历史规范不同，请先核对两份约定")
        inherited = {**inherited, key: text}
    if inherited:
        data = {**data, "inherited_standards": inherited}
    always = data.get("always_read", [])
    if not isinstance(always, list) or any(not isinstance(k, str) or k not in selected for k in always):
        raise ValueError("always_read 必须是已选规范的名称列表")
    # 兼容旧输入中的 workflow 键，流程只进入根手册。
    keys = [key for key in keys if key != "workflow"]
    specs = specs.copy()
    workflow_inputs = [inherited.get("workflow", ""), specs.pop("workflow", ""), data.get("workflow", "")]
    if any(not isinstance(text, str) for text in workflow_inputs):
        raise ValueError("workflow 应为项目流程补充正文")
    pending = data.get("pending", {})
    if not isinstance(pending, dict):
        raise ValueError("pending 应按适用规范列出待确认事项")
    pending = pending.copy()
    if "workflow" in pending:
        items = pending.pop("workflow")
        if not isinstance(items, list) or any(not isinstance(v, str) or not v.strip() for v in items):
            raise ValueError("流程待确认事项应为文本列表")
        workflow_inputs.append("\n".join("- 待确认：" + item for item in items))
    originals = data.get("originals", {}) if "project_documents" in agreement_facts else {}
    flexible = data.get("standard_layout") == "markdown"
    documents = prepare_standards(standards, references, folder, keys, specs, architecture, inherited, pending, originals,
                                  flexible=flexible)
    always = set(always) - {"workflow"}
    for key, text in documents.items():
        if any(marker in text for marker in ("每次会话中自动加载", "每次会话自动加载", "每次会话开始时必须")):
            always.add(key)
    previous = check_edits(root, standards, documents)
    shared = root / ".opsx"
    if (shared / "config.json").exists():
        # 同一个约定按宿主生成可直接使用的视图；共享正文使用稳定路径，写前校验手动更改。
        common_docs = {key: project_paths(value, ".opsx") for key, value in documents.items()}
        common_previous = check_edits(root, shared / "standards", common_docs)
    other = ".codex" if claude else ".claude"
    if (root / other / "standards").is_dir():
        peer = prepare_standards(root / other / "standards", references, other, keys, specs,
                                 project_paths(data["architecture"], other), inherited, pending, originals, flexible=flexible)
        check_edits(root, root / other / "standards", peer)
except (ValueError, OSError) as error:
    parser.error(str(error))
rules = "\n".join(current_workflow_wording(project_paths(text, folder)) for text in workflow_inputs)
phase_pattern = r"^([1-5])\. \*\*(.+?)。\*\* (.+)$"
# 从完整模板补回旧手册缺失的阶段，仓库已定制的阶段说明继续生效。
phases = {n: (title, body) for n, title, body in re.findall(phase_pattern, bundled_workflow, re.M)}
if list(phases) != list("12345"):
    parser.error("技能自带的流程模板缺少完整五阶段")
phases.update({n: (title, body) for n, title, body in re.findall(phase_pattern, rules, re.M)})
# 只把项目自有条款带入手册。技能包中的访谈和生成器使用说明留在技能内。
reference_lines = set(project_paths(bundled_workflow, folder).splitlines())
supplements = []
for index, text in enumerate(workflow_inputs):
    for title, chunk in sections(current_workflow_wording(project_paths(text, folder))):
        content = chunk.partition("\n")[2] if title or chunk.startswith("# ") else chunk
        paragraphs = []
        for paragraph in re.split(r"\n\s*\n", content.strip()):
            rows = [line for line in paragraph.splitlines() if not re.match(phase_pattern, line)]
            if any(line.strip() and line not in reference_lines for line in rows):
                paragraphs.append("\n".join(rows))
        if paragraphs:
            extra = (("#### " + title + "\n\n") if title else "") + "\n\n".join(paragraphs)
            # 迁入根手册后，原先同级的专项文档链接需从项目根解析。
            if index < 2:
                extra = re.sub(r"\]\((?:\./)?([\w-]+\.md)([)#])",
                               lambda m: "](" + folder + "/standards/" + m[1] + m[2], extra)
            extra = workflow_links(extra, folder)
            if extra not in supplements:
                supplements.append(extra)
# 通用交付要求保留在技能参考文档。根手册在下方用可执行清单表达同一要求。
title, review = phases["5"]
phases["5"] = title, review.replace(
    "按实际授权更新文档、归档当前 change 并提交。所有 git commit 末尾按项目手册追加 Co-Authored-By 署名，核对实际提交信息、远端和分支后再推送。",
    "按授权更新项目文档。")
# 将项目的操作和验收入口放回相应阶段，便于后续会话按步骤工作。
actions = data.get("phase_actions", {})
if not isinstance(actions, dict) or any(key not in phases or not isinstance(value, str)
                                       or not value.strip() for key, value in actions.items()):
    parser.error("phase_actions 应按阶段 1 至 5 给出具体项目操作")
for number, action in actions.items():
    title, body = phases[number]
    instruction = workflow_links(project_paths(action.strip(), folder), folder)
    phases[number] = title, body + "\n\n" + instruction
    # 手写根手册可能已有同名阶段。仅缺少这项操作时才补入管理区。
    if instruction not in before + after:
        supplements.append(instruction)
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
host_rules = ""
if not claude:
    goals = (references / "goals.md").read_text(encoding="utf-8").strip()
    host_rules = goals.replace("## Codex Goal", "### Codex Goal", 1) + "\n\n"
# 仅替换预设的源码范围。升级时保留项目维护者已经调整的门禁。
config_path = root / folder / "phase-config.json"
if config_path.exists():
    config = json.loads(config_path.read_text(encoding="utf-8"))
    patterns = data.get("source_patterns")
    if patterns is None and data.get("components"):
        patterns = list(dict.fromkeys(path for component in data["components"] for path in component.get("source_paths", [])))
    if patterns is None:
        candidates = ("src", "app", "lib", "tests", "backend/app", "backend/src", "backend/tests",
                      "frontend/src", "frontend/tests")
        patterns = [name + "/" for name in candidates if (root / name).is_dir()]
    if not isinstance(patterns, list) or any(not isinstance(item, str) or not item.strip()
            or Path(item).is_absolute() or ".." in Path(item).parts for item in patterns):
        parser.error("source_patterns 应为项目内的相对源码路径列表")
    defaults = (["frontend/src/", "backend/app/", "backend/tests/", "frontend/tests/"],
                ["src/", "lib/", "app/", "tests/"])
# 所有文档及输入均通过验证后发布。同一文件原子替换，写入中断可用同一约定重试。
write_json(agreement, {**agreement_facts, "inherited_standards": inherited} if inherited else agreement_facts)
if (config_path.exists() and (patterns or data.get("components")) and config.get("source_patterns") in defaults
        and config["source_patterns"] != patterns):
    config["source_patterns"] = patterns
    write_json(config_path, config)
# 团队自有规范也可能以相对链接引用旧流程，迁移时同步其指向。
if legacy_bytes is not None:
    for doc in standards.glob("*.md"):
        if doc.stem not in documents and doc.stem != "workflow":
            text = doc.read_text(encoding="utf-8")
            write_text(doc, workflow_links(text, folder, True))
for key, value in documents.items():
    write_text(standards / (key + ".md"), value)
previous.pop("workflow", None)
previous.update({key: digest(value) for key, value in documents.items()})
write_json(state_path(root, folder), previous)
if (shared / "config.json").exists():
    for key, value in common_docs.items():
        write_text(shared / "standards" / (key + ".md"), value)
    common_previous.update({key: digest(value) for key, value in common_docs.items()})
    write_json(state_path(root, ".opsx"), common_previous)

# 索引也涵盖团队已有的专项规范，避免升级以后已有约束变得不可发现。
usage = {"tech-stack": "编码前", "architecture": "调整模块边界前", "ddd": "修改领域逻辑前",
         "errors": "设计错误处理时", "ui": "修改界面时", "vue": "编写 Vue 前端时",
         "postgresql": "修改数据库访问或迁移时", "fastapi": "编写 FastAPI 后端时",
         "fastmcp": "新增或修改 MCP 工具时", "ai-output-understandability": "编写需求、设计、质量报告或交付说明前"}
if "project_documents" in agreement_facts:
    usage.update({key: project_paths(trigger, folder) for key, trigger in data["reading_triggers"].items()})
links = [f"- 技术选型、强制条款和待确认事项见 [已确认的项目约定]({agreement.relative_to(root).as_posix()})。",
         f"- 执行流程前读取 [阶段配置]({folder}/phase-config.json)，核对阶段检测和工具门禁。",
         f"- 编码原则详见 [Karpathy 四原则]({folder}/karpathy.md)。"]
# 用户提供的完整规范逐字保留，适用的未决事项在手册中仍须可见。
for item in sorted({item for key in originals for item in pending.get(key, [])}):
    links.append("- 待确认：" + item)
for doc in sorted(standards.glob("*.md")):
    # 技术栈移除的旧产物留在原处供追溯，当前手册仅索引仍适用的规范及团队自有文件。
    if doc.stem in previous and doc.stem not in documents:
        continue
    if doc.stem in always or doc.stem in ("workflow", "existing-project-guide"):
        continue
    title = next((line.strip("# ").strip() for line in doc.read_text(encoding="utf-8").splitlines()
                  if line.strip()), doc.stem)
    links.append(f"- {usage.get(doc.stem, '涉及该技术时')}阅读 [{title}]({folder}/standards/{doc.name})。")
for key in sorted(always):
    target = f"{folder}/standards/{key}.md"
    links.append("@" + target if claude else f"- 每次会话开始时必须读取 [{key}]({target}) 并执行适用条款。")
if not claude:
    # 已复制到新位置的旧版项目规范，同步修正手册中的精确路径。
    for doc in (root / ".agents/standards").glob("*.md"):
        dest = (root / folder if doc.name == "karpathy.md" else standards) / doc.name
        if dest.exists():
            old, new = str(doc.relative_to(root)), str(dest.relative_to(root))
            before, after = before.replace(old, new), after.replace(old, new)

# 把流程模板中面向项目的分流、授权和续接说明放进根手册；初始化操作仍由技能持有。
project_intro = sections(project_paths(bundled_workflow, folder))[0][1].partition("\n")[2]
guidance = "\n".join(line for line in project_intro.splitlines() if not re.match(phase_pattern, line))
guidance = re.sub(r"\n{3,}", "\n\n", guidance).strip()
if claude:
    guidance += " 跨会话时，在当前 change 记录下一步、阻塞条件和已有证据。"
component_lines = []
for component in data.get("components", []):
    tech = "、".join(component.get("technologies", [])) or "待确认"
    paths = "、".join(f"`{path}`" for path in component.get("source_paths", [])) or "待确认"
    topics = "、".join(f"`{topic}.md`" for topic in dict.fromkeys(component["topics"]))
    component_lines.append(
        f"- **{component['name']}**　{component['responsibility']}。技术为 {tech}，范围为 {paths}。"
        f"项目依据见 {component['evidence']}。验证入口与状态见 {component['validation']} 专项见 {topics}。"
    )
component_section = "\n\n## 项目组件\n\n" + "\n".join(component_lines) if component_lines else ""
body = f"""{start}
# 项目规范 · {name}

## 项目概述

{overview}

## 编码原则（Karpathy 四原则）

1. 先思考再编码。先查代码、契约和测试，确认会影响业务结果的歧义。
2. 简单优先。只实现当前需求需要的行为。
3. 外科手术式变更。沿用项目风格，控制修改范围。
4. 目标驱动执行。为每项任务定义成功标准，用实际结果验证。

## 规范文档

{chr(10).join(links)}

## AI 产出可理解性规范

用白话说明需求和交付结果。复杂流程按需使用 Mermaid，静态说明不足时再提供交互演示。
分别记录实际验证、静态分析、未验证和推测。披露遗留风险及需要人工验收的事项。

## 开发流程分级

{guidance}

## 完整五阶段开发流程

{host_rules}{section}

## 架构约束

{architecture}{component_section}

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
            missing = []
            for link in links:
                reference = re.search(r"\]\(([^)]+)\)", link)
                marker = reference.group(1) if reference and "每次会话" not in link else link
                if marker not in manual:
                    missing.append(link)
            if missing:
                distinct.append("### 补充规范索引\n\n" + "\n".join(missing))
        elif title == "## 完整五阶段开发流程":
            for part in re.split(r"(?m)(?=^### )", content):
                heading = part.partition("\n")[0]
                if heading.startswith("### ") and heading.split("：")[0] not in manual:
                    distinct.append(part.strip())
                elif heading.startswith("### 阶段 5："):
                    missing = [line for line in delivery.splitlines() if line not in manual.splitlines()]
                    if missing:
                        distinct.append("#### 阶段 5 交付补充\n\n" + "\n".join(missing))
    body = start + "\n" + "\n\n".join(distinct) + "\n" + end
result = (before.rstrip() + "\n\n" if before.strip() else "") + body + (after if after.startswith("\n") else "\n" + after)
# 旧手册可能有团队自写的流程章节；把仍需补入的条款放进管理区，重跑不会重复。
extra = [part for part in supplements if part not in result]
if extra:
    marker = "\n## 架构约束\n" if "\n## 架构约束\n" in body else end
    body = body.replace(marker, "\n### 项目流程补充\n\n" + "\n\n".join(extra) + "\n" + marker, 1)
    result = (before.rstrip() + "\n\n" if before.strip() else "") + body + (after if after.startswith("\n") else "\n" + after)
write_text(guide, workflow_links(result, folder))
# 先持久化共享约定和根手册，再移除被迁移的旧产物。另一宿主在自身升级时收尾。
if legacy_bytes is not None and legacy_path.exists():
    if legacy_path.read_bytes() != legacy_bytes:
        parser.error("旧流程在迁移期间被修改，已保留原件，请重新运行")
    legacy_path.unlink()
print(guide)
