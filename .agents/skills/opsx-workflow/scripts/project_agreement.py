"""四个入口共用一个项目约定；渲染产物可以有宿主路径差异。"""
import hashlib
import json
import os
from pathlib import Path
import tempfile

from project_standards import project_paths, workflow_links, current_workflow_wording


def lock_project(root):
    # 锁覆盖约定发现、验证和发布。两个宿主同时首次初始化时也只能产生一份约定。
    if os.name == "nt":
        import msvcrt
        key = hashlib.sha256(os.path.normcase(str(root.resolve())).encode()).hexdigest()
        handle = (Path(tempfile.gettempdir()) / ("opsx-" + key + ".lock")).open("a+b")
        handle.seek(0)
        msvcrt.locking(handle.fileno(), msvcrt.LK_LOCK, 1)
        return handle
    import fcntl
    descriptor = os.open(root, os.O_RDONLY)
    fcntl.flock(descriptor, fcntl.LOCK_EX)
    return descriptor  # 独立 CLI 进程退出时由系统释放。


def write_text(path, text):
    if path.is_file() and path.read_bytes() == text.encode("utf-8"):
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as output:
        tmp = Path(output.name)
        try:
            output.write(text.encode("utf-8"))
            output.close()
            if path.exists():
                tmp.chmod(path.stat().st_mode & 0o777)
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)


def write_json(path, value):
    write_text(path, json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def read_agreement(root, folder, supplied):
    candidates = [root / host / "project-agreement.json" for host in (".claude", ".codex")]
    existing = [path for path in candidates if path.exists()]
    if len(existing) > 1:
        raise ValueError("发现两份项目约定，请先合并并保留一个 project-agreement.json")
    path = existing[0] if existing else root / folder / "project-agreement.json"
    if path.exists():
        saved = json.loads(path.read_text(encoding="utf-8"))
        original_input = {k: v for k, v in saved.items() if k != "inherited_standards"} if isinstance(saved, dict) else saved
        if supplied is not None and supplied != saved and supplied != original_input:
            raise ValueError(f"输入与已有项目约定不同。请核对并更新 {path}，再用 --reuse 生成")
        return path, saved
    if supplied is None:
        raise ValueError("未找到项目约定。请提供已确认的项目 JSON 或 --agreement 文件")
    return path, supplied


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def state_path(root, host):
    return root / host / "standards-state.json"


def contains_rules(proposed, old, host):
    """比较原文顺序，包括列表、代码缩进和标题；同一专题允许替换文档主标题。"""
    def lines(text):
        normalized = workflow_links(project_paths(text, host), host, True).replace("](" + host + "/standards/", "](")
        rows = [s.rstrip() for s in normalized.splitlines() if s.strip()]
        return rows[1:] if rows and rows[0].startswith("# ") else rows
    remaining = iter(lines(proposed))
    return all(any(line == item for line in remaining) for item in lines(old))


def inherited_rules(root, keys, references, specs):
    """首次升级，收集两个平台已有的适用规则；两份不同的旧文档不能擅自择一。"""
    inherited = {}
    for key in sorted(keys):
        template = references / ("workflow.md" if key == "workflow" else "standards/" + key + ".md")
        stock = project_paths(template.read_text(encoding="utf-8"), ".codex") if template.is_file() else None
        hosts = (".claude", ".codex", ".agents") if key == "workflow" else (".claude", ".codex")
        for host in hosts:
            file = root / host / "standards" / (key + ".md")
            if not file.is_file():
                continue
            text = file.read_text(encoding="utf-8")
            normalized = project_paths(text, ".codex")
            old_factory = (key == "workflow" and normalized.startswith("# OpsX 开发与交付约定\n")
                           and stock.startswith(current_workflow_wording(normalized).rstrip() + "\n"))
            if normalized == stock or old_factory:
                continue
            if key in inherited and project_paths(inherited[key], ".codex") != project_paths(text, ".codex"):
                approved = specs.get(key, "")
                if all(contains_rules(approved, version, ".codex") for version in (inherited[key], text)):
                    del inherited[key]  # 已确认的合并稿覆盖两端旧规则。
                    continue
                raise ValueError(f"两端已有的 {key}.md 存在差异，请将两边适用条款核对后合入输入的 standards")
            inherited[key] = text
    return inherited


def check_edits(root, directory, documents):
    state = state_path(root, directory.parent.name)
    previous = json.loads(state.read_text(encoding="utf-8")) if state.is_file() else {}
    if not isinstance(previous, dict) or any(not isinstance(value, str) for value in previous.values()):
        raise ValueError(f"{state} 的规范指纹格式无效")
    for key, proposed in documents.items():
        file = directory / (key + ".md")
        if not file.exists():
            continue
        old = file.read_text(encoding="utf-8")
        if previous.get(key) == digest(old) or old == proposed:
            continue
        # 旧项目或手改文件只有在其正文仍可逐行找到时才覆盖；冲突时保留原件。
        if not contains_rules(proposed, old, directory.parent.name):
            raise ValueError(f"{file} 含约定之外的项目正文，请先将手写规则合入 project-agreement.json")
    return previous
