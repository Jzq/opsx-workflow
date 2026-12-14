# Changelog

## 3.0.0 (2026-12-14)

- 增加按风险分流、会话选取任务、多仓汇总和按实际命令记录验收证据的 CLI。
- 新项目共用 .opsx 约定与专项规范，兼容 2.x 阶段检测，支持迁移预览与回退。
- 两端增加工具完成和会话结束事件，按阶段变化提醒，外部技能改为按需选用。
- 详见[升级说明与验证边界](docs/opsx-3.md)。

## 2.2.10 (2026-12-08)

- 已有仓库从真实调用链、配置和测试提炼开发约束，写清改动位置、可复用的实现和失败边界。项目约定可记录实际查阅的仓库路径和代码符号。
- 新项目继续按已确认选型查阅适用的官方资料和成熟规范。团队完整原文按字节保留，待定事项继续记录。
- 新导入的自写专项需包含开发规则。补充双端回归，覆盖仅有验证步骤的草稿、团队原文和仓库引用。

## 2.2.9 (2026-12-08)

- 恢复 2.1.0 的框架级 Markdown 写法。各技术专题按项目实际职责展开，支持用 --standards-dir 直接导入规范文件。
- 保留团队规范原文、适用的完整内置约束、实际查阅记录与待确认事项。Claude Code 和 Codex 继续生成各自的项目手册与规范目录。
- 覆盖双端 Markdown 导入、团队原文逐字节保留、统一异常规范与重复初始化。

## 2.2.8 (2026-12-07)

- Claude Code 可用一次初始化命令安装配置、校验并生成规范。沿用已确认约定时直接复用，新写规范时先列专题并批量查阅互不依赖的资料，减少脚本读取和重复工具调用。
- 新编写的专项规范按已确认的技术栈和项目职责实际查阅官方文档或成熟开发规范。项目约定逐份记录已查阅的资料与采用的内容，团队原文和待定项按原约定保留。
- 自写规范按开发场景展开。适用的强制规则写入对应小节，资料来源记录在项目约定，已有项目约定可继续复用。
- 初始化时核对适用的统一异常处理约定。启用后两端生成完整的 errors.md，并索引到根手册。错误码号段、响应字段与协议映射未确认时继续列为待定。

## 2.2.7 (2026-12-07)

- 新增面向 Claude Code 和 Codex 的专项规范编写指引。按用户选型或目标仓库的实际实现写明职责、代码与配置约束、可参考的入口。保留完整团队规范和适用强制条款，待定选型与业务决定继续记录为待确认。
- 自写专项的主体为开发规则，项目构建命令和验收动作可写入根手册。支持按具体任务提示阅读专项。新初始化拒绝未经选型或项目专题清单声明的自写专项，旧约定仍可复用。
- 用空白 Vue 项目检查团队规则和待定项，用已有 Go 项目验证独立会话能根据生成的规范完成真实代码改动和边界测试。

## 2.2.6 (2026-12-07)

- 两端插件和独立 Skill 按项目选型或仓库实际代码编写开发规范。完整团队文档保留原文，局部团队条款按适用范围纳入正文，并保留来源和待定事项。
- 生成器用 `--plan` 列出适用专项与内置条款，检查项目正文是否齐全。项目专属的操作和验证方法进入根手册中对应的开发阶段。
- 验证四个生成入口可以逐字节保留完整团队文档，补齐缺失的技术指导，并沿用旧版项目约定。

## 2.2.5 (2026-12-07)

- Claude Code 和 Codex 的插件及独立 Skill 统一按项目技术选型确定规范文件、强制条款和必读清单。四个入口可独立初始化，无需共享约定文件；旧版项目约定仍可复用。
- 规范按职责拆分。Pinia 和 Vue Router 的规则随选型进入 Vue 规范，Vitest 和 pytest 的规则进入测试规范。待定选型只记录到相关文档，项目命令和验证状态统一引用根手册。
- 用 05 选型和同一提示词在四个新目录实测，均生成 10 份专项规范，强制条款一致。纯后端项目按依赖生成 4 份规范；04 副本升级保留原有 9 份规范的非空原文行，并通过重复生成检查。

## 2.2.4 (2026-12-06)

- Claude Code 和 Codex 的插件与独立 Skill 可复用已确认的 `project-agreement.json`。同项目用 `--reuse`，不同工作副本用 `--agreement <文件>`，共同沿用技术选型、适用强制条款和待确认事项。
- 五阶段流程集中到根目录手册。旧版 `standards/workflow.md` 中的团队补充随升级迁入手册。专项规范保留适用的完整内置条款，手册合并重复的必读引用、续接说明和归档指令。
- 加入四个入口共享约定与旧项目升级的回归检查。两个客户端在空项目中仅收到相同提示词时，仍会独立拟定约定，专项规范的拆分和正文可能不同。

## 2.2.3 (2026-12-06)

- 两端插件和独立 Skill 按已确认的技术栈与业务范围列出 `standard_keys` 后生成专项规范。工作流与 AI 产出规则进入项目规范目录，采用 DDD、统一异常处理时分别合入完整模板。
- 技术栈总览记录选型、目录与依赖、命令状态和依据。各专项检查适用场景、编码约束、验证方法、依据和规范互引，缺项时报告对应文档。根手册索引使用本平台路径。
- 升级现有项目时补足简版规范的缺失章节，保留团队规则和已有架构说明。使用旧版生成器 JSON 的调用方需按当前选型补充 `standard_keys`。
- 用个人记账本选型实测 Claude Code、Codex 的插件和独立 Skill 四个入口，逐份核验十项规范，并使用旧项目副本验证重复初始化和升级。

## 2.2.2 (2026-12-06)

- 修复生成的项目手册第五阶段缺少具体提交署名的问题。Claude Code 和 Codex 按项目开发者和宿主生成完整的 `Co-Authored-By` 末行，保留已有手写提交规范。
- 补充 QA 通过后的归档、提交和推送顺序，要求推送前从实际提交中核对署名、远端和分支。

## 2.2.1 (2026-12-06)

- Claude Code 和 Codex 分别生成根目录的 `CLAUDE.md`、`AGENTS.md`。项目手册按九章组织，展开五阶段的产物、评审点和验收条件，并引用项目实际使用的技术栈规范和验证命令。
- Codex 的阶段配置、编码原则和项目规范统一写入 `.codex/`，独立 Skill 继续安装在 `.agents/skills/opsx-workflow/`。两端共存时，各自的 hooks 读取本平台配置。
- 升级时继承旧项目的规范和阶段状态，保留手工维护的内容。初始化根据项目源码目录调整默认门禁范围。
- 增加两端插件和独立 Skill 四种入口的回归验证，覆盖规范引用、重复初始化和双平台配置共存。

## 2.2.0 (2026-12-06)

项目更名为 opsx-workflow，同一插件（注册名仍为 `dev-flow`）和技能同时支持 Claude Code 与 Codex。

### Codex 适配

- 新增 `.codex-plugin/plugin.json`：Codex 从同一 marketplace 安装插件，加载 Codex 版技能（`.agents/skills/`）和两端共用的 `hooks/hooks.json`
- `hooks/hooks.json`：PreToolUse 增加 `apply_patch` 匹配（Codex 的文件修改统一走 apply_patch），非工具事件去掉空的 matcher
- `scripts/phase-detector.js`：阶段配置依次读取 `.claude/phase-config.json`、`.codex/phase-config.json`
- 新增 `scripts/hook-event.js`：从标准输入读取事件；没有 `CLAUDE_PROJECT_DIR` 时按事件 `cwd` 向上查找项目根；按宿主格式输出 `hookSpecificOutput`
- `scripts/phase-guard.js`：解析 apply_patch 补丁中的文件路径，按 Edit/Write 规则和 `source_only` 判断
- Codex 技能自带门禁脚本和 `codex-hooks.json` 模板：技能复制进项目时，`init_project.py` 把守卫合并登记到 `.codex/hooks.json`（保留项目已有 hooks）并安装 `.codex/phase-config.json`（已有 `.claude/phase-config.json` 时不重复安装）；技能位于插件内时门禁由插件提供，不再登记
- `bin/opsx-workflow install codex <项目>`：整体安装技能目录后执行项目内的 `init_project.py`
- Codex 的项目级和插件 hooks 都需要项目或插件在 Codex 中受信任后才运行
- Codex 沙箱把项目内的 `.agents/`、`.codex/` 设为只读：技能初始化写入这两个目录时需由用户在终端运行命令或批准提权，写入被拒则报告缺失项，不改放到其他目录

### 流程与技能

- 分流、确认点、状态标记和复盘规则抽到共用的 `references/workflow.md`，Claude 与 Codex 技能都读取它；新增 `references/goals.md`（Codex Goal 条件）。Claude `SKILL.md` 精简为搭建步骤和使用说明，`templates/CLAUDE.md` 改为引用 `@.claude/standards/workflow.md`
- 阶段定义更新：无活跃 change 时进入阶段 3（小修直接验证）；新增"等待必需的用户验收"（`RESULT: NEEDS_USER_TEST`）和"等待本轮 QA 证据"两个阶段 4 状态；阶段 4 一律拦截 `git commit`，QA 通过（`RESULT: PASS`）进入阶段 5 后才按授权提交；归档和 ship 在阶段 1–4 拦截；各阶段 reminder 同步改写
- 新增"初始化项目技术栈"：新项目先向用户确认选型，已有项目从代码识别，写入 `.claude/standards/tech-stack.md` 或 `.agents/standards/tech-stack.md`
- 新增项目手册生成器 `scripts/render-project-guide.py`（Codex 技能内为 `scripts/render_project.py`）：按 JSON 输入生成根文档中工具管理的区块和专项规范；技术栈规范在 Claude Code 用 `@` 自动加载、在 Codex 标明必读；根文档已有五阶段时不再重复展开，重复执行只更新该区块
- `templates/standards/ai-output-understandability.md` 新增"复盘与防复发"
- `bin/opsx-workflow` 重写：`install codex|claude [项目]`、`init`、`detect`、`validate`、`check-deps`；`install claude` 可带 `--preset minimal|full`；重复执行只补缺失文件，保留项目已有规则
- 新增 `templates/claude-project-skill.md`：安装到 `.claude/skills/opsx-workflow/` 的项目级 Claude 技能
- `validate-setup.js`：配置文件 JSON 解析失败计入 errors，`valid` 为 false

### 文档与测试

- README / README-zh：按新项目名重写安装说明，补充 Codex 的两种安装方式、信任前提和平台限制
- 新增 `test/test-workflow.js`：覆盖预设分流、两端安装与升级、Codex 事件格式的门禁、hooks 登记合并、插件上下文和生成器；清单与 hooks 注册测试补充 Codex 断言

## 2.1.0 (2026-11-06)

新增 AI 产出可理解性规范——瓶颈从"生产"转向"理解"，交付物必须为人看懂而优化（源自 Karpathy "理解瓶颈" 观点）：

- 新增 `templates/standards/ai-output-understandability.md`：受控语言规则（80% 即可）、分层表达（文字→Mermaid→HTML，够用即停）、置信度四档声明（已验证/静态分析/未验证/推测）、阶段3 自述卡点、任务级一行记录格式、walkthrough.md 骨架
- `phase-config.json` 与两套预设的 `pipeline.phases` 每阶段新增 `reminder` 字段（可理解性要求一行精简版）
- `phase-reminder.js` 输出 reminder 字段：每次用户输入时注入"理解优先：…"提醒，未配置时行为不变（向后兼容）
- `validate-setup.js` 必需文件新增 `.claude/standards/ai-output-understandability.md`
- SKILL.md：CLAUDE.md 模板新增"AI 产出可理解性规范"章节与各阶段"可理解性要求"行；OpenSpec 产出新增 `walkthrough.md`（阶段5 面向人的交付说明）；全局强制规则新增第 14 条"理解优先"；步骤6 复制清单与验证清单同步
- 测试新增 3 条：reminder 字段注入/未配置不注入、缺少可理解性规范报 missing

## 2.0.9 (2026-08-15)

- 新增 `templates/standards/errors.md` 通用错误码规范模板：领域异常 + 统一错误码 + 全局处理器，含号段分配原则、反模式与实测可用的死码检测脚本
- `templates/standards/ddd.md` 去项目化：恢复通用分层架构图与 contexts 目录结构，项目特化扁平结构降级为轻量裁剪示例，命名规范恢复双语言
- `SKILL.md` CLAUDE.md 模板新增编码规范注入位，与 errors.md 的约束生效声明对齐

## 2.0.8 (2026-08-15)

### Bug 修复

- **修复源码保护守卫完全失效的严重问题**（`scripts/phase-guard.js`）
  - 原因：守卫用 `(^|\/) + 模式` 拼接正则。当 `source_patterns` 模式带前导 `/`（如 `/backend/main.py`）时，正则实际要求路径中出现连续 `//` 才能命中，真实文件路径永远不满足，导致阶段 1/2 的"禁止 Edit/Write 源码"规则从未拦截过任何操作
  - 修复：构建正则前对模式做前导斜杠归一化（`replace(/^\/+/, "")`），无论配置是否带前导 `/` 均能正确匹配；带前导 `/` 的存量用户配置无需修改即可恢复防护
- **修复 full.json 预设中的前导斜杠写法**（`templates/presets/full.json`）
  - `source_patterns` 全部去掉前导 `/`，并新增 `_comment_source_patterns` 提示不要带前导斜杠

### 测试

- `test/test-guards.js` 新增 3 条回归测试：带前导 `/` 的模式拦截绝对路径编辑、拦截相对路径写入、直接读取 full.json 预设验证守卫生效

## 2.0.7

- 添加开发者用户名字段 + git commit 提交规范

## 2.0.6

- CLAUDE.md 模板写入五阶段流程详情 + Karpathy 四原则

## 2.0.5

- 版本升级维护

## 2.0.4

- 五阶段流程重写 + Karpathy 四原则 + GStack 阶段路由
