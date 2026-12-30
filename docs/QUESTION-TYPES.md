# 新题型 v4：只听音找字/词 (listen) vs 看词读音 (speak)

> 2026-12-23 · 彻底退役了 meaning（选意思）/ emoji（看图选词）/ pinyin（选拼音）三类题目；经典小蛇、闯关和 ListenPage 的题目全部改为这两类中的随机一种。学习卡（教学步骤）仍是独立的“先听一听、再读一读、看释义/例句”，不在这两题之内。

## 1. 规则一览

| | A · listen 听音找字/词 | B · speak 看词读音 |
|---|---|---|
| 孩子看到 | **只有读音**。一个“听一听”按钮（可点「再听一遍」/引导条重听），无词形、无拼音/音标、无释义、无例句、无 emoji/图片 | **只有词文字**（大字）+ 麦克风按钮；无句子、无拼音/音标、无释义、无例句、无 emoji |
| 孩子做 | 从 4 个**文字选项**中选匹配的字/词 | 点麦克风读出来；本地 ASR 判定准确才通过 |
| 选项 | 正确项 + 3 个**同类型**干扰项；选项全部是文字（中文题汉字、英文题英文单词）；打乱；同语言内优先避开同音字/词（用无声调拼音比较，见 §3） | 无选项 |
| 答错/读错 | 温和提示，可重试；不结束、不倒计时。复习题选错老逻辑：记录一次错答 → 排到当次队尾（记忆曲线仍按原规则降级）；新学题可在同一题继续选 | 显示「再读一次」，不通过、不扣饱食度、**不调用 `/api/answer` 写错答**；可一直重试。失败 1 次后才显示可点的「听正确读音（可选）」一次，不会自动播；提示后仍必须重新读对 |
| 通过 | 经原 `POST /api/answer` 正确答题，计入正常记忆/掌握/草莓/连胜 | 经原 `POST /api/answer` correct:true / questionType:`speak`，计入正常奖励/掌握；闯关走原来的完成算式 |
| 语音引导 | 只提示「听一听，选出你听到的单词/汉字」；可重听的是**目标读音**，不是引导句；无文本提示泄露 | **只说「看这个词，大声读出来」**；没有读目标词的自动 TTS，也没有「再听一次」/喇叭按钮，`GuideBanner.replay=null` |
| 提示 | 原“小蜜蜂提示”只给学习方法，不含答案/首字母/拼音/例句 | 失败一次后才出现「听正确读音（可选）」；点击是手动 `speak(question.speakText, … key='speak:hint-word')`，不自动通过 |

**随机**：`buildSession` 仍按到期/弱项/每日新词额度的原调度选词；每个 plan item 用同一个注入的 `rng` 独立 `rng() < 0.5 ? 'listen' : 'speak'`（`questionTypesFor('hanzi')`/`questionTypesFor('english')` 都只返回 `['listen','speak']`）。这样同 seed 可复现、换 seed 会变；`arrangeMixed` 仍尝试避免相邻同题型/语言，但题材不足时不损失题目。闯关也每关独立随机同两类；从 eligible learned 洗牌循环取 5 题。旧 meaning/emoji/pinyin 不再进入计划或题目。

## 2. 代码位置

- `src/lib/questions.ts`
  - `buildQuestion(item, bank, rng)`：非 `speak` 的旧 type 也按 `listen` 处理（不会出旧题）；`listen` 返回 `choices` + `listenOnly:true`，**没有** `displayWord/displayEmoji/displayPhonetic`；`speak` 返回 `displayWord`（词文字）、`speechLang`、`speakOnly:true`，`choices:[]`；`speakText` 只用于题目读音/失败后的手动提示，不渲染成文字。
  - `buildListenChoices(target, bank)`: 同类型词 -> 唯一词 -> 首选不同无声调拼音的 3 个干扰项 -> 不足回填不同字样 -> 最后打乱。
  - `buildQuizHint`: listen/speak 都只返回方法提示，不含目标、拼音或首字母。
- `shared/scheduler.mjs`：`QUESTION_TYPES` 改为两类；`buildSession` 的 per-item 随机；原有**选词/到期/新学额度/错题重排**检索逻辑不变。`tests/scheduler.test.mjs` 相应更新，并新增多 seed 覆盖两类、无旧题型的断言。
- `src/lib/speechJudge.ts`（纯函数）：`tonelessPinyin`、`sameSpokenForm`、`judgeSpokenAnswer`、`normalizeSpeechText`、`describeSpeechError`。
- `src/components/SpeakPrompt.tsx`：可复用的 speak 题组件（见 §4）；`LearnQuizModal` 的 quiz 阶段和 `ChallengePage` 都使用它。
- `src/lib/minigames.ts` + `src/pages/ListenPage.tsx`：听音摘果全部变成文字选项：`buildListenRound` 只返回 `displayMode:'word'`、choice.display = 词文字（不再用 `knowledge.emoji` 作为选项）；中文也同 §3 的音同避让。保留旧 `displayMode` 字段值 `'word'` 仅是兼容，界面没有 emoji 选项。
- `src/types.ts`：`QuestionType = 'listen'|'speak'|'pinyin'|'meaning'|'emoji'`（后三者为**仅历史展示**）；`QUESTION_TYPE_LABEL.listen='听音找字/词'`、`speak='看词读音'`，旧三类加「旧·」前缀。`AnswerRecord.speechFallback?: 'teacher-confirmed'`。
- `server/app.mjs`：允许提交 `speak`（旧类型仍可提交/读，以兼容旧记录与 MemoryPage）；`POST /api/answer` 对 `questionType:'speak' && correct:true && speechFallback:'teacher-confirmed'` 的记录额外写入 `speechFallback:'teacher-confirmed'`，其它不写。`src/admin/RecordsTab.tsx` 在题型旁显示「· 老师确认」。
- MemoryPage 保持不变：翻翻乐不是 listen/speak 题；它仍可使用原 PlanItem 的任务字段并走同 `/api/answer` 计分。

## 3. ASR 判定规则（v4.2：更宽容、但不乱过）

**归一**：`normalizeSpeechText` 做 NFKC/小写，把 `apple's` 的所有格先归成 `apples`（`/[’']s\b/→s`），去标点、合并空白。空/纯空白=不通过。

**中文**（`knowledge.type==='hanzi'`）：
1. `heardHan.includes(targetHan)` → **exact** 通过（识别文本包含目标字/词即可；苹果真好吃→苹果）。
2. 否则比较 `tonelessPinyin`（pinyin-pro，无声调）：同**音节数、同顺序**的连续子序列完全相同 → **homophone** 通过（豆↔逗、苹果↔平果、长大↔张大；果苹、狗→豆、少音节都不过）。
3. 仍不过时，只折常见儿童/ASR **整音节近音**：`zh→z`、`ch→c`、`sh→s`，韵尾 `in↔ing`、`en↔eng`、`an↔ang`，再按同样长度/顺序比较 → **near-pinyin**（三↔山、京↔金、更↔跟、盼↔胖、租↔猪、词↔吃）。
   - **防乱过**：不放宽 n/l（流≠牛）、不改韵母（狗≠豆）、不接受任意编辑距离/乱序/少音节（平狗≠苹果）；只用于中文，英文规则不同。
   - 声调不要求严格（ASR 不可靠）；展示的拼音/教学读音不变。多字词按完整音节序列，不能用单字片段代替。
4. 错读不调用 `/api/answer` 错答（不降级、没有 wrong record）；重读/提示/老师确认是重新发起，不自动通过。

**英文**：
- 先按**完整 token 边界**的连续目标词比较 → exact（`Orange!`、`I like orange juice.`→orange、大小写/标点忽略）；`category`→cat（只是子串）、`applesauce`→apple 不通过（**语境句里包含完整目标词仍通过**）。
- **规则词形**（`englishWordForms`，单 token 目标）：常见复数 +s/+es/y→ies/f→ves；过去式 +d/+ed（dance→danced、book→booked）；-ing（dance→dancing）；所有格先归一到 apples；不引入词典/网络。`apple↔apples`、`book↔books`、`dance↔danced/dances/dancing` 通过。
- **一词差**：长度 ≥4 的单 token，Levenshtein ≤1 → fuzzy（aple→apple、cook→book）。
- **词库冲突保护**：`otherWords` 传当前词库（LearnQuizModal 的 bank / ChallengePage 的 overview.knowledge）。宽容候选若正好是**其它词**的原词或词形（例如词库同时有 cat/cats 时 cats 对 cat、有 cook 时 cook 对 book），就不算通过；没有该别的词时才宽容。
- 空/纯空白/明显不同（banana→orange、cut→cat 长度3 不放宽、category→cat）不通过。
- **confidence 保守**：只有 `evaluateSpeechCandidates` 有 ASR 提供的 0<conf<0.4 时才把**宽容**匹配（homophone/near/inflection/fuzzy）暂不通过并给“不太确定，再读一次”；精确匹配不受低置信拦截；confidence=0 或缺失视为浏览器没提供，不误拦。`judgeSpokenAnswer` 仍是布尔兼容入口；新代码走 `evaluateSpokenAnswer` 拿 kind / `evaluateSpeechCandidates` 做置信度。
- 旧 v4 测试里“oranges 一律拒绝”已被 v4.2 需求改为“apples 等规则词形接受”，但 `category` 与真正错词仍拒绝。

## 4. SpeechRecognition 生命周期与降级（`SpeakPrompt`，v4.2）

- 设置：`lang=question.speechLang`、**`continuous=true`**、**`interimResults=true`**、**`maxAlternatives=5`**。`continuous=true` 是为了不在第一条 final 后被 Chrome 自行收口；不把后续 onresult 丢掉。
- **结果累积**：每次 onresult 遍历 `event.results` 的所有 result 和所有 alternatives，收集 `{transcript, confidence, isFinal}`（final+interim 都收；空文本忽略）。**首条 final 绝不立即 finish/stop**；有任何 final → 650ms settle；onend → 650ms settle。期间迟到的 final/更好的 alternatives 也进集合。`evaluateSpeechCandidates` 任一条通过就 `passed`；都不过才 `wrong`（显示听到的文本+「再读一次」；`onMistake` 照闯关旧规则计数）。
- **仅有正确 interim**：onend 后 650ms settle 仍拿累积的 interim 判，正确就通过（不再把 interim 丢掉判 no-speech）。一个 result 的 top-1 错、第 2 个 alternative 对也能通过。
- **超时**（不从点麦克风算 9s 死线）：点麦克风后**开口前 15000ms**；`onspeechstart` 或首个 onresult 清除 no-speech 定时器。开口/结果后每次重置 3500ms 静默（`onspeechstart` 先给 4000ms；`onspeechend`/onresult 3500ms），超时报 `timeout-silence`：**“听到你开口了，但没听完整。再读一次，慢慢读清楚一点。”**；开口前 15s 报 `timeout-before-speech`：“等了一会儿还没听到你开口。再点一下麦克风，慢慢读出来吧。”；onend 无任何候选 650ms 后报 no-speech。都不自动通过。
- `onerror`：`aborted` 忽略；若已有 final/interim 候选则先按累积结果判定（有正确会通过）；否则 `describeSpeechError` 中文说明：`network` 明确“语音识别没有连上网。请检查网络后再点麦克风试一次，或请老师确认”。**网络不自动无限重试**，给可用麦克风按钮/「再读一次」+老师确认（一次点击重试）；no-speech/timeout/not-allowed/audio-capture 都有明确中文。`finish` 清定时器、置空所有回调后 stop；卸载/新 attempt 递增 token 并 abort 旧识别，旧结果不会更新。
- `state=idle|listening|wrong|error|passed`；低置信宽容匹配显示 `wrong` 并说“小蛇好像听到了，但不太确定...”；`problem` 可为 `timeout/network/no-speech/not-allowed/audio-capture/unsupported/other`。`attempts` 在 fail/wrong 递增；第一次失败后才有可选 `speak-hear-word`（手动；不自动通过）；老师确认按钮仍保留。
- **LearnQuizModal 学习卡跟读 mic** 也吃同一套：`continuous=true`、`interimResults=true`、`maxAlternatives=5`，累积本轮所有 final/interim alternatives，用 `evaluateSpeechCandidates` 仅做友好反馈（不判定通过，仍靠“我读好啦”进入 quiz 再判）。**不做 MediaRecorder 录音回放**（本轮可选未实现，不存孩子音频）。
- **本地 ASR 调查（时间盒）**：本机 Chrome 159 的 `SpeechRecognition` 有 `processLocally`、static `available/install`；实测 `available({langs:['zh-CN'],processLocally:true})` 与 en 都是 **`downloadable`（未安装语言包）**，未装 whisper/vosk，也没有本地模型；离线模式需另下语言包和额外集成，这轮**不可直接作为兜底**，继续用 Chrome Web Speech 的在线识别。网络失败有明确中文重试提示与老师确认，不假装本地可用。
- **不支持 SpeechRecognition**：初始提示“这里还不能用麦克风。请老师点『老师确认读对』来继续”。**老师确认**只在明确点击后通过，记录 `speechFallback:'teacher-confirmed'`，不是静默通过。
- UI testid 不变；新增截图 `v4-speak-timeout.png` / `v4-speak-network-error.png`。`tools/speech-mock.mjs` 支持 `{final,confidence,alternatives,isFinal,steps:[{after,speechstart,speechend,end,...}]}`：可 mock 错 final 后迟到正确 final、只有 interim+onend、多 alternatives、低置信、network、9.3s 后才开口等。

## 5. 闯关 / ListenPage / 兼容

- `ChallengePage` `buildChallengeQuestions`: `seededMiniRng(0x51a7 ^ seed*2654435761)` 洗牌 learned 顺序后，每题独立 `rng()<0.5 ? listen : speak`；只从 `info.eligibleIds` 已学词取，不写 progress/records，照旧 `completeChallenge` 计星/草莓（speak 的 `onMistake` 会把 mistakes +1，读错多星的降级只影响评星，不影响通过）。
- `ListenPage`/`buildListenRound`：`displayMode:'word'` 恒为 word；`ListenChoice.display` 永远是“字/词”文字，不含 emoji；中文干扰词同样优先不同无声调拼音。`/listen` 不改变 `/api/answer questionType:'listen'` 和原有奖励逻辑。
- `QUESTION_TYPE_LABEL` 保留旧 pinyin/meaning/emoji 标签（前缀“旧·”）以兼容旧 records / `PlanTab` 显示；`buildQuestion` 遇到旧 type 一律按 `listen`（不再生成旧题）。`server` 的 `QUESTION_TYPES` 仍接受旧 type 的 POST（历史/手工调用/MemoryPage），但新会话不分配。
- `src/lib/questions.ts` 的 `buildQuestion` 每次 `shuffle` 可用第三参 rng 注入；教材学习卡的`mic-button` 旧“跟读反馈”逻辑仍保留（非通过判定），新 speak 题用独立 `speak-mic`、`speak-teacher-confirm`。

## 6. 测试与验收（最终）

- 单测 **164 / 164**（v4.1 158；v4.2 增 speech-judge 4 项到 7、tts-pronunciation 2 项；TTS 引擎/API 期望已按新声线/慢速/override 更新）：新增 `tests/questions.test.mjs` 3（只出 listen/speak、旧类型映射、listen 无泄露 + 同类型 4 文字选项 + 同音避让、speak 无选项无拼音无词义、提示不泄露、旧标签）；`tests/speech-judge.test.mjs` 3（中文同音/无声调/多字词/错序/错误、英文大小写标点/包含/错误词、错误码/超时/空结果中文提示）。现有 scheduler/minigames tests 更新为仅 listen/speak、听音摘果全文字与同音避让。其他单测全部保留通过。
- e2e **343**：`e2e.mjs` **76**（新学三步随机 **listen/speak**，第一次故意错选/读错 → 温和重试 → 答对；学习与复习引导）；`e2e-v2.mjs` **76**（旧流程在 speak 题也用 mock；成长/衣橱/记忆/听音摘果/后台保持）；`e2e-audio.mjs` **60**（听音题自动读 kind=listen key=learn:auto-listen；语音引导关闭时 speak 不自动读、无喇叭/无再听一次、不泄词；listen 仍有手动重听；总静音等）；`e2e-lookup.mjs` **29**（新华字典四项自动填充，与题型无关）；`e2e-v3.mjs` **29**（经典随机题；5 道闯关混合 listen/speak 全部答对、3★/8 草莓/不改 memory；新增闯关选项标准字体断言）；`e2e-speaking.mjs` **33**（见下）；`e2e-v41.mjs` **24**（v4.1 9新字/14级/ETA/3D/降级）；`e2e-fonts.mjs` **16**（新，见 docs/TYPOGRAPHY.md）。v4.1 的 14级、57件、ETA 与 3D 详见 [V4.1-3D.md](V4.1-3D.md)。
- 新 `tools/e2e-speaking.mjs` 覆盖：经典随机到 listen → 只有读音/无视觉 word/4 同类型文字选项/自动听音引导 → 答对；经典随机到 speak → 只有词文字、无自动 TTS、无选项/喇叭/拼音/释义、错误 mock「再读一次」不通过→出现可选听正确读音→（不自动过）→interim+final mock 读对→绿色反馈+吃果；权限 not-allowed → 中文说明、可重试、不通过 → 老师确认按钮 → 仅点它才通过、记录 `speechFallback:'teacher-confirmed'`；普通 speak/listen 记录分别 questionType；ListenPage 选项全文字无 emoji。截图 `v4-listen-question.png`、`v4-speak-question.png`、`v4-speak-wrong.png`、`v4-speak-listening.png`、`v4-speak-passed.png`、`v4-speak-permission.png`、`v4-speak-timeout.png`、`v4-speak-network-error.png`、`v4-listen-text-options.png`（+ `v3-challenge-speak.png`）。
- **layout 229**：layout-check 81（无声环境随机 listen/speak 都允许；speak 显示老师确认降级，不静默通过）+ v2 86 + v3 62。全尺寸仍通过。
- **v4.2 新增 e2e 证据**：e2e-speaking 33 项含首条错 final 不提前判死→迟到正确 final 通过、只有正确 interim+onend 通过、一个 result 多 alternatives、apples 复数通过、低置信 0.2 的 apples 不通过、network 中文提示与重试、9.3s 仍 listening 后开口通过（超时不再9s死线）、开口后无结果约4s超时并重试。`e2e-fonts` 16 项：isolated 加入 测试字「门」→学习卡「门」computed fontFamily=PingFang SC、700、normal spacing、无 shadow、无 transform、拼音/看词读音/四选项/首页/衣橱/后台词库/闯关地图全部标准 + 禁用字体名不在 stylesheets，截图 `v42-font-door-learn.png`、`v42-font-speak-door.png`。
- 全部 e2e 用隔离 5192 临时库；真实麦克风无法在 headless 验证：e2e 注入 `tools/speech-mock.mjs` 的 `SpeechRecognition`（通过 `Page.addScriptToEvaluateOnNewDocument`，start/lang/interim/final/error 模拟），判定仍走 `judgeSpokenAnswer` 与真实 UI；**真实 Chrome 麦克风权限/ASR 识别质量需人工手测**。文档明确披露。
- 自测截图已人工看：v4-speak-passed 显示绿色反馈；e2e-speaking 在 level-up celebration 时先关掉它，再截通过态（避免截到升级遮罩）。

## 7. 风险 / 边界

- 真实 Web Speech API 可用性/准确率依赖 Chrome、系统、麦克风、语言包和网络；无麦克风/被拒/不支持已有清晰提示与老师降级；**老师确认会写记录，不是静默豁免**，可能被误用（需要老师在场）。
- 中文声调不参与判定（ASR 不可靠）；同音/有限近音宽容。英文接受规则词形与 len≥4 的一词差，但**不认同义词**、`category` 对 cat 仍拒绝；低置信宽容匹配保守不通过；未做 MediaRecorder 回放，未集成本地离线 ASR（Chrome159 语言包 downloadable 不是可用）。
- 不做假通过：错误识别不会 `/api/answer`；speak 通过才提交 correct true。闯关 `onMistake` 计入错误数影响星级（正常规则）；经典不把语音识别失败记作错答（不降级），老师确认算正确并有 fallback 字段。
- ASR 错误映射包含 timeout/no-speech/not-allowed/audio-capture/network；超时：开口前 15s、开口后静默 3.5–4s（不是 9s 死线）。没有倒计时，只有识别等待超时（会给出可重试提示）。没做服务端语音评估。
- 浏览器 Web Speech 可能将音频发到厂商在线识别服务（取决于 Chrome）；隐私沿用原有浏览器能力，不自行上传音频；没有本地 ASR。
- `buildQuestion` 用 Math.random 打乱 choices（无 seed 时不可复现）；not a test-problem because tests inspect invariant. Challenge seeded via mini RNG.
- 旧 pinyin/meaning/emoji 类型仅在历史记录标签和兼容输入存在，不再生成；旧 `questionTypeLabel` 有「旧·」以免与新课混淆。
