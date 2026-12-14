"""按已确认的项目选型校验专项规范，完整接入适用模板，并补全已有文档。"""
import re


def sections(text, level=2, include_code=True):
    """按代码围栏外的标题划分。默认按二级标题合并现有文档。"""
    parts = [("", [])]
    fence = ""
    heading = re.compile(r"^#{1,6} +" if level is None else "^" + "#" * level + " +")
    for line in text.splitlines(keepends=True):
        match = re.match(r"^ {0,3}(`{3,}|~{3,})", line)
        if match:
            marker = match.group(1)
            if not fence:
                fence = marker
            elif marker.startswith(fence) and line.strip() == marker:
                fence = ""
            if not include_code:
                continue
        if fence and not include_code:
            continue
        if not fence and (title := heading.match(line)):
            parts.append((line[title.end():].strip(), []))
        parts[-1][1].append(line)
    return [(title, "".join(lines)) for title, lines in parts]


def section_key(title):
    return re.split(r"[（(]", title, maxsplit=1)[0].strip()


def has_content(text):
    return text.strip().strip("。 .") not in ("", "待定", "TODO", "待补充")


def complete_document(existing, proposed):
    if not existing.strip():
        return proposed.rstrip() + "\n"
    parts = sections(existing)
    positions = {section_key(title): i for i, (title, _) in enumerate(parts)}
    for title, chunk in sections(proposed):
        key = section_key(title)
        if key not in positions:
            parts.append((title, "\n" + chunk.strip() + "\n"))
            continue
        index = positions[key]
        old = parts[index][1]
        # 以完整行匹配，避免把带限定词的旧句子误判成已覆盖新规则。
        body = (chunk.partition("\n")[2] if title or chunk.startswith("# ") else chunk).strip()
        has_heading = bool(title) or old.startswith("# ")
        old_body = (old.partition("\n")[2] if has_heading else old).strip()
        if not body or "\n" + body + "\n" in "\n" + old_body + "\n":
            continue
        if old_body and "\n" + old_body + "\n" in "\n" + body + "\n":
            prefix = old.partition("\n")[0] if has_heading else ""
            combined = (prefix + "\n\n" if prefix else "") + body
        else:
            combined = old.rstrip() + "\n\n" + body
        parts[index] = (title, combined + "\n\n")
    return "".join(chunk for _, chunk in parts)


def validate_specialty(key, text):
    parts = sections(text)
    headings = {section_key(title): body.partition("\n")[2].strip() for title, body in parts}
    if key == "tech-stack":
        required = ("选型结论", "目录与编码约束", "命令入口")
    else:
        required = ("编码约束",)
        if not re.search(r"适用(?:场景|范围)", text):
            raise ValueError(f"{key}.md 缺少适用场景，请写明模块或入口")
    for heading in required:
        content = headings.get(heading, "")
        if not has_content(content):
            raise ValueError(f"{key}.md 缺少实质性的“{heading}”正文")


def project_paths(text, folder):
    handbook = "CLAUDE.md" if folder == ".claude" else "AGENTS.md"
    text = re.sub(r"\.(?:claude|codex|agents)/standards/", folder + "/standards/", text)
    text = text.replace(folder + "/standards/karpathy.md", folder + "/karpathy.md")
    text = re.sub(r"\.(?:claude|codex)/(phase-config\.json|karpathy\.md)", folder + r"/\1", text)
    if folder == ".codex":
        # Codex 由 AGENTS.md 声明会话必读，不使用 Claude 的 @import 语法。
        text = re.sub(r"本文件通过 `@\.codex/standards/([\w-]+\.md)` 注入 (?:CLAUDE|AGENTS)\.md，在每次会话中自动加载",
                      r"每次会话开始时必须按 AGENTS.md 阅读 .codex/standards/\1", text)
        text = text.replace("本文件每次会话自动加载", "本文件每次会话开始时必须阅读")
    return re.sub(r"\b(?:CLAUDE|AGENTS)\.md\b", handbook, text)


def current_workflow_wording(text):
    # 2.2.3 的初始化说明把工作流列在 standards 输入中；其余团队条款照原文迁移。
    text = text.replace("`standards` 是文件名到完整 Markdown 的映射。workflow、ai-output-understandability",
                        "`standards` 是文件名到完整 Markdown 的映射。ai-output-understandability")
    # 旧版内置流程的相同句子在新手册中已合并；保留团队添加的其他内容。
    return (text.replace("续接 OpenSpec 工作时先确认仓库和本次 change，进入其 `openspec/changes/<name>/` 阅读现有材料。多个 change 时以任务对应关系为准，仍有歧义再询问。", "使用 OpenSpec 时，阶段材料写入当前仓库的 `openspec/changes/<name>/`。续接时先读对应 change；多个 change 无法区分时再询问。")
            .replace("尊重用户指定的评审点。", "遵循用户指定的流程和评审点。"))


def workflow_links(text, folder, in_standard=False):
    """将旧规范的流程引用指向根手册，包括旧的 Markdown 相对链接。"""
    guide = "CLAUDE.md" if folder == ".claude" else "AGENTS.md"
    old = r"\.(?:claude|codex|agents)/standards/workflow\.md"
    target = ("../../" + guide if in_standard else "") + "#完整五阶段开发流程"
    paths = old + (r"|(?:\./)?workflow\.md" if in_standard else "")
    text = re.sub(r"\]\((?:" + paths + r")(?:#[^)]+)?\)", "](" + target + ")", text)
    return re.sub(r"@?" + old + r"\b", guide, text)


def contains_rules(proposed, old, host):
    """比较原文顺序，包括列表、代码缩进和标题；同一专题允许替换文档主标题。"""
    def lines(text):
        normalized = workflow_links(project_paths(text, host), host, True).replace("](" + host + "/standards/", "](")
        rows = [s.rstrip() for s in normalized.splitlines() if s.strip()]
        return rows[1:] if rows and rows[0].startswith("# ") else rows
    remaining = iter(lines(proposed))
    return all(any(line == item for line in remaining) for item in lines(old))


def prepare_standards(directory, references, folder, keys, specs, architecture, inherited, pending, originals, *, flexible=False):
    if not isinstance(keys, list) or any(
            not isinstance(k, str) or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", k) for k in keys):
        raise ValueError("请从已确认的技术栈和适用规则填写 standard_keys（规范文件名去掉 .md）")
    selected = set(keys) | {"tech-stack", "ai-output-understandability"}
    extra = set(specs) - selected
    if extra:
        raise ValueError("规范与选型清单不一致：" + ", ".join(sorted(extra)))
    if not isinstance(pending, dict) or set(pending) - selected or any(
            not isinstance(items, list) or not items or any(not isinstance(item, str) or
            not item.strip() or len(item.splitlines()) != 1 for item in items) for items in pending.values()):
        raise ValueError("pending 应按适用规范列出待确认事项，每项为单行文本")
    output = {}
    def local_paths(text):
        # 文中代码路径相对项目根，规范之间的 Markdown 链接相对当前文档。
        return workflow_links(project_paths(text, folder), folder, True).replace("](" + folder + "/standards/", "](")

    for key in sorted(selected):
        dest = directory / (key + ".md")
        if key in originals:
            # 用户提供的完整规范保留原有标题、代码、换行和措辞。
            if not contains_rules(originals[key], inherited.get(key, ""), folder):
                raise ValueError(f"{key}.md 与已有的团队规范冲突，请先核对原文")
            output[key] = originals[key]
            continue
        old = local_paths(inherited.get(key, ""))
        incoming = local_paths(specs.get(key, ""))
        mandatory = key in ("ddd", "errors", "ai-output-understandability")
        if mandatory:
            source = (references / "standards" / dest.name).read_text(encoding="utf-8")
            # 完整模板负责通用约束。传入的业务补充与团队已有段落都保留。
            standard = local_paths(source)
            proposed = complete_document(old, standard)
            if incoming:
                proposed = complete_document(proposed, incoming)
        elif key == "architecture":
            proposed = complete_document(old, incoming or "# 项目架构约束\n\n" + architecture)
        else:
            if not incoming and not old:
                raise ValueError(f"选型清单缺少 {key}.md 正文")
            if key == "tech-stack" and old and incoming and "## 选型结论" not in old and "待定" in old:
                # 保留旧版项目记录，同时让后续开发能区分旧待定项与本轮确认的选型。
                old += "\n\n以上为升级前的选型记录，待定项的当前状态见下文“选型结论”。\n"
            proposed = complete_document(old, incoming) if incoming else old
            if not flexible:
                validate_specialty(key, proposed)
        if key in pending:
            items = "\n".join("- 待确认：" + item for item in pending[key])
            proposed = complete_document(proposed, "## 待确认的项目决定\n\n" + items)
        output[key] = proposed

    # 在写入前核对同一规范目录中的互引；允许链接到团队另行维护的规范。
    for key, body in output.items():
        refs = re.findall(r"\.(?:claude|codex|agents)/standards/([\w.-]+\.md)", body)
        refs += re.findall(r"\]\((?:\./)?([\w.-]+\.md)(?:#[^)]*)?\)", body)
        for name in refs:
            if name[:-3] not in output and not (directory / name).is_file():
                raise ValueError(f"{key}.md 引用了不存在的规范 {name}")
    return output
