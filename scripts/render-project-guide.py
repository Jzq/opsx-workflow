"""插件入口与独立 Skill 使用同一套项目手册生成逻辑。"""
from pathlib import Path
import os
import sys

skill = Path(__file__).resolve().parent.parent / ".agents/skills/opsx-workflow"
os.execv(sys.executable, [sys.executable, str(skill / "scripts/render_project.py"), *sys.argv[1:]])
