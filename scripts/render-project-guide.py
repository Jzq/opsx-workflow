"""插件入口与独立 Skill 使用同一套项目手册生成逻辑。"""
from pathlib import Path
from runpy import run_path

skill = Path(__file__).resolve().parent.parent / ".agents/skills/opsx-workflow"
run_path(str(skill / "scripts/render_project.py"), run_name="__main__")
