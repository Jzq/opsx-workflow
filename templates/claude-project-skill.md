---
name: opsx-workflow
description: 为 Claude Code 项目按新项目选型或已有仓库生成指导 AI 开发、验收和交付的项目工作流程，支持初始化、升级和执行 OpsX 五阶段流程。
---

初始化或升级时先查目标的 `.claude/project-agreement.json` 和 `.codex/project-agreement.json`。按共用工作流程确定是复用现有约定还是更新专项正文。按原约定重建时用 `--reuse`；用户指定共享约定文件时用 `--agreement <文件>`。首次建立约定或应用户要求重写专项正文时，先按共用工作流程收集原文和项目依据。独立初始化只在新写规范时运行一次生成器的 `--plan` 按选型列出专题，再为每个专题准备独立 Markdown。把文件元数据记到 `project_documents`，通过 `--standards-dir <草稿目录>` 传入正文，生成可指导后续 AI 开发和验收的项目手册。

读取项目的 CLAUDE.md 和 .claude/phase-config.json。新任务按工作规模分流，完整变更按需求、设计与规划、编码、质量验收、提交归档五阶段推进。以实际执行结果记录验证证据，遵守项目的人工确认点和提交授权。

初始化时先读取技能自带 references/workflow.md 的“初始化项目技术栈”和“生成项目级开发手册”，按项目实际资料执行。使用 filesystem/OpenSpec 预设且项目还没有 OpenSpec 时，先运行 `openspec init --tools claude`。升级已有项目时，将 workflow.md 的约定合入已有项目指令，保留业务规则、测试命令和权限。项目手册用 `python3 .claude/skills/opsx-workflow/scripts/render_project.py claude <项目目录>` 生成，项目事实 technologies 等字段的输入约定见技能自带 references/workflow.md 的“生成项目级开发手册”，它只更新 CLAUDE.md 中工具管理的区块。自动阶段提醒和操作守卫由已加载的 dev-flow 插件执行。

基础文件已随独立 Skill 安装。沿用原约定时直接用一次 `--reuse` 生成。新写规范时批量查阅互不依赖的资料，同一来源复用；输入按共用工作流程填写，报错后再定位实现。自定义门禁或阶段配置有改动时复核受影响的入口。
