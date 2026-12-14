---
name: opsx-workflow
description: 为任意技术栈的 Codex 项目执行、初始化或升级分级开发流程，按已有仓库或新项目选型生成项目手册、专项规范、测试入口与五阶段配置。
---

按风险分级执行 OpsX 3.0。咨询直接回答，常规任务简述方案并验证，跨端契约、迁移、权限与生产变更按五阶段执行。先在目标根目录用 `node <本技能目录>/scripts/cli.js status` 核对会话和仓库。多任务用 `select <名称> --session <本次会话 ID>`，后续命令沿用该会话。新任务用 `start <名称> --level L2` 或 `start <名称> --level L3 --require unit,integration`，检查项按实际验收调整。使用 advance、verify、reopen 推进和复测。2.x 项目先运行 `upgrade --dry-run` 并核对差异。QA 通过后仍须分别核对提交、推送和部署授权。

初始化或升级时先查 `.opsx/project-agreement.json`，缺失时查目标的 `.claude/project-agreement.json` 和 `.codex/project-agreement.json`。按共用工作流程确定是复用现有约定还是更新专项正文。按原约定重建时用 `--reuse`；用户指定共享约定文件时用 `--agreement <文件>`。首次建立约定或应用户要求重写专项正文时，先按共用工作流程收集原文和项目依据。独立初始化时先用生成器的 `--plan` 按选型列出专题，再为每个专题准备独立 Markdown。把文件元数据记到 `project_documents`，通过 `--standards-dir <草稿目录>` 传入正文，生成可指导后续 AI 开发和验收的项目手册。

新写专项时，先列出项目的常见改动，使用当前宿主的联网检索或浏览工具打开维护方文档的相关章节，再用 `standard_layout: scenario-based` 编写和生成。交付前按章节走读实施和验收，核对生成的链接指向实际读过的原文。

# Codex 分级开发流程

读取[开发与交付约定](references/workflow.md)。先确认用户要搭建流程、续接已有 change，还是只讨论方案。开发请求直接在目标仓库执行；仅请求咨询时在聊天中说明。

## 搭建或升级

- 读取目标仓库及适用目录的 `AGENTS.md`，检查 OpenSpec 目录和已有 `.codex/phase-config.json`、hook 及其实际消费者。根据仓库清单和测试入口确定技术栈。
- 运行 `python3 <本技能目录>/scripts/init_project.py <目标项目根目录> --preset <minimal|full>` 安装基础指令和阶段配置。采用 OpenSpec 时使用 `full`，并在项目尚未配置时执行 `openspec init --tools codex`。其余项目用 `minimal`，由状态文件跟踪阶段。现有项目保留实际配置和验收入口。
- 按共用工作流程记录项目组件、已采用及已确认的技术、源码范围和验证入口。运行 `python3 <本技能目录>/scripts/render_project.py codex <项目目录>` 生成完整手册和专项规范。复查组件职责、五个阶段及实际验证入口。
- 已有阶段配置时同步真实消费的阶段名、提醒和状态标记，保留技术栈、工具限制和用户定制。门禁按技能位置区分：技能位于插件内时由插件 hooks 提供，`init_project.py` 只安装指令和阶段配置；技能复制在项目内时它还把守卫登记到 `.codex/hooks.json`。两种方式都要等项目在 Codex 中受信任才运行。Codex 沙箱把项目内的 `.agents/` 和 `.codex/` 设为只读，`init_project.py` 需由用户在终端运行，或经用户批准后提权执行；写入被拒时报告缺失项，不要把规范和配置改放到其他目录。仅需指令驱动时，`AGENTS.md` 即可工作。向用户说明门禁来源和信任前提，未经实际事件验证不声明门禁已生效。
- 用一个小修和一个需要验收的变更检查分流。若项目有自动门禁，用临时 change 验证待评审、正常编码、QA 失败、待人工验收、PASS 及复盘后重测。业务证据来自目标仓库实际执行的测试。

## 在 Codex 中执行

小修直接处理。完整任务按开发与交付约定推进。阶段 1 末依据 [Goal 条件](references/goals.md)判断是否启用，缺失必需证据时报告阻塞。

优先使用当前会话可用的 OpenSpec 和质量工具。按实际技能名或命令调用，遵循项目的提交署名、收尾和发布授权。
