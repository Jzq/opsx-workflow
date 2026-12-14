# opsx-workflow

[English](README.md)

OpsX 3.0 支持 Claude Code 和 Codex，可安装 dev-flow 插件或项目技能。咨询直接回答，常规开发简述方案并验证，重大变更保留五阶段。外部技能按需使用。

[分级流程、验证命令、迁移和回退](docs/opsx-3.md) · 旧项目先用 `node bin/opsx-workflow upgrade --project /path/to/project --dry-run` 查看差异。

## 安装技能并初始化项目

在本仓库根目录按平台任选一条命令。省略项目路径时使用当前目录。

```bash
node bin/opsx-workflow install codex /path/to/project
node bin/opsx-workflow install claude /path/to/project
```

两端的项目技能都叫 `opsx-workflow`。在 Codex 中使用 `$opsx-workflow`，在 Claude Code 中使用 `/opsx-workflow`。安装后调用技能并说“初始化项目”。新项目按已确认的选型和用途规划，已有项目从代码入口、依赖、CI 和测试确定技术与验证方式。项目不用 OpenSpec 时，在安装命令末尾加 `--preset minimal`，通过状态文件记录阶段。

规范沿用 2.1.0 的框架级 Markdown 写法。团队已有文档按原文采用；缺失的专题结合项目和实际查阅的资料逐份编写。约定文件保存选型、待定项与来源，生成器以 `--standards-dir` 导入 Markdown。

- Codex：技能复制到 `.agents/skills/opsx-workflow/`，生成或补全 `AGENTS.md`、`.codex/standards/` 和 `.codex/phase-config.json`，并把阶段守卫登记到 `.codex/hooks.json`。项目在 Codex 中受信任后 hooks 才运行，可在 `/hooks` 中审核。两端共存时分别读取各自的阶段配置。
- Claude Code：写入 `.claude/` 下的配置、规范和项目技能。自动 hooks 由下方插件提供。

再次安装会补齐缺失文件，升级已知旧版本原样分发的技能文件，保留项目定制。完成技能初始化后，根手册包含项目概述、编码原则、规范索引、产出可理解性、流程分级、完整五阶段、架构约束、项目信息和 Health Stack。

技能按组件职责归纳专项，能处理 CLI、库、移动端、数据任务或多模块仓库中的技术组合。组件可以关联多项技术，也能为私有技术指定专题。用生成器的 `--plan` 查看组件和专题的对应关系。五阶段、源码范围及各组件的验证入口写入项目手册。技能联网查阅自写专项的原文，并为开发场景编写实施和验收。已有团队规范按原文或实际适用范围采用。

首次生成时，入口把已确认选型、适用强制条款和待确认事项保存为共享文件 `.opsx/project-agreement.json`。同一项目的其他入口用生成器的 `--reuse` 读取这份文件；不同空项目可按相同选型独立生成相同的专项文件及内置强制条款。需要连团队原文和项目描述也一并复用时，用 `--agreement <文件>`。项目决定变化后先更新约定，再分别生成所用宿主的规范。

## 插件安装

Claude Code：

```bash
# 添加 marketplace
/plugin marketplace add Jzq/jzq-marketplace

# 安装插件
/plugin install dev-flow@jzq-marketplace
```

Codex：

```bash
codex plugin marketplace add Jzq/jzq-marketplace
codex plugin add dev-flow@jzq-marketplace
```

Claude 加载 `hooks/hooks.json`，Codex 加载 `hooks/codex.json`；Codex 通过 `.codex-plugin/plugin.json` 加载 Codex 版技能，插件的 hooks 审核信任后运行。

## 功能

插件加载后自动生效：

- **工具守卫**：按开发阶段拦截操作（规划阶段禁止编辑源码，QA 未通过禁止提交等）。Codex 的文件修改统一走 `apply_patch`，按补丁中的文件路径判断
- **阶段注入**：每次用户输入时注入当前阶段上下文
- **理解优先提醒**：随阶段注入可理解性要求（受控语言写作、置信度声明、完成前自述“做了什么/哪里最没把握”）
- **环境检查**：会话启动时验证依赖工具
- **危险命令拦截**：阻止 rm -rf /、force push main、DROP TABLE 等

## 使用

在加载了插件的会话中调用：

```
/dev-flow:opsx-workflow      # Claude Code
$dev-flow:opsx-workflow      # Codex
```

然后告诉它做什么：

```
给 /path/to/my-project 搭建五阶段开发流程
```

或指定选项：

```
给 /path/to/my-project 搭建五阶段开发流程，技术栈是 React+Express，不用 OpenSpec
```

插件会生成 `phase-config.json` 和项目配置文件，hooks 自动激活。

## Codex 使用

两种安装方式任选其一：

- **插件安装**（上方命令）：调用 `$dev-flow:opsx-workflow`。技能为项目生成 `AGENTS.md`、`.codex/standards/` 和 `.codex/phase-config.json`，门禁由插件 hooks 提供，在 `/hooks` 中审核信任一次即可。
- **技能单独安装**：运行 `node bin/opsx-workflow install codex <项目>`，或把 [.agents/skills/opsx-workflow](.agents/skills/opsx-workflow/SKILL.md) 完整复制到目标仓库的 `.agents/skills/` 后调用 `$opsx-workflow`。门禁登记在项目的 `.codex/hooks.json`，随仓库分发，项目受信任后生效。

两种方式都兼容仅靠指令驱动的项目。Codex 沙箱把项目内的 `.agents/`、`.codex/` 设为只读：命令行安装在终端运行即可，由 Codex 运行技能初始化时要批准对这两个目录的写入。Codex 的 hook 命令使用 Unix shell，并在执行时切换到 git 根目录；Windows 和非 git 项目中从子目录发起的操作未覆盖。

例如：“按现有 AGENTS.md 升级五阶段流程，保留仓库的权限和测试命令。”复杂任务按目标、证据、授权和多轮迭代条件判断 Goal。

Claude 项目升级时使用 `/dev-flow:opsx-workflow` 合入新规则。CLI 安装基础文件后，从项目资料生成手册。多个 OpenSpec change 共用工作树时，以 `OPSX_CHANGE` 环境变量指定本次名称。

## 五个阶段

| 阶段 | 名称 | 说明 |
|------|------|------|
| 1 | 需求澄清 | 明确业务结果、证据与权限 |
| 2 | 任务规划 | 自审后推进，遇到实质性决策或指定评审点再确认 |
| 3 | 编码执行 | 严格 TDD 纪律实现 |
| 4 | 质量门禁 | 运行测试、lint、代码审查 |
| 5 | 复盘改进与交付 | 验证防复发措施，必要时回到编码和 QA，按授权归档或提交 |

## 检测策略

- **filesystem**：从文件系统状态推导阶段（适用于 OpenSpec 项目）
- **state-file**：读写 JSON 状态文件（零依赖，任何项目）
- **custom**：调用自定义检测脚本

## 插件结构

```
opsx-workflow/
├── .claude-plugin/plugin.json    # Claude Code 插件清单
├── .codex-plugin/plugin.json     # Codex 插件清单
├── hooks/hooks.json              # Claude Hook 注册
├── skills/opsx-workflow/SKILL.md # Claude Code 技能
├── .agents/skills/opsx-workflow/ # Codex 技能（scripts、references、codex-hooks.json）
├── scripts/                      # Hook 脚本 + 工具脚本
├── templates/                    # 配置模板 + 预设
│   ├── presets/full.json         # 完整版预设（OpenSpec，专项技能可选）
│   └── presets/minimal.json      # 最小化预设（state-file，零依赖）
└── bin/opsx-workflow             # CLI（可选）
```

## 开发

```bash
npm test    # 运行全部测试
```

## 许可证

MIT
