# OpsX 3.0 设计和验收

目标是让常规任务直接推进，重要改动保留可追溯的验收和授权边界。保留 2.x 项目规则、手写正文、两端的旧检测策略和历史 change。不得将测试命令成功当作推送或部署授权。

项目级共用约定放在 .opsx 内。选择按仓库和会话隔离，验收按 change 保存。CLI 和 Hook 只使用一份状态机。L1、L2 不生成 OpenSpec 材料。L3 需求、设计、实现、验收、复盘依次推进。状态写入使用互斥和同目录原子替换，失效时禁止旧 PASS 放行。

验证覆盖新装、升级预览、回退、双宿主、无第三方技能、多工作树、多仓、旧状态保留和修改后重测。真实项目在隔离副本中验证，不连接机器人、外部业务系统或生产数据库。

## 启动和选择

从目标仓库根目录执行。示例使用源码入口，独立技能也可用技能目录的 scripts/cli.js 执行同样的状态命令。Node.js 至少 18。咨询无需创建任务。

```sh
opsx=/absolute/path/to/opsx-workflow/bin/opsx-workflow
export OPSX_SESSION=example
node "$opsx" status
node "$opsx" start small-fix --level L2 --require unit
node "$opsx" verify --check unit --scope local -- npm test
node "$opsx" advance
node "$opsx" status --all
```

用当前会话 ID 替换 example。也可每次传 --session，默认读取宿主会话环境变量，普通终端缺省为 terminal。OPSX_CHANGE 指定的任务优先于会话选择，切换前清除冲突的环境变量。用 select small-fix 切换。L1、L2 需要记录时存入 .opsx/local/tasks。发现风险后用 advance --level L3 --require integration 提级并重新规划，旧验收失效。start 或提级时可用 --risk 指定 migration、protocol、architecture、permission、release、production、unclear 之一，强制采用 L3。执行者依据实际业务判断风险。

## 完整任务与证据

```sh
node "$opsx" start api-change --level L3 --require unit,device
# 在 openspec/changes/api-change 写 proposal.md，解决待决问题
node "$opsx" advance
# 写 design.md 和 tasks.md，完成必要评审
node "$opsx" advance
# 编码、测试、逐项勾选完成的任务
node "$opsx" advance
node "$opsx" verify --check unit --note "npm test" -- npm test
node "$opsx" verify --check device --result NEEDS_USER_TEST --note "等待现场设备"
# 实际完成后，用可核对的记录替换待验项，并补齐 qa_report.md
node "$opsx" status
# 只有全部必需检查满足时才能推进
node "$opsx" advance
```

verify 直接执行分隔符后的程序，不解析 Shell。命令输出送往终端，证据保存程序名、参数摘要、退出码、时间、范围、版本及文件摘要。可在 --note 中写脱敏命令或证据位置。指定 --baseline /独立副本 时会先在该目录运行同一命令，再在当前仓库运行。只比较退出结果，基线也失败时仍保留当前失败。使用隔离测试和无敏感信息的备注。

人工记录须给出 --note 和 PASS、FAIL、BLOCKED、NEEDS_USER_TEST 或 NOT_APPLICABLE。仅全部不适用不能通过。缺项为 PARTIAL，验收后内容变化为 STALE。执行 reopen 清空本轮证据再修改、复测。摘要覆盖 Git 跟踪和未忽略文件，排除本地运行记录、状态文件、验收和复盘报告。外部设备和忽略文件的变化需要主动复验。阶段 5 记录 walkthrough.md 和交付范围，逐项核对实际授权。命令不会代为提交、推送或部署。

在 .opsx/config.json 的 workspace_projects 中列出相对子仓路径。每个仓库在同一会话中分别选择任务，工作区 status --all 汇总各仓的当前结论。不同工作副本独立保存本地选择。Hook 只处理宿主传递的事件，不能代替仓库权限或 CI。Stop 只记录未完成事项，不阻断结束。

## 2.x 升级和回退

```sh
node "$opsx" upgrade --dry-run
node "$opsx" upgrade
node "$opsx" doctor
node "$opsx" upgrade --rollback --dry-run
# 需要撤销本次迁移时执行
node "$opsx" upgrade --rollback
```

先核对两端同名文件冲突。迁移只新增共享配置、忽略规则、约定与 Markdown 规范。原宿主文件、手写项目指令和历史 change 保留。旧任务沿用旧检测规则。回退只处理该次迁移清单中的文件，发现后续编辑立即停止。单独安装或升级的插件、技能和后续任务不在回退范围内。保留 .opsx/local/migration.json 供本机回退，不提交 .opsx/local。

插件与项目技能按需选一种注册 Hook，避免重复。升级后重开会话并在宿主确认来源和信任状态。doctor 检查项目文件、重复注册和失效证据，无法从这些文件确认宿主信任时返回 UNKNOWN。外部技能不可用时执行仓库自身的验证入口，缺少必需环境时记录阻塞。
