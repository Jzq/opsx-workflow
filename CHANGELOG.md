# Changelog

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
