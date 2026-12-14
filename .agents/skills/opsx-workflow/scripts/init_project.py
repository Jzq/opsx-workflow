"""为目标仓库安装五阶段指令和阶段配置；技能独立于插件时另注册 Codex 自动门禁。"""

import argparse
import hashlib
import json
from pathlib import Path

# 门禁脚本随技能进入项目；hooks.json 模板里的命令指向项目内的这份副本。
HOOK_SCRIPTS = ("hook-event.js", "phase-detector.js", "phase-guard.js", "phase-reminder.js", "startup-check.js", "observe.js", "cli.js", "runtime.js", "project.js")


def write_new(source, destination):
    """排他创建，重复安装时保留项目定制的内容。"""
    try:
        content = source.read_bytes()
        with destination.open("xb") as output:
            output.write(content)
    except FileExistsError:
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path, help="目标项目的现有根目录")
    parser.add_argument("--preset", choices=("minimal", "full"), default="full",
                        help="按 state-file 或 OpenSpec 跟踪阶段")
    args = parser.parse_args()
    project = args.project.resolve()
    if not project.is_dir():
        parser.error(f"项目目录不存在：{project}")

    skill = Path(__file__).resolve().parents[1]
    references = skill / "references"
    sections = [(references / name).read_text(encoding="utf-8").strip()
                for name in ("workflow.md", "goals.md")]
    target = project / "AGENTS.md"
    standards = project / ".codex/standards"
    standards.mkdir(parents=True, exist_ok=True)
    config_dir = project / ".codex"
    common = project / ".opsx"
    common.mkdir(exist_ok=True)
    if not (common / "config.json").exists():
        (common / "config.json").write_text(json.dumps({"schemaVersion": 3, "reminder_mode": "on-change",
            "workspace_projects": []}, indent=2) + "\n", encoding="utf8")
    if not (common / ".gitignore").exists():
        (common / ".gitignore").write_text("/local/\n", encoding="utf8")
    legacy = project / ".agents/standards"
    # 优先继承旧版项目规范。冲突时保留双方文件，由项目维护者合并。
    for source in sorted(legacy.glob("*.md")):
        if source.name == "workflow.md":
            continue  # 旧项目流程由生成器迁入根手册。
        dest = config_dir / source.name if source.name == "karpathy.md" else standards / source.name
        if dest.exists() and dest.read_bytes() != source.read_bytes():
            print(f"旧规范与现行规范有差异，请核对：{source}，{dest}")
        write_new(source, dest)
    write_new(references / "standards/karpathy.md", config_dir / "karpathy.md")
    write_new(references / "standards/ai-output-understandability.md", standards / "ai-output-understandability.md")

    existing = target.read_text(encoding="utf-8") if target.exists() else ""
    bootstrap = "<!-- opsx:bootstrap:start -->"
    if bootstrap not in existing and "<!-- opsx:project:start -->" not in existing:
        seed = (bootstrap + "\n" + sections[0].split("## 初始化项目技术栈")[0].strip() +
                "\n\n" + sections[1] + "\n\n读取 .codex/phase-config.json、.codex/karpathy.md 和"
                ".codex/standards/ai-output-understandability.md。\n<!-- opsx:bootstrap:end -->\n")
        with target.open("a", encoding="utf-8") as output:
            output.write(("\n" if existing else "") + seed)
    print(f"基础配置已安装，请根据项目资料生成手册：{target}")
    config = config_dir / "phase-config.json"
    preset = references / "presets" / (args.preset + ".json")
    shared = project / ".claude/phase-config.json"
    if not config.exists() and legacy.is_dir() and shared.exists():
        # 旧版两端共用配置，迁移时继承实际门禁和检测策略。
        inherited = json.loads(shared.read_text(encoding="utf-8"))
        state = inherited.get("detection", {}).get("state_file", {})
        if state.get("path") == ".claude/phase-state.json":
            state["path"] = ".codex/phase-state.json"
            old_state = shared.with_name("phase-state.json")
            if old_state.is_file():
                write_new(old_state, config_dir / "phase-state.json")
        config.write_text(json.dumps(inherited, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if config.exists() and hashlib.sha256(config.read_bytes()).hexdigest() == "9d1da8cc3ae31180a5cd1d7e8a902ccfca20bf18dd6017c594d63275e9d3db4a":
        config.write_bytes((references / "presets/full.json").read_bytes())
    else:
        write_new(preset, config)

    # 技能位于插件内时门禁由插件 hooks 提供；复制进项目的技能注册项目级 hooks。
    manifest = skill.parents[2] / ".codex-plugin/plugin.json"
    in_project = skill == project / ".agents/skills/opsx-workflow"
    if not in_project and (manifest.is_file() or (skill.parents[2] / ".claude-plugin").is_dir()):
        print("阶段配置已就绪，门禁由插件 hooks 提供")
        return

    # 自动门禁：按事件合并 hooks.json，保留项目已有条目。
    scripts = project / ".agents/skills/opsx-workflow/scripts"
    scripts.mkdir(parents=True, exist_ok=True)
    for name in HOOK_SCRIPTS:
        write_new(skill / "scripts" / name, scripts / name)
    hooks_path = project / ".codex/hooks.json"
    try:
        hooks = json.loads(hooks_path.read_text(encoding="utf-8")) if hooks_path.exists() else {}
        template = json.loads((skill / "codex-hooks.json").read_text(encoding="utf-8"))
    except ValueError:
        parser.error(f"{hooks_path} 不是合法 JSON，请先修复或移除后再安装")
    for event, entries in template["hooks"].items():
        installed = hooks.setdefault("hooks", {}).setdefault(event, [])
        registered = {hook.get("command") for item in installed for hook in item.get("hooks", [])}
        installed.extend(entry for entry in entries
                         if entry["hooks"][0]["command"] not in registered)
    hooks_path.parent.mkdir(parents=True, exist_ok=True)
    hooks_path.write_text(json.dumps(hooks, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Codex 门禁已注册：{hooks_path}（项目在 Codex 中受信任后生效）")


if __name__ == "__main__":
    main()
