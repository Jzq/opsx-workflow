---
name: opsx-workflow
description: 为任意技术栈的 Claude Code 项目执行、初始化或升级分级开发流程，按已有仓库或新项目选型生成项目手册、专项规范、测试入口与五阶段配置。
---

按风险分级执行 OpsX 3.0。咨询直接回答，常规任务简述方案并验证，跨端契约、迁移、权限与生产变更按五阶段执行。先在目标根目录用 `node "${CLAUDE_PLUGIN_ROOT}/bin/opsx-workflow" status` 核对会话和仓库。多任务用 `select <名称> --session <本次会话 ID>`，后续命令沿用该会话。新任务用 `start <名称> --level L2` 或 `start <名称> --level L3 --require unit,integration`，检查项按实际验收调整。使用 advance、verify、reopen 推进和复测。2.x 项目先运行 `upgrade --dry-run` 并核对差异。QA 通过后仍须分别核对提交、推送和部署授权。

# Claude Code 分级工作流

## 搭建或升级

以下命令的入口是插件内的 `node "${CLAUDE_PLUGIN_ROOT}/bin/opsx-workflow"`。先核对项目原有 `CLAUDE.md`、共享约定 `.opsx/project-agreement.json` 及两端旧约定、实际技术选型与 OpenSpec。一次批量读取相关项目清单，按需展开证据。项目采用 OpenSpec 时用 `full`，其余用 `minimal`。仅在选用 OpenSpec 且项目尚未初始化时执行 `openspec init --tools claude`。依赖按已授权范围安装。

- **沿用已确认约定。** 直接执行 `init <项目目录> --preset <预设> --reuse`。使用用户指定的共享约定时改为 `--agreement <文件>`。生成器负责基础配置、一次配置校验、根手册与规范渲染，并保留项目已有约束。
- **需要新写规范。** 读取插件的 `${CLAUDE_PLUGIN_ROOT}/.agents/skills/opsx-workflow/references/workflow.md` 的“生成项目级开发手册”和它引用的编写指引。把已确认的事实写入约定草稿，一次运行 `plan <项目目录> --agreement <草稿文件>` 取得完整清单。按清单查阅资料时，把互不依赖的搜索和页面读取一起发起，同一来源读一次后用于相关专题。在临时目录逐份编写 Markdown，约定只登记文件来源与项目事实。完成后执行 `init <项目目录> --preset <预设> --agreement <约定文件> --standards-dir <草稿目录>`。项目已有约定并明确要重写时，先按共用约定更新项目文件，再用 `--reuse`。

命令与输入见这里和共用工作流程，出现具体报错才打开相应实现或模板。按生成清单核对必读文件、团队原文、适用条款和待定项。现有门禁和权限沿用项目配置，插件负责自动 hooks。升级时按项目实际情况迁移旧阶段和门禁语义，保留自定义设置。阶段配置、门禁或权限有改动时，复核受影响的实际事件。区分产物验证与宿主 hook 的实测结果。

## 使用已搭建的流程

文件检测使用本次 change 文档尾部的当前状态行。同一工作树有多个活跃 change 时，通过会话环境变量 `OPSX_CHANGE` 指定本次名称，或使用独立工作树。最小预设按配置的 `state_file.path` 更新 phase、reason、change 和 qa_failed，支持小修直接进入编码。完成或归档后恢复待分流状态。

执行任务或续接时，按插件共用工作流程和项目根手册推进。阶段 1、2 自审后继续。阶段 4 遇到 QA 失败回到编码，待人工验收时保留验收步骤。阶段 5 按共用约定防止复发并交付；任务边界、仓库权限和发布授权始终有效。
