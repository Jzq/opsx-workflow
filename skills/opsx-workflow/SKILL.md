---
description: "为 Claude Code 项目生成配置驱动的五阶段自动化开发流程。通过 phase-config.json 驱动所有 hook 行为，支持 filesystem/state-file/custom 三种检测策略，内置 OpenSpec+GStack 和最小化两套预设。"
---

# Claude Code 五阶段流水线

## Overview

为 Claude Code 项目生成五阶段自动化开发流程。所有 hook 行为由 `phase-config.json` 单一配置驱动。

五阶段：需求澄清 → 任务规划 → 编码执行 → 质量门禁 → 提交归档

三种检测策略：
- **filesystem**: 从文件系统状态推导（适用于 OpenSpec 等文件驱动项目）
- **state-file**: 读写 JSON 状态文件（零依赖，任何项目可用）
- **custom**: 调用自定义检测脚本

## 插件目录结构

```
opsx-workflow/                           # 插件根目录
├── .claude-plugin/plugin.json           # 插件清单
├── hooks/hooks.json                     # Hook 注册（自动生效）
├── skills/opsx-workflow/SKILL.md        # 本文件
├── scripts/
│   ├── phase-detector.js                # 阶段检测引擎
│   ├── phase-guard.js                   # PreToolUse 守卫
│   ├── phase-reminder.js               # UserPromptSubmit 提醒
│   ├── startup-check.js                # SessionStart 检查
│   ├── check-gstack.sh                 # GStack 检查脚本
│   ├── detect-project-phase.js         # 阶段检测运行器
│   ├── install-dependencies.js         # 依赖检测与安装
│   └── validate-setup.js               # 搭建完整性验证
├── templates/
│   ├── phase-config.json               # 默认配置模板
│   ├── karpathy.md                     # Karpathy 编码原则
│   ├── settings.local.json             # 权限白名单模板
│   └── standards/                       # 架构约束模板
│       ├── ddd.md                      # DDD 领域驱动设计约束
│       ├── existing-project-guide.md   # 现有项目分析指南
│       └── ai-output-understandability.md  # AI 产出可理解性规范
│   └── presets/
│       ├── full.json                   # 完整版预设
│       └── minimal.json                # 最小化预设
└── bin/opsx-workflow                    # CLI 工具
```

## 目标项目生成的文件

```
<项目根目录>/
├── CLAUDE.md                          # 主规范文件（项目根目录）
└── .claude/
    ├── phase-config.json              # 核心：驱动所有 hook 行为
    ├── karpathy.md                    # Karpathy 编码原则
    ├── settings.local.json            # 权限白名单
    ├── standards/                     # 编码规范
    ├── skills/                        # OpenSpec + Superpowers（如使用）
    └── hooks/
        └── check-gstack.sh           # 仅 full 预设
```

注意：hook JS 文件和 settings.json 不再复制到目标项目。插件通过 `hooks/hooks.json` 自动注册所有 hooks。

## 使用方式

```
给 /path/to/my-project 搭建五阶段开发流程
```

或指定技术栈：
```
给 /path/to/my-project 搭建五阶段开发流程，技术栈是 React+Express，不用 OpenSpec
```

## OpenSpec 五阶段文件产出

整个流程遵循 OpenSpec 的 change 目录结构：

```
openspec/changes/<change-name>/
├── proposal.md      ← 阶段1：需求澄清
├── design.md        ← 阶段2：架构设计（OpenSpec 原有）
├── tasks.md         ← 阶段2：任务规划
├── qa_report.md     ← 阶段4：质量门禁
└── walkthrough.md   ← 阶段5：面向人的交付说明
```

## 自动执行步骤

### 1. 采集信息

- 目标项目路径
- 技术栈（从 package.json/requirements.txt 推断）
- 是否使用 OpenSpec/GStack（未指定时默认使用完整版）
- 源码目录结构（扫描 src/lib/app 等）

**如果用户未指定技术栈或预设选择，必须使用 AskUserQuestion 询问以下信息后再继续：**

1. 主要编程语言和框架（如 React+Express、Vue+FastAPI、Django 等）
2. 源码目录结构（如 src/、lib/、app/）
3. 是否使用 OpenSpec/GStack（未指定时默认 full）
4. 项目类型：新项目（默认采用 DDD 领域驱动设计）还是现有项目（从代码结构提取约束）
5. 开发者用户名（用于 git commit 的 Co-Authored-By 署名）

不要自行假设技术栈。

### 2. 检测与安装依赖

运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/install-dependencies.js" <项目路径> --install`

| 依赖 | 检测方式 | 自动安装 |
|------|---------|---------|
| OpenSpec CLI | openspec --version | npm install -g |
| GStack | ~/.claude/skills/gstack/ | git clone |
| Superpowers | ~/.claude/skills/superpowers 或 plugins 目录 | /plugin install（交互式） |
| Node.js | node --version | 给提示 |
| Python | python3 --version | 给提示 |

### 3. 初始化 OpenSpec（仅 full 预设）

**必须在第4步之前！** 在项目目录执行 `openspec init --tools claude`。

### 4. 安装 Superpowers（仅 full 预设）

**必须在 openspec init 之后！**

检测 Superpowers 插件是否已安装。如果 install-dependencies 报告未安装：
- 引导用户在 Claude Code 中执行：
  1. `/plugin install superpowers@claude-plugins-official`
- 安装完成后执行 `/reload-plugins` 刷新插件列表

### 5. 生成配置文件

- 默认 full 预设，不用 OpenSpec → `presets/minimal.json`
- 从 `${CLAUDE_PLUGIN_ROOT}/templates/presets/` 复制预设
- 替换 source_patterns 和 environment.checks 为实际值
- 写入 `<项目>/.claude/phase-config.json`

### 6. 复制非 hook 模板

- `${CLAUDE_PLUGIN_ROOT}/templates/karpathy.md` → `<项目>/.claude/karpathy.md`
- `${CLAUDE_PLUGIN_ROOT}/templates/standards/ai-output-understandability.md` → `<项目>/.claude/standards/ai-output-understandability.md`
- `${CLAUDE_PLUGIN_ROOT}/templates/settings.local.json` → `<项目>/.claude/settings.local.json`
- full 预设时：`${CLAUDE_PLUGIN_ROOT}/scripts/check-gstack.sh` → `<项目>/.claude/hooks/check-gstack.sh`

### 7. 生成项目特定文件

- `CLAUDE.md`（项目根目录）：使用 `@` 引用注入规范文件，声明技术栈和规则
- `.claude/settings.local.json`：按技术栈定制权限白名单
- `.claude/standards/`：按技术栈和项目类型生成编码规范

#### 7a. 架构约束（按项目类型二选一）

**新项目 → 复制 DDD 模板：**
- `${CLAUDE_PLUGIN_ROOT}/templates/standards/ddd.md` → `<项目>/.claude/standards/ddd.md`

**现有项目 → 分析代码生成约束：**
- 阅读 `${CLAUDE_PLUGIN_ROOT}/templates/standards/existing-project-guide.md` 获取分析指南
- 扫描目标项目的目录结构、关键文件、编码风格、技术栈特征
- 生成 `<项目>/.claude/standards/architecture.md`（现有架构约束文件）

#### 7b. 技术栈规范

按技术栈生成框架级编码规范（如 react.md、fastapi.md、django.md）。

**CLAUDE.md 模板（必须使用 @ 注入，确保规范自动加载到上下文）：**

```markdown
# 项目规范

## 阶段配置
@.claude/phase-config.json

## 编码原则（Karpathy 四原则）

1. **先思考再编码**：不确定就问，多种方案就列出来，有更简单的做法就直说
2. **简单优先**：只写解决问题的最少代码，不做推测性功能，不做过早抽象
3. **外科手术式变更**：只改必须改的，匹配现有风格，不重构无关代码
4. **目标驱动执行**：每个任务定义成功标准，循环验证直到通过

@.claude/karpathy.md

## AI 产出可理解性规范

@.claude/standards/ai-output-understandability.md

核心要求：AI 不仅要完成任务，还必须让交付结果可理解、可验证、可追溯。
- 简单任务使用简洁文字说明；复杂逻辑优先使用 Mermaid 图。
- 只有当文字和静态图不足以解释问题时，才生成临时 HTML 交互式演示。
- 必须区分已实际验证、静态分析、未验证和推测内容。
- 不得虚构测试结果；必须披露重要不确定性、遗留风险和需要人工判断的事项。
- AI 自我审查不能替代人工验收。

## 架构约束
@.claude/standards/[ddd.md | architecture.md]

## 编码规范
@.claude/standards/[errors.md | 按项目类型生成文件名].md

## 技术栈规范
@.claude/standards/[按技术栈生成文件名].md

## 五阶段开发流程

### 阶段 1：需求澄清（OpenSpec 驱动）
- **产出**：`openspec/changes/<name>/proposal.md`
- **活动**：通过 OpenSpec 创建 change → 澄清需求 → 编写 proposal → 用户确认后标记 `STATUS: APPROVED`
- **原则**：先思考再编码 — 不确定就问，不假设需求
- **可理解性要求**：proposal.md 必须包含需求白话解释、需求边界、明确需求与 AI 推断的区分、待确认问题及验收示例。
- **约束**：禁止编码，禁止编辑源码

### 阶段 2：架构与规划
- **产出**：`design.md`（架构设计）+ `tasks.md`（任务列表）
- **活动**：
  1. 架构设计（写入 design.md）：目录结构、分层架构、核心领域模型、技术选型、接口定义
  2. Superpowers brainstorming：用苏格拉底式提问澄清设计中的模糊点
  3. 任务规划（写入 tasks.md）：拆分为可独立 TDD 的任务，每个任务包含明确的验收标准
- **原则**：简单优先 — 不做过早抽象，先有可运行的架构再迭代
- **可理解性要求**：design.md 按需包含架构图、核心流程图、数据流、关键决策依据和架构风险；tasks.md 每项任务必须有清晰目标、验收标准和验证方式。
- **约束**：禁止编码，禁止编辑源码。用户确认后标记 `STATUS: IN_PROGRESS`

### 阶段 3：编码执行（TDD 严格模式）
- **产出**：源码 + 测试代码
- **活动**：逐任务严格执行 TDD 三步循环：
  1. **Red**：写失败测试，明确期望行为（先思考再编码）
  2. **Green**：写最小实现让测试通过（简单优先）
  3. **Refactor**：消除重复、改善命名、保持简洁（外科手术式变更）
- **原则**：简单优先、外科手术式变更、目标驱动
- **可理解性要求**：勾掉任务时在 tasks.md 补一行实际变更记录；全部任务完成前必须输出自述——三句话说明做了什么 + 哪里最没把握/未验证。复杂逻辑按需配图。
- **约束**：全部任务完成 → `STATUS: DONE`，进入质量门禁

### 阶段 4：质量门禁（GStack 驱动）
- **产出**：`qa_report.md`
- **活动**：使用 GStack Skill 执行质量检查：
  - `/qa` — 功能测试、缺陷挖掘
  - `/review` — 代码规范性审查
  - `/cso` — 安全合规审计
  - `/health` — 代码健康度检查
  - `/investigate` — 问题定位分析
- **可理解性要求**：qa_report.md 必须区分实际执行结果、静态分析和未验证事项，并记录需求一致性、架构一致性、测试真实性、风险披露及人工审查事项。
- **原则**：目标驱动 — 通过全部检查 → `RESULT: PASS`，否则 `RESULT: FAIL` 返回阶段 3
- **约束**：QA FAIL 禁止提交，必须返回阶段 3 修复后重新检查

### 阶段 5：提交归档（GStack 驱动）
- **产出**：git commit + `walkthrough.md` + 文档更新 + 归档
- **活动**：使用 GStack Skill 完成收尾：
  - `/ship` — 代码提交、分支处理、PR 创建
  - `/document-release` — 项目文档更新与发布说明
  - `/checkpoint` — 开发进度存档与恢复
- **原则**：外科手术式变更 — 提交信息精确描述变更，不混入无关修改
- **可理解性要求**：生成 `walkthrough.md`，面向接手开发人员和技术负责人说明变更概述、系统变化、关键实现、验证结果、遗留问题及人工确认事项。commit message 必须人能一遍读懂。
- **约束**：归档后 change 移入 `archive/` 目录
- **提交规范**：所有 git commit 末尾加 `Co-Authored-By: <用户名> via Claude Code`

## 项目信息
- 技术栈: [从步骤1确认的结果]
- 项目类型: [新项目/现有项目]
- 开发者: [用户名]
```

### 8. 验证

运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/validate-setup.js" <项目路径>`，确认 valid=true。

## 五阶段开发流程（搭建后使用）

### 阶段 1：需求澄清（OpenSpec 驱动）

- **产出**：`openspec/changes/<name>/proposal.md`
- **活动**：通过 OpenSpec 创建 change → 澄清需求 → 编写 proposal → 用户确认后标记 `STATUS: APPROVED`
- **原则**：先思考再编码 — 不确定就问，不假设需求
- **可理解性要求**：proposal.md 必须包含需求白话解释、需求边界、明确需求与 AI 推断的区分、待确认问题及验收示例。
- **约束**：禁止编码，禁止编辑源码

### 阶段 2：架构与规划

- **产出**：`design.md`（架构设计）+ `tasks.md`（任务列表）
- **活动**：
  1. **架构设计**（写入 design.md）：目录结构、分层架构、核心领域模型、技术选型、接口定义
     - 新项目参考 `.claude/standards/ddd.md`（DDD 约束）
     - 现有项目参考 `.claude/standards/architecture.md`（已提取的架构约束）
  2. **Superpowers brainstorming**：用苏格拉底式提问澄清设计中的模糊点
  3. **任务规划**（写入 tasks.md）：拆分为可独立 TDD 的任务，每个任务包含明确的验收标准
- **原则**：简单优先 — 不做过早抽象，先有可运行的架构再迭代
- **可理解性要求**：design.md 按需包含架构图、核心流程图、数据流、关键决策依据和架构风险；tasks.md 每项任务必须有清晰目标、验收标准和验证方式。
- **约束**：禁止编码，禁止编辑源码。用户确认后标记 `STATUS: IN_PROGRESS`

### 阶段 3：编码执行（TDD 严格模式）

- **产出**：源码 + 测试代码
- **活动**：逐任务严格执行 TDD 三步循环：
  1. **Red**：写失败测试，明确期望行为（先思考再编码）
  2. **Green**：写最小实现让测试通过（简单优先）
  3. **Refactor**：消除重复、改善命名、保持简洁（外科手术式变更）
- **原则**：
  - 简单优先：200 行能改成 50 行就改
  - 外科手术式变更：只改与任务相关的代码，不重构无关部分
  - 目标驱动：每个任务必须通过全部测试才算完成
- **可理解性要求**：勾掉任务时在 tasks.md 补一行实际变更记录；全部任务完成前必须输出自述——三句话说明做了什么 + 哪里最没把握/未验证。复杂逻辑按需配图。
- **约束**：全部任务完成 → `STATUS: DONE`，进入质量门禁

### 阶段 4：质量门禁（GStack 驱动）

- **产出**：`qa_report.md`
- **活动**：使用 GStack Skill 执行质量检查：
  - `/qa` — 功能测试、缺陷挖掘
  - `/review` — 代码规范性审查
  - `/cso` — 安全合规审计
  - `/health` — 代码健康度检查
  - `/investigate` — 问题定位分析
- **可理解性要求**：qa_report.md 必须区分实际执行结果、静态分析和未验证事项，并记录需求一致性、架构一致性、测试真实性、风险披露及人工审查事项。
- **原则**：目标驱动 — 通过全部检查 → `RESULT: PASS`，否则 `RESULT: FAIL` 返回阶段 3
- **约束**：QA FAIL 禁止提交，必须返回阶段 3 修复后重新检查

### 阶段 5：提交归档（GStack 驱动）

- **产出**：git commit + `walkthrough.md` + 文档更新 + 归档
- **活动**：使用 GStack Skill 完成收尾：
  - `/ship` — 代码提交、分支处理、PR 创建
  - `/document-release` — 项目文档更新与发布说明
  - `/checkpoint` — 开发进度存档与恢复
- **原则**：外科手术式变更 — 提交信息精确描述变更，不混入无关修改
- **可理解性要求**：生成 `walkthrough.md`，面向接手开发人员和技术负责人说明变更概述、系统变化、关键实现、验证结果、遗留问题及人工确认事项。commit message 必须人能一遍读懂。
- **约束**：归档后 change 移入 `archive/` 目录
- **提交规范**：所有 git commit 末尾加 `Co-Authored-By: <用户名> via Claude Code`

## 常见陷阱

1. **openspec init 会覆盖 .claude/ 文件**: 必须在 openspec init 之后再生成配置/hooks。执行顺序：检测 → 安装 → openspec init → Superpowers → 生成项目文件
2. **settings.local.json 工具名首字母大写**: 正确 `"Bash(npm run dev)"`，错误 `"npm run dev"`
3. **source_patterns 过宽过窄**: 太宽误拦截，太窄守卫失效
4. **state-file 状态同步**: AI 必须调用 writePhaseState() 更新状态
5. **filesystem 规则顺序**: 精确规则（all_of）应在宽泛规则（file_not_contains）之前
6. **hooks 由插件自动注册**: 不需要复制 hook JS 文件到目标项目

## 全局强制规则

### Karpathy 四原则（贯穿所有阶段）

1. **先思考再编码**：不确定就问，多种方案就列出来，有更简单的做法就直说
2. **简单优先**：只写解决问题的最少代码，不做推测性功能，不做过早抽象
3. **外科手术式变更**：只改必须改的，匹配现有风格，不重构无关代码
4. **目标驱动执行**：每个任务定义成功标准，循环验证直到通过

### 流程纪律

5. 严格按阶段顺序执行，禁止跨阶段
6. 所有产出落地文件，禁止口头交付
7. 需求变更立即终止返回阶段1
8. 阶段1/2 禁用 Superpowers，阶段3 启用
9. 阶段3 强制 TDD：Red(写测试) → Green(最小实现) → Refactor(重构)
10. 工具缺失或环境异常立即终止
11. QA FAIL 禁止强行归档，返回阶段3修复
12. 配置驱动优于硬编码，预设优于从零搭建
13. Git 提交信息规范：末尾加 `Co-Authored-By: <用户名> via Claude Code`（用户名从项目 CLAUDE.md 的开发者字段读取）
14. **理解优先**：AI 产出为人理解而优化。关键结论必须标注置信度（已验证/静态分析/未验证/推测），未验证和推测事项必须点名交人工判断，不得虚构测试结果

## 验证清单

- [ ] install-dependencies.js --check-only 确认依赖已安装
- [ ] openspec init 在生成 .claude/ 文件之前执行
- [ ] Superpowers 在 openspec init 之后安装
- [ ] .claude/phase-config.json 存在且格式正确
- [ ] detection.strategy 已选择且有对应子配置
- [ ] source_patterns 与项目源码路径匹配
- [ ] .claude/karpathy.md 存在
- [ ] .claude/standards/ai-output-understandability.md 存在
- [ ] .claude/settings.local.json 存在且包含 permissions
- [ ] 项目根目录 CLAUDE.md 引用了 phase-config.json
- [ ] .claude/standards/ 包含编码规范
- [ ] validate-setup.js 确认 valid=true
- [ ] plugin hooks 自动注册，无需手动配置
