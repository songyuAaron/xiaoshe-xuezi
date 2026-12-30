> **v4.1 update (2026-12-25)**：本文件的「8 级/33 件」是 v3 历史规格；现行 14 级、57 件、解锁 ETA 与 3D 见 [V4.1-3D.md](V4.1-3D.md)。当前阈值 `[0,8,20,36,56,80,110,200,320,480,700,1000,1400,1900]`；旧 8 级默认由 `migrateSnakeLevelPlan` 幂等升级，owned/equipped 不丢。Question 题型 v4 见 [QUESTION-TYPES.md](QUESTION-TYPES.md)。

# 小蛇学字 v3 · 草莓积分、小蛇升级与闯关

> 2026-12-22 · 在 v2（成长阶段、星星、贴纸、语音）之上新增；同时完成「自然日到期 / 自动备份」修复。
> 数据文件：`server/data/db.json`。**不在服务运行时手改它**；所有写入走 `store.transact` 原子写。

## 1. 草莓积分（主进度）

- 数据在 `student.rewards`：
  - `strawberries`：累计草莓，**只增不减、跨天/重置不归零**；
  - `totalStrawberriesEarned`：累计获得（用于展示/对账）；
  - `dailyStrawberries`：今天得到的草莓；`normalizeDaily` 在上海时区换日时归 0；
  - `snakeWardrobe: { owned: string[], equipped: {color,head,body,tail} }`；
  - `challenge: { levels: { [levelId]: {cleared, stars, attempts, bestStars, clearedAt} } }`。
- **答对一颗知识果 = 草莓 +1**（`starRules.correct` 默认 1）。新题型（listen/speak）、听音摘果、翻翻乐、经典小蛇都走 `applyAnswerRewards`；读词、每日目标、7 天礼、连对 3 次、彩虹果、登录小惊喜等原有规则同样改为发草莓。
  - 为了 API/旧字段兼容，`starRules` 名字保留，但它的数值现在是**草莓奖励规则**（后台的新「小蛇升级」页可调阈值、题量、关卡奖励；旧「成长与奖励」页顶部也改成“草莓奖励规则”）。
  - `stars` / `totalStarsEarned` 字段保留并与草莓等值同步，仅作旧版历史展示与 1:1 迁移兼容，**不再作为升级或解锁的货币**。旧 `buyCostume` / 星星小铺不再被 UI 使用；旧 API `POST /api/rewards/costume` 返回 410，提示去小蛇衣橱。
  - 答错只清空连对、不扣草莓、不扣旧星星、不扣贴纸。
- 旧数据迁移：`normalizeRewards` 若没有 `strawberries`，令 `strawberries = stars`、`totalStrawberriesEarned = max(totalStarsEarned, stars)`；没有 `snakeWardrobe` 时按当前等级给默认套装并补齐该等级已解锁；`challenge` 缺省为空。既有 `stars/stickers/highestStageIndex/daily/log/ownedCostumes/equipped` 全部保留。

## 2. 小蛇等级与外观（8 级）

- 默认阈值 `snakeLevels = [0,8,20,36,56,80,110,150]`，`getSnakeLevelView(strawberries, thresholds)` 得 `level 1–8`、下一阈值、还差、百分比。阈值可后台改；已解锁 `snakeWardrobe.owned` 只并集不清空。
- **44 草莓 → Lv.4，下一级 56，还差 12 颗**（首页大字 + 进度条：`小蛇 Lv.4 · 草莓 44/56 · 再吃 12 颗升级`）。
- 外观目录（共 **33 件**：8 色 + 9 头饰 + 8 身体 + 8 尾巴）：
  - 颜色：薄荷青、蜜桃粉、樱花、星空紫、柠檬黄、云朵白、森林绿、彩虹；每套 `palette{light,body,dark,outline,belly,accent}` + `pattern{dots,hearts,scales,stars,stripes,clouds,leaves,rainbow}` + `highlight` + `glow`。
  - 头饰：花环、蝴蝶结、小皇冠、星星发卡、飞行员护目镜、博士帽、小鹿角、耳机、小天线。
  - 身体：围巾、小背带、星星斑点、小披风、小翅膀、小鞍、小书包、小背心。
  - 尾巴：花瓣尾、尾巴铃铛、星星尾、彩虹尾、云朵尾、星星叶尾、糖果尾、银河尾。
  - 每级至少一套：Lv.1 薄荷青/花环/围巾/花瓣尾，Lv.2 蜜桃粉/蝴蝶结/小背带/尾巴铃铛，…，Lv.8 彩虹/耳机·小天线/小背心/银河尾。
- 外观实现：`GrowthHeroSnake` 接收 `look` + `level`，使用多 stop 渐变、花纹 pattern、柔光 filter、drop-shadow、高光、头饰/身体/尾巴 SVG 配件、头饰微晃/身体漂浮/尾巴摆动/眨眼/转圈；`SnakeBoard` 使用同一 palette + 配件 emoji + `data-look-*`。首页、图鉴、衣橱、记忆翻翻乐、听音摘果、闯关、结算共用 `rewards.snakeWardrobe.equipped`。旧 `equipped` 字段保留兼容但 v3 页面用 `snakeWardrobe.equipped`。
- **小蛇衣橱** `/dressup`（别名 `/wardrobe`）：大预览、颜色/头饰/身体/尾巴四槽；已解锁点选立刻试穿草稿；未解锁显示 `Lv.X 解锁 · 还差 N 颗草莓` 并禁用；可「脱下」单个部位；「对比已保存 / 试穿中」并排；「转个圈」动画；「一键保存这套搭配」调用 `POST /api/snake/look`（只允许 `snakeWardrobe.owned` 内且槽位匹配，不扣草莓/星星）；底部还有 Lv.1/4/6/8 四组等级外观展示。
- 与 v2 **成长阶段**的关系：`STAGES` / `highestStageIndex` / 小窝演化仍是「学识称号」（按已掌握字数，不降级）；首页主视觉进度改为草莓等级 + 已装备外观。两者独立，同一题可同时触发，但庆祝分别按 `stageUp`/`snakeLevelUp` 展示（同时发生时先展示学识阶段并提示草莓等级；纯草莓升级显示专属 `snake-level-celebration` + 新解锁 chips）。

## 3. 闯关模式

- 入口：首页第四张模式卡 `open-challenge` → `/challenge?student=…`。6 关：草地热身 🌼 / 花园小径 🌷 / 小溪石桥 🌉 / 萤火虫林 ✨ / 云端小屋 ☁️ / 星空之巅 🌌（每关主题背景；均可由 `RewardSettings.challenge.levels` 改名称主题/首通奖励）。
- 每关 `challenge.questionCount` 默认 5；题目只从该学生 `progress.level>=1` 的已学知识果中选（没有新学词），每题独立随机 `listen / speak`（v4 旧 meaning/emoji/pinyin 已退役；见 docs/QUESTION-TYPES.md），并洗牌打乱。至少 1 个已学词才能出发；未学提示去学习。
- 答题：没有倒计时；答错显示温和提示、只禁用刚选过的错误项、可立即重试，**不失败**；答对进度 +1、蛇沿 5 个站点前进一格、出现 `🍓 +1` 飘字。每关结束按错误次数给 1–3 星（0 错=3★，1 错=2★，其余 1★；保留历史 bestStars）。
- 奖励 & 防刷：
  - 首次通关：`correctCount × starRules.correct + 该关 reward`（默认 5 + 3/3/4/4/5/5；草地首通 =8 草莓）；并写 `cleared:true, stars, bestStars, attempts`，解锁下一关。
  - 重玩：只发 `challenge.replayReward`（默认 **0**），不重复发首通；可刷新 star 评级但 best 只升不降。`attempts` 在 `POST /api/challenge/start` 每次 +1。
  - **不写 `/api/answer` 的 progress/records**：不改变 `level/dueAt/learnedAt/streak`、不影响今日新词额度/记忆曲线，也不发贴纸/学识阶段；只写 `rewards.strawberries/dailyStrawberries/challenge/log`（与旧星星镜像）。
  - API：`GET /api/challenge?studentId=` → 6 关解锁/进度/eligibleCount；`POST /api/challenge/start {studentId,levelId}` → 校验已学+上一关 cleared、attempts+1；`POST /api/challenge/complete {studentId,levelId,correctCount,mistakes,totalQuestions}` → 校验题量=设置值、正确数=题量、防跳关后结算。`correctCount=5` 等来自客户端的完成结果（与 v1/v2 答题 API 同信任级别）。
- 核心循环：答对得草莓 → 累计满 8/20/… 升 Lv.2/… → 解锁颜色/头饰/身体/尾巴 → 到衣橱试穿/保存 → 新造型去闯关 → 首次通关继续长草莓。E2E 已验证：4 次答对（7 草莓）→ 首页 Lv.1 7/8 → 再答对 1 题触发 Lv.1→2 全屏庆祝 → 衣橱保存蜜桃粉套 → 首页/棋盘/记忆/听音/闯关都同款 → 闯关 5 题 3★得 8 草莓到 16 → 解锁花园小径 → 后台 1/6 · 3★。

## 4. 自然日到期（记忆曲线）

- `gradeAnswer` 答对：`dueAt = dueAtAfterLocalDays(now, intervals[nextLevel-1], timeZone)`；即 **Asia/Shanghai 当天 00:00 起的第 N 个自然日**。
  - 例：12-22 20:15 答对 L1 → `2026-12-22T16:00:00.000Z`（12-23 00:00 上海），12-23 08:00 `isDue=true`；L2 → 12-24 00:00；L3（intervals[2]=4）→ 12-26 00:00。
- 答错仍 `lastSeenAt + wrongDelayMinutes`（默认精确 10 分钟），不被自然日化。
- 迁移 `migrateDueDatesToLocalDays`：仅对 `dueAt = lastSeenAt + intervals[level-1]×24h`（旧答对公式）的 progress 记录，改 `dayStart(lastSeenAt)+N 天`；答错的 10 分钟记录不动；写 `dueDayRevision='local-day-start-2026-12-22'`，二次调用返回 `{changed:false,migratedCount:0}`，幂等。
- 固定时钟回归测试使用合成的学习记录，校验次日到期及补弱规则。
- API `/api/overview` 的 `student.summary` 与 `/api/admin/overview.plans[id].counts` 均来自同一 `buildSession`，e2e/scheduler 固定时钟已断言上述数字。

## 5. 本地数据库、备份与安全隔离

- **唯一真实库** `server/data/db.json`；store 的 `dataFile` 可被 `XIAOSHE_DB` 覆盖（隔离 e2e 用 `/tmp`）。`/api/health` 带 `storage`；后台页脚 `admin-storage-info` 显示 `dataFileLabel`、最后保存时间、最近备份时间与备份数；`/api/admin/overview.storage` 有 `dataFile,dataFileLabel,backupsDir,backupsDirLabel,lastSavedAt,lastBackupAt,lastBackupFile,lastBackupReason,backupCount,backupRetention,isDefaultDataFile`。
- 自动备份 `server/data/backups/db-<ISO timestamp>.json`：
  - `createStore` 启动读取已有 db 时、**迁移前** `backupNow('startup')`；
  - `store.reset()` 前 `backupNow('reset')`；
  - 另有 `store.backupNow(reason)` 可手动；
  - 保留最近 20 份（`backupRetention`，可注入），老文件自动删；`.gitignore` 已忽略 `server/data/backups/`。
- 隔离：`tools/run-isolated-e2e.mjs` 每次 `mkdtemp` 临时 `XIAOSHE_DB=/tmp/.../db.json`、5192、`XIAOSHE_TTS_PREWARM=0`，启动再 `/api/health.storage` 确认非正式库；`pnpm test:e2e` / `test:audio` / `test:lookup` / `test:layout` / `verify` 都走它。所有 e2e/layout 脚本开头 `assertSafeE2eTarget` 拒绝 `storage.isDefaultDataFile===true`（即 5190 正式库）；直接 `E2E_BASE=http://127.0.0.1:5190 node tools/e2e...` 会先被拦住，不会 POST reset。脚本默认直接跑仍显示 5190，请用手册里的 pnpm 命令。
- 服务不运行时不要手动改 db；要备份直接 `store.backupNow()` 或停服复制。`server/data/db.json` 与备份都不入库。

## 6. 测试 / 验收（v3 完成时）

> 2026-12-23 新增「后台自动中文释义/例句」并改为新华字典主源后，单测为 **149**、e2e 为 **259**（lookup 由 18 扩为 29）、layout 仍 228；见 [XINHUA.md](XINHUA.md)、[LEXICON.md](LEXICON.md) 与 README。以下 138/248 为 v3 交付当时的数字记录。

- 单测 **138/138**（新增 `tests/v3-snake.test.mjs` 6、`tests/v3-api.test.mjs` 2、`tests/due-day.test.mjs` 3、`tests/storage-backup.test.mjs` 3、scheduler 固定时钟 +1；其余 123 原有保持）。
- e2e **248**：`e2e.mjs` 73 + `e2e-v2.mjs` 74 + `e2e-audio.mjs` 60 + `e2e-lookup.mjs` 18 + `e2e-v3.mjs` 23。全部过，Console/network 0。
- layout **228**：v1 80 + v2 86 + v3 62（1440×900/1024×768/820×1180/390×844 新首页/衣橱/闯关地图/答题/后台无横向溢出，按钮≥44px）。
- 关键新增断言：
  - 固定时钟 20:15 L1→12-23 00:00、L2/L3 递推、答错精确10分钟；gift 明天 08:00 due 5/review5、今晚 review≥4；API overview/plans 同值；
  - 旧 say 缓存不得命中 edge；全 98 条预热集成；`engine=edge-tts` 全程（之前）；
  -  challenge 首次 8 草莓、重玩 0、attempts、不写答题记录/进度/dueAt、解锁下一关；
  -  e2e-v3 全核心循环与外观同步（首页/棋盘/记忆/听音/闯关/结算/后台）；e2e-v2 增加结算草莓/衣橱对比/等级展示截图；layout-v3 62 项。
- 截图（`shots/` 共 **48** 张）：新增 `v3-level-up.png`、`v3-wardrobe.png`、`v3-wardrobe-compare.png`、`v3-wardrobe-levels.png`、`v3-challenge-map.png`、`v3-challenge-play.png`、`v3-challenge-complete.png`、`v3-admin-snake.png`、`v3-settlement.png`、`v3-home-strawberries.png`、`v3-layout-*.png`。
- 运行：`pnpm test`；`pnpm test:e2e`（自动隔离 5192 五脚本）；`pnpm test:layout`（三脚本）。不要直接对 5190 跑会 reset 的脚本。

## 7. 已知边界 / 风险

- 单机本地 JSON、无登录；任何同机进程可改 data/db（沿用原架构）。备份含全部本地学生数据，目录仅本机。
- 闯关答案在浏览器端生成/判定，服务端只验证完成数量与关卡解锁（与既有 `/api/answer` 信任模型一致）；若未来多人联网需要服务端题目会话。
- 旧 `buyCostume`/旧星星小铺接口已停用，旧 `ownedCostumes/equipped` 数据保留但新衣橱不消费旧装扮；v2 旧装扮不再有新购买。
- 草莓等级是激励，不是教育评估；学习效果仍以掌握进度/记忆曲线为准，闯关不改记忆曲线。
- 时间依赖机器/服务系统时钟与 `Asia/Shanghai` 时区设置；改时区后到期自然日按当前设置解释。
- 自动备份在每次启动都会新增一份（保留20），高频重启最多多占几 MB；无远程备份。
