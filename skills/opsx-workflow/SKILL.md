---
name: opsx-workflow
description: 为 Claude Code 项目按新项目选型或已有仓库生成指导 AI 开发、验收和交付的项目工作流程，支持初始化、升级和执行 OpsX 五阶段流程。
---

初始化或升级时先查目标的 `.claude/project-agreement.json` 和 `.codex/project-agreement.json`。已有约定用本入口生成器的 `--reuse`；用户指定共享约定文件时用 `--agreement <文件>`。仅首次建立约定时按 references/workflow.md 中“复用已确认的项目约定”汇总适用的原文和待确认事项。独立初始化时先用生成器的 `--plan` 按选型列出专题，再将团队原文或按项目编写的规范放入 `project_documents`，生成可指导后续 AI 开发和验收的项目手册。

# Claude Code 五阶段工作流

读取插件内的 `${CLAUDE_PLUGIN_ROOT}/.agents/skills/opsx-workflow/references/workflow.md` 获取共用的分流、确认点、状态和复盘规则。Claude 在当前会话按证据循环推进；需要跨轮续接时，将目标、下一步和验收证据保存在本次 change。用户指定的评审点优先。

## 搭建或升级项目

1. 从项目清单、代码目录、已有 `CLAUDE.md`、`.claude/phase-config.json` 和 OpenSpec 结构确认技术栈、源代码范围和既有规则。仅询问无法从仓库确定且影响交付的事项。
2. OpenSpec 项目使用 `templates/presets/full.json`。无 OpenSpec 依赖时使用 `minimal.json`。已有自定义 detector 时保留其协议。需要检查依赖时运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/install-dependencies.js" <项目路径> --check-only`。依赖安装按用户授权执行。新建 OpenSpec 项目先在目标仓库运行 `openspec init --tools claude`，已有项目保留现有配置。
3. 先运行 `node "${CLAUDE_PLUGIN_ROOT}/bin/opsx-workflow" init <项目目录> --preset full`（minimal 项目替换预设）安装基础文件，再将选定预设合入目标 `.claude/phase-config.json`，按项目定制 `source_patterns` 和检查命令。升级时更新旧的固定确认提示、阶段检测和 QA 规则，保留项目自定义路径、命令及安全门禁。原有文件逐项合并。
4. 从 `templates/` 引入 Karpathy 原则和 `standards/ai-output-understandability.md`。DDD 和统一异常按已确认事实登记到 technologies，由生成器载入完整模板。既有项目按 `existing-project-guide.md` 提取架构约束。复用实际框架的编码规范。在项目根 `CLAUDE.md` 合入共用约定、技术栈、真实测试命令、署名和本平台规范的按需阅读索引。项目手册用 `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/render-project-guide.py" claude <项目路径>` 生成，输入见共用约定的“生成项目级开发手册”；它更新根手册的工具区块并补齐规范缺少的章节。逐份核对适用模板、项目原文和专项正文。
5. 保留现有 `.claude/settings.local.json` 的权限；新建时按授权配置。full 预设复制 `scripts/check-gstack.sh` 到 `.claude/hooks/`。插件注册 SessionStart、UserPromptSubmit 和 PreToolUse，避免在项目中重复安装同一套 hooks。
6. 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/validate-setup.js" <项目路径>`，核验 `valid` 和 warnings。在临时 change 或状态文件上用真实事件格式验证识别和放行/拒绝。向用户区分文件验证、hook 验证与实际宿主验证。

## 使用已搭建的流程

文件检测使用本次 change 文档尾部的当前状态行。同一工作树有多个活跃 change 时，通过会话环境变量 `OPSX_CHANGE` 指定本次名称，或使用独立工作树。最小预设按配置的 `state_file.path` 更新 phase、reason、change 和 qa_failed，支持小修直接进入编码。完成或归档后恢复待分流状态。

阶段 1、2 自审后继续。阶段 4 遇到 QA 失败回到编码，待人工验收时保留验收步骤。阶段 5 按共用约定防止复发并交付；任务边界、仓库权限和发布授权始终有效。
