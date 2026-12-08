---
name: opsx-workflow
description: 为 Codex 项目按新项目选型或已有仓库生成指导 AI 开发、验收和交付的项目工作流程，支持初始化、升级和执行 OpsX 五阶段流程。
---

初始化或升级时先查目标的 `.claude/project-agreement.json` 和 `.codex/project-agreement.json`。按共用工作流程确定是复用现有约定还是更新专项正文。按原约定重建时用 `--reuse`；用户指定共享约定文件时用 `--agreement <文件>`。首次建立约定或应用户要求重写专项正文时，先按共用工作流程收集原文和项目依据。独立初始化时先用生成器的 `--plan` 按选型列出专题，再为每个专题准备独立 Markdown。把文件元数据记到 `project_documents`，通过 `--standards-dir <草稿目录>` 传入正文，生成可指导后续 AI 开发和验收的项目手册。

# Codex 五阶段开发流程

读取[开发与交付约定](references/workflow.md)。先确认用户要搭建流程、续接已有 change，还是只讨论方案。开发请求直接在目标仓库执行；仅请求咨询时在聊天中说明。

## 搭建或升级

- 读取目标仓库及适用目录的 `AGENTS.md`，检查 OpenSpec 目录和已有 `.codex/phase-config.json`、hook 及其实际消费者。根据仓库清单和测试入口确定技术栈。
- 在新项目和已有项目中都运行 `python3 <本技能目录>/scripts/init_project.py <目标项目根目录>` 生成或补全 `AGENTS.md` 的规范索引，并安装 `.codex/karpathy.md`、`.codex/standards/` 和本平台的阶段配置。阅读适用的规范，保留项目已有规则。升级时将约定中的流程、[Goal 条件](references/goals.md)和项目验证入口合入目标 `AGENTS.md`。保留业务约束及用户指定评审点。新项目可从约定起步；已有五阶段规则就原位更新。重复执行后检查无重复章节。
- 使用 OpenSpec 且尚未初始化时，先运行 `openspec init --tools codex`。按 workflow.md 的“生成项目级开发手册”从项目取得资料，再运行 `python3 <本技能目录>/scripts/render_project.py codex <项目目录>` 写出完整手册与实际技术栈专项规范。提交 technologies 等项目事实，核对五个阶段以及每份规范的内容、适用范围和链接。
- 已有阶段配置时同步真实消费的阶段名、提醒和状态标记，保留技术栈、工具限制和用户定制。门禁按技能位置区分：技能位于插件内时由插件 hooks 提供，`init_project.py` 只安装指令和阶段配置；技能复制在项目内时它还把守卫登记到 `.codex/hooks.json`。两种方式都要等项目在 Codex 中受信任才运行。Codex 沙箱把项目内的 `.agents/` 和 `.codex/` 设为只读，`init_project.py` 需由用户在终端运行，或经用户批准后提权执行；写入被拒时报告缺失项，不要把规范和配置改放到其他目录。仅需指令驱动时，`AGENTS.md` 即可工作。向用户说明门禁来源和信任前提，未经实际事件验证不声明门禁已生效。
- 用一个小修和一个需要验收的变更检查分流。若项目有自动门禁，用临时 change 验证待评审、正常编码、QA 失败、待人工验收、PASS 及复盘后重测。业务证据来自目标仓库实际执行的测试。

## 在 Codex 中执行

小修直接处理。完整任务按开发与交付约定推进。阶段 1 末依据 [Goal 条件](references/goals.md)判断是否启用，缺失必需证据时报告阻塞。

优先使用当前会话可用的 OpenSpec 和质量工具。按实际技能名或命令调用，遵循项目的提交署名、收尾和发布授权。
