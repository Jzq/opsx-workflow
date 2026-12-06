"""为目标仓库安装五阶段指令和阶段配置；技能独立于插件时另注册 Codex 自动门禁。"""

import argparse
import json
from pathlib import Path

# 门禁脚本随技能进入项目；hooks.json 模板里的命令指向项目内的这份副本。
HOOK_SCRIPTS = ("hook-event.js", "phase-detector.js", "phase-guard.js", "phase-reminder.js", "startup-check.js")


def write_new(source, destination):
    """排他创建，重复安装时保留项目定制的内容。"""
    try:
        with destination.open("xb") as output:
            output.write(source.read_bytes())
    except FileExistsError:
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path, help="目标项目的现有根目录")
    project = parser.parse_args().project.resolve()
    if not project.is_dir():
        parser.error(f"项目目录不存在：{project}")

    skill = Path(__file__).resolve().parents[1]
    references = skill / "references"
    sections = [(references / name).read_text(encoding="utf-8").strip()
                for name in ("workflow.md", "goals.md")]
    target = project / "AGENTS.md"
    standards = project / ".agents/standards"
    standards.mkdir(parents=True, exist_ok=True)
    rules = {
        "karpathy.md": "编码时遵守 Karpathy 四原则。",
        "ai-output-understandability.md": "解释变更、记录验证证据并披露未验证项。",
        "errors.md": "涉及异常处理和错误码时使用。",
        "ddd.md": "新项目采用 DDD 时使用。",
        "existing-project-guide.md": "已有项目按指南提取架构、编码和技术栈约束，沿用项目已有规范。",
    }
    links = []
    for name, usage in rules.items():
        write_new(references / "standards" / name, standards / name)
        links.append(f"- [`{name}`](.agents/standards/{name}) {usage}")

    existing = target.read_text(encoding="utf-8") if target.exists() else ""
    missing = [link for name, link in zip(rules, links)
               if f"(.agents/standards/{name})" not in existing]
    if not existing:
        target.write_text("\n\n".join(sections) + "\n", encoding="utf-8")
    if missing:
        with target.open("a", encoding="utf-8") as output:
            if "## OpsX 项目规范" not in existing:
                output.write("\n## OpsX 项目规范\n\n按以下适用条件读取并遵守项目规范。\n")
            output.write("\n" + "\n".join(missing) + "\n")
    print(f"项目规范已就绪：{target}")

    # 与 Claude 共用的项目沿用 .claude 下的配置，避免两份配置各自演化。
    if not (project / ".claude/phase-config.json").exists():
        (project / ".codex").mkdir(parents=True, exist_ok=True)
        write_new(references / "presets/full.json", project / ".codex/phase-config.json")

    # 技能位于插件内时门禁由插件 hooks 提供；复制进项目的技能注册项目级 hooks。
    # shortcut: 以插件清单目录判断技能来源，链接到插件源码的技能按插件处理。
    if (skill.parents[2] / ".claude-plugin").is_dir():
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
