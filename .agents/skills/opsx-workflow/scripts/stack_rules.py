"""从项目事实派生文档；宿主只负责读取项目和渲染链接。"""
import re

from project_standards import has_content, section_key, sections

# 每项包含稳定编号、文档归属、适用技术、规则和验证方式。多项条件必须同时满足。
RULES = [
    ("VUE-01", "vue", ("vue",), "组件通过 props 接收输入，通过事件报告变化；不得直接修改传入的 props。", "挂载父子组件，验证输入更新与事件传播。"),
    ("VITE-01", "tech-stack", ("vite",), "客户端可读取的构建变量和静态资源不得包含服务端凭证。", "按项目构建入口生成生产包，检查静态资源和客户端配置。"),
    ("PINIA-01", "vue", ("pinia",), "跨组件共享的状态由 store 管理；页面独有的临时输入留在组件内。", "为每个测试创建独立的 Pinia 实例，检查失败请求不会留下未保存状态。"),
    ("ROUTER-01", "vue", ("vue-router",), "集中声明路由，校验来自地址栏的参数，处理同一组件内的参数变化。", "切换参数并后退，核对当前地址、视图和请求结果。"),
    ("UI-01", "ui", ("ui",), "涉及异步请求的界面必须处理加载、空数据、成功和失败状态。交互控件应支持键盘操作。", "逐一触发适用状态并用键盘走通主要操作。"),
    ("FASTAPI-01", "fastapi", ("fastapi",), "路由校验请求并调用业务用例；响应结构与内部持久化模型隔离。", "经 HTTP 入口覆盖有效请求、非法参数及业务失败，核对响应契约。"),
    ("FASTMCP-01", "fastmcp", ("fastmcp",), "工具声明参数类型和用途；通过业务用例处理请求，避免将内部堆栈返回给调用方。", "通过 MCP 客户端列出并调用工具，检查参数模式及成功和失败结果。"),
    ("POSTGRES-01", "postgresql", ("postgresql",), "数据变更使用明确的事务边界；表结构变更应可从版本记录重现。", "在测试 PostgreSQL 上验证建库、变更及写入失败的回滚。"),
    ("VITEST-01", "testing", ("vitest",), "测试间隔离共享状态、模拟和定时器。", "在项目配置的 Vitest 入口运行测试，并单独重跑涉及共享状态的用例。"),
    ("PYTEST-01", "testing", ("pytest",), "用 fixture 管理测试资源及清理；覆盖成功、失败和边界输入。", "从项目测试入口运行 pytest，并单独重跑目标用例检查隔离性。"),
    ("SHARED-APP-01", "tech-stack", ("shared-http-mcp",), "HTTP 与 MCP 复用同一应用层用例。", "从两个入口验证相同业务请求具有一致的结果与错误语义。"),
    ("SHARED-HTTP-01", "fastapi", ("fastapi", "shared-http-mcp"), "HTTP 与 MCP 必须调用同一个应用层用例，接口适配不得重复实现业务规则。", "对同一输入分别调用两个入口，核对业务结果与失败语义。"),
    ("SHARED-MCP-01", "fastmcp", ("fastmcp", "shared-http-mcp"), "MCP 工具调用与 HTTP 共用的应用层用例，不绕过用例直接读写仓储。", "通过 MCP 入口验证用例结果，并与 HTTP 的同一业务场景对照。"),
]
TITLES = {"tech-stack": "技术栈", "vue": "Vue 前端", "ui": "界面与交互", "fastapi": "FastAPI",
          "fastmcp": "FastMCP", "postgresql": "PostgreSQL", "testing": "自动化测试"}
ALIASES = {"c++": "cpp", "c#": "csharp", "f#": "fsharp", "vue3": "vue", "vuejs": "vue", "vuerouter": "vue-router", "postgres": "postgresql",
           "openspecfull": "openspec", "python3": "python", "领域驱动设计": "ddd", "统一异常与错误码": "errors",
           "统一异常": "errors", "统一异常处理": "errors", "统一错误处理": "errors",
           "统一异常处理与错误码": "errors", "统一异常处理和错误码": "errors", "typescript": "typescript"}
# 待定选择按语义登记，只投放到本项目已经选中的文档。
DECISIONS = {
    "money-storage": ("金额存储类型待确认。", ("tech-stack", "ddd", "postgresql")),
    "money-wire": ("金额传输类型待确认。", ("tech-stack", "vue", "fastapi", "fastmcp")),
    "error-ranges": ("项目错误码号段待确认。内置模板中的具体编号仅作示例，确认前不得分配或写入接口契约。", ("tech-stack", "errors")),
    "orm": ("ORM 选型待确认。", ("tech-stack", "postgresql")),
    "migrations": ("迁移工具待确认。", ("tech-stack", "postgresql")),
    "typescript": ("是否启用 TypeScript 待确认。", ("tech-stack", "vue", "testing")),
}


def technology(value):
    name = re.sub(r"[\s._-]+", "", value.casefold())
    # 大小写、空格、连接符与常见主版本写法不影响同一项技术的归属。
    for known in ("vue", "vuejs", "python", "postgresql"):
        if re.fullmatch(known + r"[0-9]+", name):
            return "vue" if known == "vuejs" else known
    return ALIASES.get(name, value.strip().casefold())


def names(values, field):
    if not isinstance(values, list) or any(not isinstance(x, str) or not x.strip()
                                          or len(x.splitlines()) != 1 for x in values):
        raise ValueError(f"{field} 应为单行名称列表")
    return {technology(x) for x in values}


BUILTIN = {"ddd", "errors", "ai-output-understandability"}
STANDALONE_HEADINGS = {"依据", "适用的内置条款"}


def read_components(components, active):
    """从项目提供的模块事实生成专题归属，技术名称不受内置规则表限制。"""
    if not isinstance(components, list):
        raise ValueError("components 应为项目组件列表")
    component_names = set()
    topics_by_tech = {}
    for component in components:
        if not isinstance(component, dict) or any(
                not isinstance(component.get(field), str) or not component[field].strip()
                or len(component[field].splitlines()) != 1
                for field in ("name", "responsibility", "evidence", "validation")):
            raise ValueError("components 每项需要 name、responsibility、evidence 和 validation")
        name = component["name"].strip()
        if name in component_names:
            raise ValueError(f"组件名称重复：{name}")
        component_names.add(name)
        technologies = names(component.get("technologies", []), f"{name} 的 technologies")
        unknown = technologies - active
        if unknown:
            raise ValueError(f"{name} 引用了未采用或未确认的技术：{'、'.join(sorted(unknown))}")
        topics = component.get("topics")
        if not isinstance(topics, list) or not topics or any(
                not isinstance(topic, str) or topic == "workflow"
                or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", topic) for topic in topics):
            raise ValueError(f"{name} 的 topics 需要至少一个可用的专项文件名")
        paths = component.get("source_paths", [])
        if not isinstance(paths, list) or any(
                not isinstance(path, str) or not path.strip() or len(path.splitlines()) != 1
                or "\\" in path or path.startswith("/") or ":" in path
                or any(part in (".", "..", "") for part in path.rstrip("/").split("/")) for path in paths):
            raise ValueError(f"{name} 的 source_paths 应为项目内的相对源码路径")
        for tech in technologies:
            topics_by_tech.setdefault(tech, set()).update(topics)
    return topics_by_tech


def authored_rules(key, body, flexible=False):
    # 构建依据写在约定的 source，强制条款写到开发正文，避免重复的独立章节。
    for title, _ in sections(body, level=None):
        name = re.sub(r"^(?:[0-9]+|[一二三四五六七八九十]+)[.、]\s*", "", section_key(title))
        if name.rstrip(" #：:") in STANDALONE_HEADINGS:
            raise ValueError(f"{key}.md 请把“{name}”合入项目约定或对应开发小节")
    if flexible:
        if not any(line.strip() and not line.lstrip().startswith("#") for line in body.splitlines()):
            raise ValueError(f"{key}.md 缺少正文，请按技术职责填写开发规范")
        return body
    heading = "目录与编码约束" if key == "tech-stack" else "编码约束"
    for title, content in sections(body):
        if section_key(title) == heading:
            return content
    # 架构与内置模板的项目补充允许沿用团队自己的章节名。
    return body if key in BUILTIN | {"architecture"} else ""



def valid_research_source(source, allow_internal):
    if not isinstance(source, dict) or any(
            not isinstance(source.get(field), str) or not source[field].strip()
            for field in ("title", "consulted")):
        return False
    if allow_internal and "reference" in source:
        reference = source["reference"]
        return ("url" not in source and isinstance(reference, str) and bool(reference.strip())
                and len(reference.splitlines()) == 1)
    url = source.get("url")
    return isinstance(url, str) and bool(re.fullmatch(r"https?://[^/\s<>]+(?:/[^\s<>]*)?", url))


def validate_research(research, selected, required, allow_internal=False):
    if not isinstance(research, dict) or set(research) - selected:
        raise ValueError("research 应按规范名登记实际查阅的资料")
    for key, sources in research.items():
        if not isinstance(sources, list) or not sources or any(
                not valid_research_source(item, allow_internal) for item in sources):
            locator = "页面链接 url 或内部出处 reference" if allow_internal else "页面链接 url"
            raise ValueError(f"{key}.md 的查阅记录需要{locator}、标题 title 和实际查阅内容 consulted")
    missing = sorted(required - set(research))
    if missing:
        raise ValueError("请先实际查阅并登记以下自写规范的资料：" + "、".join(missing))


def source_links(key, rules, coverage, sources):
    """核对开发场景的实施、验收和引用，再按场景生成原文索引。"""
    if not isinstance(coverage, list) or not coverage:
        raise ValueError(f"{key}.md 请用 coverage 登记开发场景及其来源")
    source_by_locator = {}
    for source in sources:
        section = source.get("section")
        if not isinstance(section, str) or not has_content(section) or len(section.splitlines()) != 1:
            raise ValueError(f"{key}.md 请为查阅资料填写原文章节 section")
        locator = source.get("url", source.get("reference"))
        if locator in source_by_locator:
            raise ValueError(f"{key}.md 同一来源请合并登记，或使用不同的章节定位")
        source_by_locator[locator] = source

    rule_sections = sections(rules, level=None, include_code=False)
    links = []
    headings = set()
    used_sources = set()
    for scene in coverage:
        heading = scene.get("heading") if isinstance(scene, dict) else None
        if not isinstance(heading, str) or not heading.strip() or heading in headings:
            raise ValueError(f"{key}.md coverage 需要唯一的场景标题 heading")
        headings.add(heading)
        matches = [body for title, body in rule_sections if title == heading]
        if len(matches) != 1:
            raise ValueError(f"{key}.md 的场景“{heading}”需要对应编码约束内的唯一小节")
        for label in ("实施", "验收"):
            step = re.search(rf"(?m)^- {label}：[ \t]*(.*)$", matches[0])
            if not step or not has_content(step[1]):
                raise ValueError(f"{key}.md 的场景“{heading}”缺少实质性的{label}步骤")
        locators = scene.get("sources")
        if not isinstance(locators, list) or not locators or any(not isinstance(value, str) for value in locators):
            raise ValueError(f"{key}.md 的场景“{heading}”需要列出 sources")
        for locator in dict.fromkeys(locators):
            if locator not in source_by_locator:
                raise ValueError(f"{key}.md 的场景“{heading}”引用了未登记的资料：{locator}")
            used_sources.add(locator)
            source = source_by_locator[locator]
            title = source["title"].replace("[", "\\[").replace("]", "\\]")
            reference = f"[{title}](<{locator}>)" if "url" in source else f"{title}（{locator}）"
            links.append(f"- {heading} · {source['section']}。{source['consulted']} {reference}")
    if set(source_by_locator) - used_sources:
        raise ValueError(f"{key}.md 有未对应开发场景的资料，请补充对应关系")
    return "\n\n## 查阅来源\n\n" + "\n".join(links) + "\n"


def project_documents(data, docs, pending, baselines, plan, legacy, topics_by_tech):
    """脚本分配文件并核对来源。技术正文由技能针对目标项目撰写。"""
    entries = data.get("project_documents", {})
    if not isinstance(entries, dict) or any(not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", key)
                                            or key == "workflow" for key in entries):
        raise ValueError("project_documents 应按专项文件名（去掉 .md）登记")
    topics = data.get("project_topics", [])
    if not isinstance(topics, list) or any(not isinstance(key, str) or key == "workflow"
            or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", key) for key in topics):
        raise ValueError("project_topics 应列出有项目依据的专项文件名（去掉 .md）")
    docs.update(topics)
    provided_docs = {key for key, entry in entries.items()
                     if isinstance(entry, dict) and entry.get("kind") == "provided"}
    layout = data.get("standard_layout")
    flexible = layout == "markdown"
    researched = layout in ("markdown", "researched", "scenario-based") or not legacy
    scenario_based = layout == "scenario-based"
    if not researched:
        docs.update(entries)
    else:
        # 已有整篇团队规范可按原名登记。自写专题先进入清单，防止把待定项写成专项。
        unexpected = set(entries) - docs - provided_docs
        if unexpected:
            raise ValueError("自写规范未列入技术或项目专题清单：" + "、".join(sorted(unexpected)))
        docs.update(provided_docs)
    required = {"tech-stack"} | (docs & {"ddd", "errors"}) | names(data.get("required_reading", []), "required_reading")
    if required - docs:
        raise ValueError("required_reading 包含未纳入项目的规范")
    team = data.get("team_rules", [])
    if not isinstance(team, list):
        raise ValueError("team_rules 应为原文列表")
    by_doc = {}
    for item in team:
        if not isinstance(item, dict) or any(not isinstance(item.get(k), str) or not item[k].strip()
                                              for k in ("topic", "text", "source")):
            raise ValueError("team_rules 每项需要 topic、text 和 source")
        topic = technology(item["topic"])
        owner = next((owner for _, owner, conditions, _, _ in RULES
                      if conditions == (topic,) and owner in docs), None)
        if owner is None and topic not in docs:
            mapped = topics_by_tech.get(topic, set())
            if len(mapped) > 1:
                raise ValueError(f"{topic} 涉及多个专项，请为团队条款指定目标专题")
            owner = next(iter(mapped), None)
        owner = owner or (topic if topic in docs else "tech-stack")
        by_doc.setdefault(owner, []).append(item)
    research_docs = docs - provided_docs - (BUILTIN - set(entries))
    if plan:
        components = data.get("components", [])
        return {"documents": sorted(docs), "builtins": sorted(BUILTIN & docs), "team_rules": by_doc,
                "pending": pending, "always_read": sorted(required), "built_in_rules": baselines,
                "research_documents": sorted(research_docs),
                "document_components": {key: [item for item in components
                                             if key == "tech-stack" or key in item["topics"]]
                                        for key in sorted(docs)}}
    specs, originals, reading_triggers = {}, {}, {}
    # 重放旧约定仍可使用旧正文。明确重写或首次生成时校验新的编写规则。
    integrated = researched or layout == "integrated"
    for key in sorted(docs):
        if key not in entries:
            if key not in BUILTIN or key in by_doc:
                raise ValueError(f"请提供 {key}.md 的团队原文或按项目撰写正文，运行 --plan 查看清单")
            continue
        entry = entries[key]
        if not isinstance(entry, dict) or entry.get("kind") not in ("provided", "authored") or any(
                not isinstance(entry.get(k), str) or not entry[k].strip() for k in ("source", "text")):
            raise ValueError(f"{key}.md 需要 kind（provided 或 authored）、source 和 text")
        trigger = entry.get("read_when")
        if trigger is not None:
            if not isinstance(trigger, str) or not trigger.strip() or len(trigger.splitlines()) != 1:
                raise ValueError(f"{key}.md 的 read_when 应为单行任务场景")
            reading_triggers[key] = trigger.strip()
        body = entry["text"]
        provided = entry["kind"] == "provided"
        rules_body = authored_rules(key, body, flexible=flexible) if integrated and not provided else body
        for clause in by_doc.get(key, []):
            if clause["text"] not in rules_body:
                raise ValueError(f"{key}.md 遗漏了来自 {clause['source']} 的项目条款，请放入对应开发小节")
        if provided:
            originals[key] = body
        else:
            # 编写的正文负责项目操作细节，适用的通用条款可复核；冲突时以有出处的团队约定为准。
            overrides = entry.get("overrides", {})
            baseline = baselines.get(key, {})
            quotes = {item["text"] for item in by_doc.get(key, [])}
            if not isinstance(overrides, dict) or any(code not in baseline or
                    not isinstance(quote, str) or quote not in quotes for code, quote in overrides.items()):
                raise ValueError(f"{key}.md 的 overrides 需要适用条款编号和对应的团队原文")
            missing = {code: rule for code, rule in baseline.items()
                       if code not in overrides and rule not in rules_body}
            if missing and integrated:
                raise ValueError(f"{key}.md 请在对应编码约束小节完整写入适用条款：" + "、".join(missing))
            if missing:
                bullets = [f"- [{code}] {rule}" for code, rule in missing.items()]
                body = body.rstrip() + "\n\n## 适用的内置条款\n\n" + "\n".join(bullets) + "\n"
        specs[key] = body
    validate_research(data.get("research", {}), docs, research_docs if researched else set(), scenario_based or flexible)
    if scenario_based:
        for key in sorted(research_docs):
            if any(title == "查阅来源" for title, _ in sections(specs[key])):
                raise ValueError(f"{key}.md 的查阅来源由 research 和 coverage 生成")
            specs[key] = specs[key].rstrip() + source_links(
                key, authored_rules(key, specs[key]), entries[key].get("coverage"), data["research"][key])
    return dict(data, standard_keys=sorted(docs), standards=specs, originals=originals,
                pending=pending, always_read=sorted(required), reading_triggers=reading_triggers)


def derive(data, plan=False, legacy=False):
    """旧约定保留已确认正文；新约定由结构化事实产生唯一规范集。"""
    if "technologies" not in data:
        if plan or "project_documents" in data:
            raise ValueError("请先提供 technologies 项目事实")
        return data
    if any(key in data for key in ("standard_keys", "standards", "always_read", "pending")):
        raise ValueError("项目事实不可与旧版文档清单、规范正文或 pending 混用")
    facts = data["technologies"]
    if not isinstance(facts, dict) or set(facts) - {"planned", "adopted", "undecided"}:
        raise ValueError("technologies 按 adopted、planned、undecided 分类")
    adopted, planned, undecided = (names(facts.get(k, []), k) for k in ("adopted", "planned", "undecided"))
    if adopted & planned or undecided & (adopted | planned):
        raise ValueError("同一项技术的采用状态冲突，请核对项目证据")
    active = adopted | planned
    components = data.get("components", [])
    topics_by_tech = read_components(components, active)
    if not active and not undecided and not components:
        raise ValueError("缺少技术选型或项目组件事实")
    features = set(active)
    if features & {"vue", "react", "angular", "svelte"}:
        features.add("ui")
    docs = {"tech-stack", "ai-output-understandability"} | (active & {"ddd", "errors"})
    clauses, checks, baselines = {}, {}, {}
    for code, owner, conditions, rule, check in RULES:
        if features.issuperset(conditions):
            docs.add(owner)
            baselines.setdefault(owner, {})[code] = rule
            clauses.setdefault(owner, []).append(f"- [{code}] {rule}")
            checks.setdefault(owner, []).append("- " + check)
    tailored = plan or "project_documents" in data or "components" in data or not legacy
    if tailored:
        for component in components:
            docs.update(component["topics"])
        # 项目可以按职责合并专题；适用的内置规范仍由规则确定。
        grouped = {tech for _, _, conditions, _, _ in RULES for tech in conditions}
        grouped.update({"python", "javascript", "typescript", "openspec", "openspec-full"})
        generated = {}
        for tech in sorted(active - grouped - topics_by_tech.keys()):
            slug = re.sub(r"[^a-z0-9]+", "-", tech).strip("-")
            if (not slug or slug == "workflow" or slug in generated or slug in docs and slug != tech
                    or slug == "tech-stack" or slug in BUILTIN - {"ddd", "errors"}):
                raise ValueError(f"技术“{tech}”没有可用的独立专题名，请通过 components 指定专题")
            if slug:
                docs.add(slug)
                generated[slug] = tech
    pending = {}
    for value in sorted(names(data.get("open_decisions", []), "open_decisions") | undecided):
        message, owners = DECISIONS.get(value, (value + " 待确认。", ("tech-stack",)))
        for owner in sorted(docs.intersection(owners)):
            pending.setdefault(owner, []).append(message)
    if tailored:
        return project_documents(data, docs, pending, baselines, plan, legacy, topics_by_tech)
    summary = [f"- {label}：{'、'.join(sorted(items))}" for label, items in
               (("已采用", adopted), ("计划采用", planned)) if items]
    # 未收录的技术可被识别和追溯，但不能据此发明强制规范。
    covered = {tech for _, _, conditions, _, _ in RULES for tech in conditions}
    covered.update({"ddd", "errors", "python", "typescript", "javascript", "openspec", "openspec-full"})
    uncovered = active - covered
    if uncovered:
        summary.append("- 尚无内置专项条款：" + "、".join(sorted(uncovered)))
    if not summary:
        summary.append("技术选型尚待确认，见下方待确认事项。")
    specs = {}
    for key in sorted(docs.intersection(TITLES)):
        rules = "\n".join(clauses.get(key, []))
        tests = "\n".join(checks.get(key, []))
        if key == "tech-stack":
            specs[key] = (f"# 技术栈规范\n\n## 选型结论\n\n" + "\n".join(summary)
                          + "\n\n## 目录与编码约束\n\n" + "项目目录和层次见[根手册](../../CLAUDE.md#架构约束)。\n" + rules
                          + "\n\n## 命令入口\n\n" + "工作目录、实际命令和验证状态见[根手册](../../CLAUDE.md#health-stack)。\n" + tests)
        else:
            specs[key] = (f"# {TITLES[key]}规范\n\n适用范围：项目中使用{TITLES[key]}的模块。"
                          f"\n\n## 编码约束\n\n{rules}\n\n## 验证方法\n\n{tests}")
        specs[key] += "\n\n## 依据\n\nOpsX 内置技术规则与项目选型。\n"
    # 团队原文独立于内置条款，以来源和原文一起保存。未知技术归入技术栈总览。
    team = data.get("team_rules", [])
    if not isinstance(team, list):
        raise ValueError("team_rules 应为项目原文和来源列表")
    additions = {}
    for item in team:
        if not isinstance(item, dict) or any(not isinstance(item.get(k), str)
                or not item[k].strip() for k in ("topic", "text", "source")):
            raise ValueError("team_rules 每项需要 topic、text 和 source")
        topic = technology(item["topic"])
        owner = next((owner for _, owner, conditions, _, _ in RULES
                      if conditions == (topic,) and owner in docs), topic if topic in docs else "tech-stack")
        additions.setdefault(owner, set()).add((item["text"], item["source"]))
    for owner, entries in additions.items():
        quotes = "\n\n".join(text + "\n\n依据：" + source for text, source in sorted(entries))
        specs[owner] = specs.get(owner, "") + "\n\n## 团队约定\n\n" + quotes + "\n"
    required = {"tech-stack"} | (docs & {"ddd", "errors"})
    return dict(data, standard_keys=sorted(docs), standards=specs, pending=pending,
                always_read=sorted(required | names(data.get("required_reading", []), "required_reading")))
