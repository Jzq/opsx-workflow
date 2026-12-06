"""按已确认的项目选型校验专项规范，完整接入适用模板，并补全已有文档。"""
import re


def sections(text):
    """只识别代码围栏外的二级标题，保留模板中的示例 Markdown。"""
    parts = [("", [])]
    fence = ""
    for line in text.splitlines(keepends=True):
        match = re.match(r"^ {0,3}(`{3,}|~{3,})", line)
        if match:
            marker = match.group(1)
            if not fence:
                fence = marker
            elif marker.startswith(fence) and line.strip() == marker:
                fence = ""
        if not fence and line.startswith("## "):
            parts.append((line[3:].strip(), []))
        parts[-1][1].append(line)
    return [(title, "".join(lines)) for title, lines in parts]


def section_key(title):
    return re.split(r"[（(]", title, maxsplit=1)[0].strip()


def has_content(text):
    return text.strip().strip("。 .") not in ("", "待定", "TODO", "待补充")


def complete_document(existing, proposed, mandatory):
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
        # 旧文档的标题、未分节的手写约束均保留。补入缺失的导言、空章节和必需模板正文。
        body = (chunk.partition("\n")[2] if title or chunk.startswith("# ") else chunk).strip()
        old_body = (old.partition("\n")[2] if title or old.startswith("# ") else old).strip()
        if body and body not in old and (mandatory or not has_content(old_body) or
                (not title and "适用" in body and "适用" not in old)):
            parts[index] = (title, old.rstrip() + "\n\n" + body + "\n\n")
    return "".join(chunk for _, chunk in parts)


def validate_specialty(key, text):
    parts = sections(text)
    headings = {section_key(title): body.partition("\n")[2].strip() for title, body in parts}
    if key == "tech-stack":
        required = ("选型结论", "目录与编码约束", "命令入口", "依据")
    else:
        required = ("编码约束", "验证方法", "依据")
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
    return re.sub(r"\b(?:CLAUDE|AGENTS)\.md\b", handbook, text)


def prepare_standards(directory, references, folder, keys, specs, architecture, workflow):
    if not isinstance(keys, list) or any(
            not isinstance(k, str) or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", k) for k in keys):
        raise ValueError("请从已确认的技术栈和适用规则填写 standard_keys（规范文件名去掉 .md）")
    selected = set(keys) | {"tech-stack", "workflow", "ai-output-understandability"}
    extra = set(specs) - selected
    if extra:
        raise ValueError("规范与选型清单不一致：" + ", ".join(sorted(extra)))
    output = {}
    def local_paths(text):
        # 文中代码路径相对项目根，规范之间的 Markdown 链接相对当前文档。
        return project_paths(text, folder).replace("](" + folder + "/standards/", "](")

    for key in sorted(selected):
        dest = directory / (key + ".md")
        old = local_paths(dest.read_text(encoding="utf-8")) if dest.exists() else ""
        incoming = local_paths(specs.get(key, ""))
        mandatory = key in ("workflow", "ddd", "errors", "ai-output-understandability")
        if mandatory:
            source = workflow if key == "workflow" else (references / "standards" / dest.name).read_text(encoding="utf-8")
            # 完整模板负责通用约束。传入的业务补充与团队已有段落都保留。
            standard = local_paths(source)
            proposed = complete_document(old, standard, True)
            if incoming:
                proposed = complete_document(proposed, incoming, True)
        elif key == "architecture":
            proposed = complete_document(old, incoming or "# 项目架构约束\n\n" + architecture, False)
        else:
            if not incoming and not old:
                raise ValueError(f"选型清单缺少 {key}.md 正文")
            if key == "tech-stack" and old and incoming and "## 选型结论" not in old and "待定" in old:
                # 保留旧版项目记录，同时让后续开发能区分旧待定项与本轮确认的选型。
                old += "\n\n以上为升级前的选型记录，待定项的当前状态见下文“选型结论”。\n"
            proposed = complete_document(old, incoming, False) if incoming else old
            validate_specialty(key, proposed)
        output[key] = proposed

    # 在写入前核对同一规范目录中的互引；允许链接到团队另行维护的规范。
    for key, body in output.items():
        refs = re.findall(r"\.(?:claude|codex|agents)/standards/([\w.-]+\.md)", body)
        refs += re.findall(r"\]\((?:\./)?([\w.-]+\.md)(?:#[^)]*)?\)", body)
        for name in refs:
            if name[:-3] not in output and not (directory / name).is_file():
                raise ValueError(f"{key}.md 引用了不存在的规范 {name}")
    return output
