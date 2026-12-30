# AGENTS.md — 小蛇学字

面向后续在本仓库工作的 agent / 开发者。先读本文件，再读 `README.md` 与 `docs/DESIGN.md`。

## 项目

- 目录：`xiaoshe-xuezi/`（只改这里；不要动 `default-workspace` 下其他项目）。
- 形态：Vite + React 19 + TypeScript 前端；Node 原生 `http` + JSON 原子持久化后端；纯 ESM 调度器。
- 产品：幼儿园小朋友的识字 + 英语单词学习游戏（v4.3 按参考图重做的盘卧 3D 小蛇 + v4.2 听音找字 / 看词读音 + 14 级衣橱 + 标准简体字形 + 慢而准 TTS），老师后台在 `/admin`。
- 生产入口：`server/index.mjs` 在 **127.0.0.1:5190** 同时托管 `dist/` 与 `/api/*`。
- 数据文件：`server/data/db.json`（运行时创建，已 gitignore）；上传头像在 `server/data/uploads/avatars/`（也 gitignore），db 只存 `/uploads/avatars/...` 相对 URL。**不要在服务运行时手工编辑它**。

## 本机运行

使用 Node.js 24 和 pnpm，先执行 `pnpm install --frozen-lockfile`、`pnpm setup:tts` 和 `pnpm setup:dict`，再执行 `pnpm build` 和 `pnpm start`。浏览器测试通过隔离脚本在 5192 上运行。

Chrome 路径：`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`。
CDP 测试/截图用临时 profile（`.e2e-profile/`），不要提交。

## 验收命令

只在隔离库上执行测试。禁止重置真实学习记录。

```bash
pnpm typecheck       # tsc --noEmit
pnpm build
pnpm test            # 167：v4.3 v43-snake3d 3 项 + speech-judge 7、tts-pronunciation 2（33汉字+21英文读音表）、unlock-eta 1；细分见 README
pnpm test:e2e        # 364 checks = v1 76 + v2 76 + 听读音频 60 + 自动注音/释义 29 + v3 29 + 新题型/语音 33 + v4.1 3D/14级/9字 24 + 字体 16 + v4.3 3D重制 21（自动隔离 5192）
pnpm test:audio      # 60 听读音频专项 e2e（隔离跑；不再 reset 5190）
pnpm test:speaking    # 33 新题型/语音容错专项 e2e：迟到final/仅interim/多alternatives/复数/低置信/network/超时（隔离）
pnpm test:v41      # 24 v4.1 专项：9 新字、14级/57件、ETA、3D/WebGL/2D 降级（隔离）
pnpm test:v43      # 21 v4.3 专项：744鳞片/40腹鳞/帧率/DPR/角度/57全量/新2D降级（隔离）
pnpm test:fonts    # 16 字体专项：门学习卡 computed PingFang SC / 700 / 无阴影字距、后台/衣橱/闯关
pnpm test:layout     # 229 checks = v1 81 + v2 86 + v3 62（自动隔离 5192）
pnpm verify          # 以上全部串行跑
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5190/
```

- `test:e2e` / `test:layout` 现在默认由 `tools/run-isolated-e2e.mjs` 在 5192 起 `/tmp` 临时 `XIAOSHE_DB`，绝不 reset 5190 正式库；脚本开头 `assertSafeE2eTarget` 拒绝正式 `isDefaultDataFile`。`pnpm verify` 同样走隔离。不要直接 `E2E_BASE=http://127.0.0.1:5190 node tools/e2e*.mjs`（会被门禁拦住；始终用 pnpm runner）。
- 当前基线：**167 单测 / 364 e2e / 229 layout**，全部通过；Console error 0；失败网络请求 0。v1 的 44 / 76 / 81、v2 等既有断言不能删弱，只能增加（题型从四选一改新题型属需求变更，已同步为新断言并增加专项）。旧 say 缓存不得被 edge 命中：先尝试 edge，失败才看 say 缓存；v4.2 `tts-cache-v3-clear-voice-slow-2026-12-25` 首次清旧 mp3+wav，edge key 还含 version/voice/rate/pitch/ttsText。
- 报告：`docs/e2e-report.json`、`docs/e2e-v2-report.json`、`docs/e2e-audio-report.json`、`docs/e2e-speaking-report.json`、`docs/e2e-v41-report.json`、`docs/e2e-v43-report.json`、`docs/e2e-fonts-report.json`、`docs/layout-report.json` 与 `docs/layout-v2-report.json`、`docs/e2e-v3-report.json`、`docs/layout-v3-report.json`；逐按钮声音对照在 `docs/AUDIO-MAP.md`。改 UI 后重新跑并更新 README 中的数字/截图。
- 截图由上面两条命令写入 `shots/`；不要手工 P 图。当前共 86 张（原 70 + v4.3 16）；v4.3 新图 `v43-3d-snake.png` / `v43-3d-three-quarter.png` / `v43-3d-side.png` / `v43-3d-back.png` / `v43-home-3d.png` / `v43-3d-accessories.png` / `v43-3d-level14.png` / `v43-wardrobe-level-series.png` / `v43-wardrobe-1024.png` / `v43-wardrobe-820.png` / `v43-wardrobe-390.png` / `v43-3d-2d-fallback.png` / `v43-14-colors.png` + `v43-accessories-{head,body,tail}.png`，详见 docs/V4.3-3D.md。
- 不要用 `--no-verify` 绕过门禁（当前没有 git hooks）。

## 目录速查

```
shared/scheduler.mjs    纯调度器（buildSession / gradeAnswer / dayKey / arrangeMixed）
shared/growth.ts        纯成长与奖励（14 级 57 件外观 / 解锁 ETA / 闯关 / STAGES / 每日 / RewardSummary）
server/seed.mjs         51 预置词（30 汉字 + 21 英文）+ 3 个演示孩子；9 字追加迁移 revision
server/tts.mjs          edge-tts 主引擎 → MP3；say/afconvert 离线兜底；缓存/health
server/prewarm.mjs      启动后后台预热 51 词+ 例句 + 常见引导句
server/vendor/edge-tts/ 固定 7.4.2 运行环境（pip --target）
server/pronounce.mjs    pinyin-pro / 本地 IPA / dictionaryapi 缓存（/api/lookup 的读音部分）
server/xinhua.mjs       新华字典中文释义主源：word/ci 解析+精选短义+30天 xinhua-cache
server/lexicon.mjs      释义/例句编排：中文 新华→本地→有道，英文 本地→有道；来源标注
server/seed.mjs         中文 meaning 引用 XINHUA_CURATED_MEANINGS（例句保留）
server/migrate.mjs      v1 db 自动补 rewards / avatarImage（version 仍 1，幂等）
server/store.mjs        JSON 原子事务（tmp -> fsync -> rename）
server/app.mjs          全部 API + 静态托管
server/index.mjs        5190 服务入口
src/pages/              HomePage / PlayPage / AdminPage / MemoryPage / ListenPage / CollectionPage / DressupPage(小蛇衣橱) / ChallengePage
src/components/         Brand / SoundToggle / VoiceToggle / GrowthHeroSnake(lazy 3D + SVG fallback) / Snake3D(Three/R3F) / GrowthWidgets / GuideBanner / StudentAvatar / SnakeBoard / LearnQuizModal / GrowthCelebration / Homecoming / PageStates
src/admin/              WordsTab / StudentsTab / AvatarUploadModal / PlanTab / CurveTab / RecordsTab / GrowthTab / SnakeTab / shared
src/lib/                router / audio / voiceLog / speechQueue / ttsAudioBackend / voiceGuide / guideController / minigames / speech / questions / speechJudge / game(reducer) / celebrate
src/styles.css          所有视觉与响应式（无外部字体/图片）
tests/                  scheduler / api / game / growth / minigames / growth-api / avatar-api / guide-controller / audio-controller / speech-queue / tts-api / tts-engine / pronunciation / lexicon / xinhua / knowledge-revision / due-day / storage-backup / v3-snake / v3-api / questions / speech-judge / unlock-eta / tts-pronunciation（node --test）
tests/fixtures/         avatar-test.png（320×240 本地头像 e2e 材料）、youdao-lexicon.json、xinhua-sample.json（离线词典 fixture）
tools/                  cdp.mjs / snake-driver.mjs / e2e.mjs / e2e-v2.mjs / e2e-v3.mjs / e2e-audio.mjs / e2e-lookup.mjs / e2e-speaking.mjs / e2e-v41.mjs / e2e-fonts.mjs / quiz-helpers.mjs / speech-mock.mjs / layout-check.mjs / layout-v2.mjs / layout-v3.mjs / run-isolated-e2e.mjs / e2e-isolation.mjs / setup-tts.sh / setup-dict.sh
docs/                   DESIGN.md / QUESTION-TYPES.md / V4.1-3D.md / V3-SNAKE.md / LEXICON.md / XINHUA.md / AUDIO-MAP.md / TYPOGRAPHY.md / TTS-PRONUNCIATION.md / e2e[-v2|-v3|-audio|-lookup|-speaking|-v41]-report.json / layout[-v2|-v3]-report.json
shots/                  86 张运行截图（原70 + v4.3 16）
```

## 硬约束（改代码前先看）

### 调度与数据

1. **调度器必须是纯的**：`shared/scheduler.mjs` 不读写文件、不调用 `Date.now()` 作为隐式参数（默认值只作 fallback）、不修改入参、给定相同 `now` + `rng` 结果确定。不要把 I/O 塞进它。
2. **唯一组卷入口**：首页任务概要、进入游戏、后台今日计划预览都必须走 `buildSession(studentId, ctx)`（server 里统一封装在 `buildPlan`）。不要在组件里自己随机选词。
3. **记录字段不可少**：`level`(0–6)、`dueAt`、`lastSeenAt`、`learnedAt`、`correctCount`、`wrongCount`、`streak`。
4. **打分规则不可悄悄改**：新词答对 L1、`dueAt=上海本地今天00:00+intervals[0]` 个自然日；答对升级（封顶）、`dueAt=本地今天00:00+intervals[level-1]`；答错降级（已学最低 L1、未学保持 L0）、`dueAt=+10min`（精确时刻，不自然日化）、`streak=0`；`learnedAt` 只在第一次答对时写入。改规则必须同步改 `tests/scheduler.test.mjs` 和 `docs/DESIGN.md`。
5. **同一天不重复灌新词**：`newQuota = dailyNew - count(level≥1 且 dayKey(learnedAt,tz)==today)`。补弱只能从 level≥1 选。
6. **总题数** ≤ 复习上限 + 新学额度；到期不足时补弱、到期优先、不重复 knowledgeId；题型/语言混排约束不可退化。
7. **时区**：`Asia/Shanghai` 默认，`dayKey` 用 `Intl` 指定时区，不能依赖服务器本地时区；`dueAt <= now` 恰好到期算到期。
8. **持久化**：所有管理写操作通过 `store.transact`；每次写盘原子化（临时文件 + fsync + rename）。删除词/学生要级联清理对应 progress（记录保留文字快照或删除，按现有实现）。
9. **服务端字段校验**：新增字段必须同时改 `server/app.mjs` 的校验、`server/seed.mjs`、`src/types.ts`、管理表单、API tests。
10. **成长不可回退**：`rewards.highestStageIndex` 只取历史最大；调高阈值、删除知识果、贴纸减少都不能降级。成长阈值是 `[0,5,15,25,35]`，阶段按已掌握数（第一次答对，level≥1）计算，不是按星星或等级总和。
11. **奖励只走 `shared/growth.ts`**：星星、每日目标、7 天贴纸历、连对、彩虹、登录惊喜、装扮、图鉴全部是纯函数；`/api/answer` 的事务里统一计算 `rewardSummary` 并写回 `student.rewards`。所有读接口对日数据用 `normalizeDaily` 归一。每日/7天**断签不清零**；登录惊喜 `surpriseForDay` 固定轮转，不能换成随机。
12. **v1 数据兼容**：不要 bump `db.version`（v1 API 测试断言 `version===1`）。新字段放 `rewards`、`avatarImage:null`、`settings.rewards`；`server/migrate.mjs` 启动时幂等补齐，已存在 rewards 不重复发欢迎星。`student.avatar` emoji 永远保留作照片加载失败的 fallback。
13. **头像只在本机**：前端用 canvas 居中裁 1:1、缩到 256×256、导出 JPEG；只允许 JPG/PNG/WebP、原图 ≤5MB，损坏/格式不符/超限给中文错误。后端只认 `data:image/(jpeg|png|webp);base64,...`，sniff 文件签名，文件写到 `server/data/uploads/avatars/`，db 只存相对 URL；不得外链/第三方。删除或覆盖旧头像要清理旧文件，绝不删除 emoji。
14. **语音/音效**：WebAudio 音效全部合成，`playSound` 有 28ms 节流；`installUiClickSounds` 挂在 App，后台 `.admin-app` 内不加音效。语音引导默认开、独立 localStorage `xiaoshe.xuezi.voiceGuide.v1`（`'0'` 关），静音 key 仍 `xiaoshe.xuezi.muted.v1`。**所有朗读（自动读词、手动词、例句、听音摘果、引导）只能经 `src/lib/speech.ts` → `speechQueue` → `ttsAudioBackend`**；主路径是 edge-tts（`/api/tts?kind=…` 的 MP3，`x-tts-engine: edge-tts`）→ `Audio.play()`；edge 15s 超时/失败时服务端回退本机 say/afconvert WAV；`speechSynthesis` 仅在二者都失败且 getVoices 非空时最后回退，不要在组件或 `voiceGuide` 里直接 `speechSynthesis.speak()`。队列每次先 cancel → 等 140ms → backend.speak，Audio 的 onStart 后兜底（启动前 20s；播放 2.5–15s），onended 接下句；优先级 guide 1 < auto 2 < manual 3；手动词/例句不检查语音引导开关，`guide` 的 cancel 只能 `cancelKind('guide')`，绝不能取消手动读词或例句。autoplay 被拒记 blocked 等下一次手势重试。每个 `speak()` 必须带 `kind/source/key`，`lang` 取词或例句所属语言（汉字 zh-CN / 英文 en-US），并写入统一 `window.__VOICE_LOG__`；真实播放由 `window.__AUDIO_PLAY_LOG__`（playing/ended/blocked/cancelled、engine=edge-tts|say、url/bytes/duration/currentTime）证明。改语音必须保留 `window.__XIAOSHE_VOICE__.snapshot()`、`window.__AUDIO_LOG__`、`window.__VOICE_LOG__`、`window.__AUDIO_PLAY_LOG__` 探针。后台自动注音走 `/api/lookup`；未知英文外发只发单词并写 `server/data/ipa-cache.json`。edge-tts 在线会发送待朗读文字；vendor 在 `server/vendor/edge-tts`，重装 `pnpm setup:tts`。
15. **听读按钮审计（v4）**：儿童端新增/改名任何带「听/喇叭/读」含义的可点元素前，先更新 `docs/AUDIO-MAP.md` 的按钮→应播 text/lang/开关语义表，并加 `tools/e2e-audio.mjs` / `e2e-speaking.mjs` 断言（用 `__VOICE_LOG__` 的真实 `text/lang`，不能只断言按钮存在）。**listen 题**：自动读目标词（`learn:auto-listen`, kind=listen, source=auto），`quiz-speak` 手动重读，`guide-replay` 读目标词（`quiz:replay-listen`），`guide-text` 只说听音提示，四个 `.quiz-option` 均为文字且无词形/拼音/emoji 视觉。**speak 题**：只显示 `speak-word` 词文字 + `speak-mic`；**绝不自动读目标词、没有 `quiz-speak`/`guide-replay`/`quiz-option`/拼音/释义/例句**，`guide-text` 只能“看这个词，大声读出来”。speak 失败 1 次后才出现手动 `speak-hear-word`（读目标词 kind=word），`speak-teacher-confirm` 是老师显式降级；老师确认记录 `speechFallback:'teacher-confirmed'`。`guide-hint`「听提示」仍是唯一重播引导句（`replayGuide()`）。学习卡 `learn-word`/`word-replay`/`example-speak`（必须读 `knowledge.example`）语义不变；`mic-button` 只是学习卡非判定跟读，`read-ok` 不朗读；`sound-toggle` 是总静音，`voice-toggle` 只关引导句。

16. **v3 草莓 / 等级 / 衣橱 / 闯关**（细则见 `docs/V3-SNAKE.md`）：`strawberries` 累计只增不减；`dailyStrawberries` 换日归 0；旧 `stars` 是等值历史镜像，**不再作为货币**，旧 `/api/rewards/costume` 410，换装只走 `POST /api/snake/look`（校验 owned、不扣草莓）。默认 `snakeLevels [0,8,20,36,56,80,110,200,320,480,700,1000,1400,1900]`（14 级，v4.1）；44→Lv.4/56/差12；升级只并入 `snakeWardrobe.owned` 不清空；`snakeWardrobe.equipped{color,head,body,tail}` 必须传给首页 `GrowthHeroSnake`、`SnakeBoard`、记忆/听音侧栏、闯关、结算、衣橱、后台预览。闯关 6 关×5 题只取已学，不写 progress/records/dueAt，不影响记忆曲线；首通=对题×correct + `challenge.levels[id].reward`，重玩默认 `challenge.replayReward=0`，`attempts` 在 start +1。`dueAt` 答对=上海本地今天 00:00 + N 自然日（`dueAtAfterLocalDays`），答错还是精确 10 分钟；迁移靠 `dueDayRevision` 幂等。自动备份 `server/data/backups/` 保留 20 份（startup/reset 前，含迁移），`store.storageInfo()` 在 `/api/health.storage` 与后台页脚显示。

17. **后台词库自动释义/例句**（细则见 `docs/LEXICON.md`、`docs/XINHUA.md`）：在 `/api/lookup` 的旧 `phonetic/source` 外新增 `meaning/example/exampleTranslation?/lexiconOk/sources/meaningSource/exampleSource/xinhuaEntryWord?/xinhuaEntryKind?`。`source` 仍表示读音来源，不要改旧字段。**中文 meaning 主源=新华字典**（`server/xinhua.mjs`，`server/data/xinhua-dict/{word,ci}.json` 由 `pnpm setup:dict`/`tools/setup-dict.sh` 安装，gitignore，实测重启持久）→ 本地精选 → 有道；英文 local → 有道（不查新华）。word.json 单字、ci.json 多字；ci 缺苹果则从「苹」词条［苹果］抽，标 xinhuaEntryKind=char-in-word；精选 26 个幼儿版短义在 `XINHUA_CURATED_MEANINGS`，其余通用解析过滤古代/姓/地名/器皿/文言、去～。中文例句：新华高置信句（极少）→本地精选→有道，`exampleSource` 分别标 xinhua-dict/local-lexicon/youdao；本批 seed 沿用原例句。成功缓存 `server/data/xinhua-cache.json` 30 天，`lexicon-cache.json` 升 version 3（成功30天/失败5分钟）。缺新华数据只返回 unavailable 并照常回退，不阻塞。WordEditor 520ms 一次性填四项，手改字段按字段单独保护（清空则解除），`lookup-again` 只补未手改；改词/切类型清旧 phonetic/meaning/example；`exampleTranslation` 只提示不写入 Knowledge。测试 fixture `tests/fixtures/xinhua-sample.json` + `youdao-lexicon.json` 不解外网。改中文释义/选义必须同步 `tests/xinhua.test.mjs`、`docs/XINHUA.md`，仅使用临时演示数据验证回填。

18. **新题型 v4（细见 `docs/QUESTION-TYPES.md`）**：`QUESTION_TYPES=only listen|speak`；`buildSession` 每题独立 `rng()<0.5 ? listen : speak`（旧 meaning/emoji/pinyin 只留后台历史标签/旧 API 兼容，不再新出题）；`buildQuestion` 旧 type 按 listen；选择/到期/新学/补弱/奖励/记录规则不变。listen 的 choices 必须同类型文字/唯一/打乱，中文优先避开无声调同音；listen 无 displayWord/displayPhonetic/displayEmoji 视觉。speak 的 `displayWord` 是唯一词文字，`choices=[]`、无拼音/释义/例句，`speakText/speechLang` 只给 TTS/判定用；答案/提示/引导不得泄漏目标。`judgeSpokenAnswer`（v4.2 新规则以第20条为准）：中文先包含汉字，否则无调拼音连续音节子序列；…`describeSpeechError` 中文错误码/timeout。`SpeakPrompt` 只在用户点下麦克风后启动 SpeechRecognition，设置 `lang=question.speechLang`，处理 interim/final＋650ms settle、开口前15s/开口后静默3.5–4s timeout/no-speech/not-allowed/audio-capture/network/unsupported；失败一次后显示可选 `speak-hear-word`，错了不 `/api/answer`；只有 ASR 通过（或无支持/权限问题/错误的明确老师确认）才提交 correct:true；`speechFallback:'teacher-confirmed'` 记录并由后台标签显示。`buildListenRound` 永久 `displayMode:word`，无 emoji 选项；MemoryPage 不变。改新题型必须同步 `tests/questions.test.mjs`、`tests/speech-judge.test.mjs`、`e2e-speaking.mjs`、`e2e-audio.mjs` 的语音边界并查看 `docs/QUESTION-TYPES.md`。

19. **v4.1 14 级 / ETA / 3D（细见 `docs/V4.1-3D.md`）**：`DEFAULT_SNAKE_LEVELS` 14 档；Lv.9–14 新 24 件（总数 57）。**只升不降**：更改阈值/升级永远只并集 `snakeWardrobe.owned`，`equipped/highestStageIndex/草莓/星星/progress/records` 不动。旧默认 8 档仅由 `migrateSnakeLevelPlan` 幂等升到 14 档，自定义阈值不覆盖；`validateRewardSettings` 接受 8–24 个递增阈值。`getRecentStrawberryPace` 用最近 7 个自然日的活跃日平均草莓（包括今天已得）；无历史用每日小目标；`estimateSnakeUnlockEta` 给每个 locked `wardrobe-item__eta` 和 `wardrobe-next-eta` 输出“约 N 天后”。**3D**：`Snake3D.tsx` 用 three@0.188 + @react-three/fiber@9.8.2 程序化几何；主 `<GrowthHeroSnake>` 首帧一定是 2D SVG，动态 import 后再替成 Canvas；WebGL 不支持 / import 失败 / context lost / `PerfGuard` 慢帧（75 帧平均 >85ms）必须回退 2D SVG，绝不白屏。14 级 showcase 用 `forceSvg` 避免大量 context；每页通常 1 个 canvas、Dressup 对比最多 3。改 3D 必须跑 `e2e-v41.mjs` + `e2e-v43.mjs`（含 `WEBGL_lose_context`、getContext(webgl)=null 降级、744/40 结构、fps/DPR、57 全量可点）并更新 `docs/V4.3-3D.md`。**9 字**：`HANZI_EXPANSION_REVISION` 只追加 六 七 牛 四 五 八 果 山 大、幂等、不改旧词/进度/记录；`HANZI_DATASET_REVISION` 不变（避免旧破坏性迁移重跑）。

20. **v4.2 字形 / 语音识别 / 朗读（细见 `docs/TYPOGRAPHY.md`、`docs/QUESTION-TYPES.md`、`docs/TTS-PRONUNCIATION.md`）**：全站两个字体变量只能是 `PingFang SC` 开头，**禁用** Yuanti SC / Hiragino Maru Gothic ProN / Arial Rounded MT Bold（日文字形会封口「门」）；学习大字/拼音/选项/后台词条 font-weight 600–700、letter-spacing normal、text-shadow none、无旋转/斜切。改字号/字体必须跑 `pnpm test:fonts` + layout。SpeakPrompt：`continuous=true`、`interimResults=true`、`maxAlternatives=5`；累积本轮所有 final/interim alternatives；**first final 后 650ms settle / onend 后 650ms settle 才判**；开口前 15s timeout，speechstart/onresult 清，sendevent 后 3.5–4s 静默 timeout；只有 interim 正确也通过；中文近音只在整音节同序（zh/z、ch/c、sh/s、in/ing、en/eng、ang/an），英文接受规则词形 + 长度≥4 Levenshtein≤1，`otherWords` 里别的词词形不得被宽容撞中；confidence 0<conf<0.4 的宽容匹配不通过。LearnQuizModal 跟读 mic 同累积、非判定。TTS：word/listen 用 XiaoxiaoNeural/JennyNeural、rate -29%、pitch +0Hz；example -15%/+0Hz；guide 只留 Xiaoyi/Ana -6%/+8Hz；`server/pronunciation.mjs` 33 汉字+21英文审校表，**长→常、分→芬** 同音同调 override（只发 ttsText，不改显示）；TTS_CACHE_VERSION v3 清旧 cache；prewarm 122/122 edge，say=0。新加或重命名词必须跑 `tests/tts-pronunciation.test.mjs`。真实麦克风/真机试听仍需人工。

21. **v4.3 3D 主视觉按参考图重制（细见 `docs/V4.3-3D.md`）**：**绝不把参考图作为贴图/材质/背景**。当前 `Snake3D.tsx`：20 控点盘卧 S、`TubeGeometry(190×28)` + radius law、5539 顶点；744 个超椭圆立体鳞片（62×12，单个 InstancedMesh）+ 连续 `BellyStrip` 128×12 + 40 横腹鳞；`bodyFrame` 以 `FRONT_VIEW=(0,-.42,1)` 定肚皮方向；头 scale [1.09,.91,.99]、`Eye` scale .9 + CanvasTexture 256 金琥珀虹膜/大瞳孔 + 上眼睑，笑嘴 ShapeGeometry/粉舌/.037×.105 尖牙；头顶两卷须/侧卷/藤上红莓/暖金 bokeh + 接触阴影。mint palette 改亮绿 `#7fd049`（light `#d3f78c`, dark `#3f8f2a`, belly `#f4dea2`）。配件：Band t 必须按新颈（scarf .953/.974, harness .895/.945, vest .88+i*.015, sash .86…96）; crystal-plates 用 curve frame；TailDecor 整体 scale1.36。不要回退到旧的 41 球段/S 形/薄荷青。`window.__SNAKE3D_STATS__` 每 30 帧写实测（fps/drawCalls/triangles/scaleInstances/bellyPlates/bodyVertices/dpr），`PerfGuard` 75帧>85ms 仍回退；`dpr=[1,1.5]`。2D fallback 用 `hero-snake--v43`（v3 时旧 `hero-snake--stage-*` 隐藏）；forceSvg 14级仍 2D；无WebGL/contextlost 必须显示新画风。Wardrobe ≤1010px 的 `.wardrobe-preview` 必须 `width:100%`（否则 grid shrink-to-fit 会 0 宽）。新 e2e：`e2e-v43.mjs`（21 checks）覆盖结构与 fps/DPR/3/4/侧/背/57 全量点击/1024/820/390/2D；单测 `tests/v43-snake3d.test.mjs` 3 项。保持 167单测/364e2e/229layout。

### 儿童端体验

1. **不排名、不扣分、不倒计时、不 game over**；撞墙/自撞只给温和提示并停住/重置。星星/鼓励只来自完成。
2. 小蛇逐格走，**不能直接反向**；方向键/WASD/屏幕按钮（≥44×44）/滑动都要保留。滑动用 `SnakeBoard` 的 pointer 事件。
3. 新学流程：知识卡（大字、拼音/音标、释义、例句、emoji；自动 TTS；「我读好啦」）→ **随机 listen/speak 题** → 答对后点「啊呜吃掉」→ 蛇身 +1、饱食度 +1。新学听音答错留在弹窗温和重试（不移动队列）；speak 读错只显示「再读一次」不写错答、不移动队列。
4. 复习流程：直接随机 **listen/speak 题**（listen 自动读目标词；speak 不自动读）；listen 答错 → 提示 → 自动/手动移到队尾 → 下一颗先考别的，答对才吃。speak 读错 → 本地重试，不提交错答、不排到队尾；只有 ASR 通过（或老师确认）才提交 correct:true。
5. **答案不在 UI 之外泄漏给用户**（`window.__XIAOSHE__.snapshot()` 仅自动化测试读取，只读）。不要把正确答案写进题干或未经选项打乱的 DOM 文本。
6. **语音判定（v4）**：listen 必须选对文字选项；speak 必须 `judgeSpokenAnswer` 通过，或由**老师点明确的「老师确认读对」**才提交 correct:true，不允许静默通过。ASR 不支持/被拒/audio-capture/network/no-speech/超时都给中文说明 + 可重试 + 老师确认降级；有 `speechFallback` 记录。旧 v1 的「我读好啦」仅学习卡继续，不是通过条件。真实麦克风 headless 无法验证，e2e 用 `tools/speech-mock.mjs` 注入 SpeechRecognition（start/lang/interim/final/error），判定仍走真实纯函数与 UI；真实 Chrome 权限/识别质量要人工手测。
7. **静音**持久化到 `localStorage` key `xiaoshe.xuezi.muted.v1`，并作用于 TTS 与音效。
8. 只用本地 SVG/CSS/emoji/WebAudio，**禁止外部图片/字体/音频/CDN**。新插图保持粉彩/圆角/圆润的风格。
9. 所有触控按钮 >=44px。1024–1440 宽与 820×1180 平板竖屏不能有页面级横向滚动；后台表格在 ≥820px 不横向藏操作列（`layout-check` 有断言）。
10. **按钮出声**：儿童端任何 button / 链接 / role=button 的点击都应有轻短音效（全局 `installUiClickSounds` 的 document 冒泡 + 80ms UI gate；React 处理器里的显式音效会先记 lastSoundAt，避免叠音）。后台 `.admin-app` 内静音。按下要有轻微视觉反馈（`:active`）。
11. **语音引导可见可重听**：每个关键步骤用 `<GuideBanner guideKey=… text=… />` 同时展示文字 + 自动播报 + 「听提示」；有当前词/题干时另传 `replay` 显示「再听一次」。文案 ≤25 字左右、中文短句。不要每点一次按钮就重播整段；步骤变化由 guideKey 去重。不要移除 `__XIAOSHE_VOICE__.snapshot()` / `__VOICE_LOG__` / `__AUDIO_LOG__` / `__AUDIO_PLAY_LOG__` 探针。

### UI / 测试契约

`tools/e2e.mjs` 与 `tools/layout-check.mjs` 依赖以下 testid / 属性，**改结构或改文案时同步改测试**：

- 首页：`[data-testid="start-learning"]`、`[data-testid="student-s_doudou"]`、`student-s_tangtang`、`student-s_xiaoman`、`.kid-card`、`.launch-card`、`a.teacher-link`
- 游戏：`[data-testid="start-snake"]`、`snake-board`、`snake-head`、`fruit`、`dir-up/down/left/right`、`board-paused`、`game-toast`、`.dpad__button`、`.board`；全局只读 `window.__XIAOSHE__.snapshot()`（字段见 PlayPage effect）
- 弹窗：`learn-quiz-modal` 带 `data-phase="learn|quiz"` 与 **`data-question-type="listen|speak"`**；`read-ok`、`mic-button`；**listen 才有** `.quiz-option`（`data-correct`/`data-option-label`/`.quiz-option__text`）、`quiz-feedback`、`quiz-speak`；**speak 的** `speak-prompt`（`data-state=idle|listening|wrong|error|passed`、`data-problem`）、`speak-word`、`speak-instruction`、`speak-mic`、`speak-listening`、`speak-feedback`、`speak-heard`、`speak-state-label`、`speak-hear-word`（失败一次后）、`speak-teacher-confirm`、`speak-teacher-fallback`；`consume-fruit`、`requeue-now`、`quiz-correct`、`answer-rewards`、`.settle-*` 共用。`challenge-question-N` 也有 `data-question-type`；listener `challenge-listen` / `challenge-option-N`，speaker 用同一 `SpeakPrompt`。
- 结算：`homecoming-walk`、`homecoming-sleep`、`settle-card`、`settle-again`、`settle-home`
- 后台：`admin-tab-words|students|plan|curve|records`、`add-word`、`word-form`、`word-input`、`word-phonetic`、`word-meaning`、`word-example`、`word-category`、`word-emoji`、`word-type-hanzi|english`、`difficulty-1|2|3`、`save-word`、`plan-student-s_*`、`.plan-row`、`interval-0..5`、`save-intervals`、`.curve-status-dot`、`reset-demo-data`、`confirm-reset-demo`、`admin-toast`、`admin-student-s_*`、`student-card` 等。
- **v2 品牌/成长**：`growth-card`、`growth-meter`、`home-stage-name`、`home-stars`、`home-streak`、`home-nest-scene`（`data-stage`、`data-item-id`）、`daily-goal-progress`、`seven-stamps`、`seven-stamp-0..6`、`daily-surprise`、`open-collection`、`open-dressup`、`open-snake`、`open-memory`、`open-listen`、`pat-snake`、`stage-celebration`、`celebration-close`。
- **v2 新玩法 / 图鉴**：`sticker-album`、`album-summary`、`.album-sticker[data-owned][data-type][data-category]`、`album-type-all|hanzi|english`、`album-category-all`、`memory-card-N`（`data-pair-id`、`data-kind`）、`memory-complete`、`memory-to-listen`、`listen-option-N`（`data-correct`、`data-knowledge-id`）、`listen-complete`。只读调试器：`window.__XIAOSHE_MEMORY__.snapshot()` 与 `window.__XIAOSHE_LISTEN__.snapshot()`；`window.__XIAOSHE__.snapshot()` 新增 `isRainbow/stageIndex/stageName/stars/equipped/hintUsed`。v2 旧星星装扮的 `costume-*/dressup-preview/装扮间/星店` testid 与文案已在 v3 退役，旧星星小铺 API 返回 410。
- **v2 头像**：`avatar-upload-{studentId}`、`avatar-reset-{studentId}`、`avatar-upload-modal`、`avatar-file-input`、`avatar-dropzone`、`avatar-cropped-preview`、`avatar-save`、`avatar-reset`、`avatar-error`；`cdp.setFileInput(selector, pathOrPaths)` 是真实 `DOM.setFileInputFiles`。接口 `POST/DELETE /api/admin/students/:id/avatar`。
- **v2 语音 / 音效**：`voice-toggle`、`guide-banner`（`data-guide-key`）、`guide-text`、`guide-replay`（只有当前上下文有 replay 才渲染）、`guide-hint`（听提示，重播引导句）；`__VOICE_LOG__`、`__XIAOSHE_VOICE__.snapshot()`、`__AUDIO_LOG__`、**`__AUDIO_PLAY_LOG__`**（真实 playing/ended、engine=edge-tts|say、bytes/duration/currentTime）。语音开关键 `xiaoshe.xuezi.voiceGuide.v1`。
- **v2 后台**：`admin-tab-growth`、`growth-student-{id}`、`growth-threshold-0..4`、`growth-daily-goal`、`growth-star-correct|read|dailyGoal|sevenDayBonus|rainbow|combo|login`、`growth-save-settings`、`growth-log`。
- **v4.1 3D/ETA/14级**：`.hero-art[data-snake-3d="three-r3f"]`（3D 已加载；否则 2D SVG `.hero-art`）、`data-spin`、`data-look-color/head/body/tail`；`wardrobe-item__eta[data-days][data-basis]`、`wardrobe-next-eta`、`wardrobe-level-1..14`（14 级缩略图全为 SVG）、`wardrobe-eta-note`；`snake-threshold-0..13`（默认14个）。
- **v3 草莓 / 衣橱 / 闯关 / 后台**：`strawberry-hero`、`home-strawberries`、`home-daily-strawberries`、`snake-level`、`snake-progress`、`open-wardrobe`、`open-challenge`、`wardrobe-preview`（data-look-color/head/body/tail）、`wardrobe-item-{id}`（data-unlocked/data-equipped）、`wardrobe-save`、`wardrobe-compare-toggle/compare`、`wardrobe-twirl`、`wardrobe-remove-{slot}`、`wardrobe-level-1..14`、`challenge-map`、`challenge-level-{id}`、`challenge-start-{id}`、`challenge-screen`、`challenge-question-N`、`challenge-option-N`、`challenge-progress`、`challenge-complete/stars/reward`、`snake-level-celebration`、`snake-level-unlocks`、`settle-strawberries`、`settle-strawberry-pop`、`game-strawberries`、`game-snake-level`、`memory-snake-look`、`listen-snake-look`、`admin?tab=snake` / `snake-admin-tab` / `snake-admin-student-{id}` / `snake-save-settings` / `snake-threshold-N` / `snake-question-count` / `snake-replay-reward` / `snake-challenge-reward-N`。
- **后台自动释义/例句**：`word-input`、`word-phonetic`、`word-meaning`、`word-example`、`phonetic-status`（`data-state=idle|loading|ready|error`）、`lookup-again`、`example-translation`；e2e 用 `e2e-lookup-autofill.png` / `e2e-lookup-english-autofill.png` 展示自动四项。`meaningSource/exampleSource/sources` 是解析来源；`lexiconOk` 才是词典成功标志。手改字段保护只能用真实 input 事件触发 onChange，再用 `lookup-again` 验证；不要绕过 UI 改状态。

改完 UI 必须：

1. `pnpm typecheck && pnpm build`
2. `pnpm test`
3. `pnpm test:e2e`（自动在 5192 的临时库跑，不用 5190 在线、不会 reset 真实数据）
4. `pnpm test:layout`
5. 若改文案/布局/响应式，人工/截图检查图片不被裁切；更新 README 截图列表与测试数字。

### e2e 说明

- 驱动在 `tools/cdp.mjs`：启动本机 Chrome headless、CDP `Runtime.evaluate`、DOM click、`fill` 用 native setter + input 事件（React controlled input 可触发 onChange）。
- `tools/snake-driver.mjs` 每步重新读取只读快照，用 BFS 找安全路线，再点**真实 DOM 方向按钮**；不修改游戏状态。
- `waitFor` 里表达式返回 DOM 节点会导致 “Object reference chain is too long”；必须 `Boolean(...)` 或返回原始值。
- e2e 中「错选重试后旧错误选项是否还在」不能作为硬断言：重试会重新随机生成选项，干扰项可能换掉；断言「正确项仍可点 / 旧选项若还在则被禁用」。
- e2e 用 reset 开始，结束时也 reset；`layout-check` 同样重置。不要假设运行前数据是干净的。
- 失败时会保存 `shots/debug-e2e-failure.png` / `shots/debug-layout-failure.png` 并自动重置数据；交卷前删掉 debug 图。新增的 `e2e-speaking.mjs` 失败写 `shots/debug-e2e-speaking-failure.png`（已清理；交卷前也要清）。
- **v4 ASR mock**：`tools/speech-mock.mjs` 的 `installSpeechMock(cdp)` 通过 `Page.addScriptToEvaluateOnNewDocument` 注入 `SpeechRecognition` 假类；`queueSpeech` 兼容 `{final}`、`{interim, final, finalDelay}`、`{error}`，新增 `{alternatives:[{transcript,confidence}], isFinal}`、`{steps:[{after, speechstart|speechend|end|isFinal|interim|final|full alternatives...}]}`（可模拟错 final→延迟对 final、只有 interim+onend、多 alternatives、开口前长等待/开口后静默）。`tools/quiz-helpers.mjs` 的 `answerModalCorrect` 按 `data-question-type` 分支：listen 点正确选项，speak 把目标词排给 mock 再点 `speak-mic`。**mock 不代替 UI，也不跳过判定/提交**；真实麦克风无法 headless 验证。
- v2 失败还会留下 `shots/debug-e2e-v2-failure.png` / `shots/debug-layout-v2-failure.png`；v3 失败会留下 `shots/debug-e2e-v3-failure.png` / `shots/debug-layout-v3-failure.png`；v2/v3 e2e 依赖语音/音效探针，不依赖真实发声。cdp `evaluate` 的 `.click()` 会触发 `click` 事件，足以让语音解锁（pointerdown 不是唯一入口）。

## 常见改动指引

- **加一个题型**：先读 `docs/QUESTION-TYPES.md`。同步 `shared/scheduler.mjs` 的 `QUESTION_TYPES`、`server/app.mjs` 的 `QUESTION_TYPES`、`src/types.ts` 的 `QuestionType`/`QUESTION_TYPE_LABEL`、`src/lib/questions.ts` 的 `buildQuestion`、`LearnQuizModal`/`ChallengePage` 渲染、questions 单测 + e2e（含新题型通过路径与错题）。v4 目前只有 `listen`/`speak` 两个题；旧 `meaning/emoji/pinyin` 保留只为历史记录标签/旧 API 兼容。
- **加一个后台字段**：`server/app.mjs` 校验 → `server/seed.mjs` → `src/types.ts` → 对应 tab 表单 → `tests/api.test.mjs` → e2e 如需。
- **改间隔默认值**：不要直接改测试里的期望数而不解释；默认 `[1,2,4,7,15,30]` 是需求，seed 和说明也要同步。
- **新增演示词**：e2e 期望预置 42（21 新汉字+21 英文）；改 seed 数量要同步 README 与 API/e2e 断言。
- **导出/备份**：v1 无；不要贸然把 `db.json` 提交进 git。

## 已知坑

- Chrome headless 需要 `--no-sandbox`；CDP 测试用 `.e2e-profile/<pid>-<ts>`，不要复用上次 profile。
- `server/data/db.json` 是运行时数据；`server/index.mjs` 启动时若无文件会 seed，当前时间决定 due 时间（seed 用 `Date.now()`）。
- 修改 `dist` 后不必重启 Node（每个请求读文件）；修改 `server/*.mjs` 必须重启 5190 进程。
- 手机宽度下后台表格是内部横向滚动（min-width 680 左右），文档页面本身不横滚；`layout-check` 只对宽度 ≥820 断言表格内部不滚动，390 只断言页面不溢出。
- 不要给 `LearnQuizModal` 的错选重试定时器留竞争：快速重新作答时要清掉上一拍的 retry timer（已修）；改这一块务必跑 e2e 的错选重试断言。
- 页面 Console 的 warning 不算 error，但新增 `console.error` 会被 e2e 抓到；不要留下 `console.log` 调试。

## 提交与交卷

- 提交前缀：`feat:` / `fix:` / `test:` / `docs:` / `chore:`。不把 `shots/` 里 debug 图、`.e2e-profile`、`server/data/db.json` 提交。
- 交卷报告至少包含：目录/技术栈、功能清单、调度规则、测试数字、截图路径、URL、已知边界/风险、下一步建议。
- 交付时保持 **http://127.0.0.1:5190** 在线且 `/api/health` 200；不要重置实际用户数据。
