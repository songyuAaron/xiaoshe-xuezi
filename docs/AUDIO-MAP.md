# 小蛇学字 · 儿童端「听读」按钮 — 声音对照表

> **v4.2（2026-12-25）朗读慢而准**：word/listen 用清晰 **zh-CN-XiaoxiaoNeural / en-US-JennyNeural**、rate **-29%**、pitch **+0Hz**；example **-15%/+0Hz**；只有 guide 保留 **XiaoyiNeural / AnaNeural**、-6%/+8Hz。`server/pronunciation.mjs` 的 ttsText override：长→常、分→芬（同音同调，只改 TTS，不改显示）。缓存 v3 清旧 mp3/wav，扩展词表 122/122 预热 edge、say=0。详见 [TTS-PRONUNCIATION.md](TTS-PRONUNCIATION.md)。

> **v4 新题型（2026-12-23）**：旧四选一 meaning/emoji/pinyin 已退役；`listen`（听音找字/词，自动 `learn:auto-listen`、手 `quiz-speak`、重听 `quiz:replay-listen`）与 `speak`（看词读音，只有 `speak-word` 词文字 + `speak-mic` 麦克风，**没有自动读词/喇叭/再听一次**，失败一次后可选 `speak-hear-word`、老师确认 `speak-teacher-confirm`）。本文件下文中旧的“四选一”条目已按“listen 题”更新；旧“四选一·其他题”改为 speak 题说明。完整判定与降级见 [QUESTION-TYPES.md](QUESTION-TYPES.md)。

> 适用版本：v4 听音找字 / 看词读音版（2026-12-23）；edge-tts 神经语音 +「再听一次」语义（v2 2026-12-22 修正保留）
> 审计范围：儿童端所有带「听 / 读音 / 朗读 / 喇叭」含义的可点元素，以及会改变语音行为的开关。后台 `.admin-app` 不加任何发声。

## 一句话规则

- **词的朗读**（自动/手动）由 `speak()` 入队，`lang` 永远取 `knowledge.type`：汉字 `zh-CN`、英文 `en-US`。
- **例句**读 `knowledge.example`，语言跟同一个 `knowledge.type` 走。
- **引导句**只读引导文案（`kind=guide`），不是单词、不是例句，也不是提示。自动播报照旧，每步一次。
- **「再听一次 / 再听一遍」必须读当前内容**，绝不是引导句：学习卡读当前词；**listen 题**读当前目标词；**speak 题绝不自动读、也没有「再听一次」**（失败一次后才有可选的手动 `speak-hear-word`）；听音摘果读目标词；记忆翻翻乐翻牌后读刚翻开那张牌所属目标词。没有当前词/题内容（首页、游戏草地、结算、图鉴等）时**不显示**「再听一次」。要重听引导句只能点明确命名的<strong>「听提示」</strong>。
- **总静音**关掉全部语音（引导、自动读词、手动读词、例句、听音摘果）。
- **v4 speak 是新硬通过**：不能用引导语或自动读词泄题。`SpeakPrompt` 仅在用户点 `speak-mic` 后启动 SpeechRecognition；只有 ASR final 判定通过（`judgeSpokenAnswer`）或**老师明确点 `speak-teacher-confirm`** 才提交 `/api/answer correct:true`。读错/权限拒/超时/不支持都不能静默通过；老师确认写 `speechFallback:'teacher-confirmed'`。详见 [QUESTION-TYPES.md](QUESTION-TYPES.md)。
- **语音引导关闭**只关步骤引导语，**绝不会关掉单词/例句的手动朗读**，也不会拦掉自动读词。
- `mic-button` 是学习卡的可选「跟读」（非判定），只启动 `SpeechRecognition`、不朗读；真正新 `speak` 题用 `SpeakPrompt` 的 `speak-mic`。`read-ok` 不朗读。
- 所有实际朗读最终都经过 `speech.ts` → `speechQueue`（`src/lib/speechQueue.ts`）→ `createTtsAudioBackend`（`src/lib/ttsAudioBackend.ts`）。**主路径**是 `fetch('/api/tts?...&kind=…')` 拿 **edge-tts MP3** blob → `new Audio(blobUrl).play()`；edge 失败时服务端回退 macOS `say` WAV；都有问题且 `getVoices()` 非空才回退 `speechSynthesis`，不再预先 `cancel()/speak()`。
- 探针：`window.__VOICE_LOG__` 统一记录引导句、词、例句、听音摘果队列事件；每条 `speak` 都有 `text/lang/kind/source/key/reason`。**`window.__AUDIO_PLAY_LOG__`** 记录真实播放（`requesting/loaded/playing/ended/blocked/cancelled/tts-error/audio-error/fallback/...`，带 `url/bytes/voice/cache/durationMs/duration/currentTime/engine`）。`window.__AUDIO_LOG__` 只记录 WebAudio 操作音效（按钮反馈）。

## 当前真实发声链路（先看这一节）

```
儿童端按钮/引导 → speak()/voiceGuide → speechQueue（priority guide1<auto2<manual3，
先 cancel 等 140ms）→ ttsAudioBackend.speak
→ fetch /api/tts?text&lang&rate&kind → edge-tts MP3（失败自动 say WAV）→ Audio.play()
→ onStart 后才开始播放兜底计时；onended → 队列下一句
```

- **服务端 `/api/tts`（edge-tts 主引擎）**：`server/tts.mjs` 用 `python3 -m edge_tts --voice=zh-CN-XiaoxiaoNeural|en-US-JennyNeural --rate=… --pitch=… --text=<ttsText> --write-media=<tmp.mp3> --no-progress`（guide 仍 XiaoyiNeural/AnaNeural）（`server/vendor/edge-tts` 7.4.2，env `XIAOSHE_TTS_ZH_VOICE`/`XIAOSHE_TTS_EN_VOICE` 可改，备选 XiaoxiaoNeural/JennyNeural/AriaNeural）。返回 `audio/mpeg`，头 `x-tts-engine: edge-tts`、`x-tts-voice`、`x-tts-kind`、`x-tts-rate`、`x-tts-pitch`、`x-tts-cache: HIT|MISS`、`x-tts-duration-ms`、`x-tts-spoken-text`、`x-tts-pronunciation-source`；文本 ≤200 字、`lang ∈ {zh-CN,en-US}`、rate 0.5–1.5、kind ∈ word/listen/example/guide/other，非法 400。`edgeProsody` 按 kind：**word/listen -29%/+0Hz（rate .78；.82 时 -28%），example -15%/+0Hz，guide -6%/+8Hz**（按 request rate 缩放；0 也写成合法 `+0Hz`）。edge 25s 超时/网络失败 → 记录 `recentErrors` 并自动回退 `say -v Tingting|Samantha …` → `afconvert` → `audio/wav`；say 也失败才 503。所有子进程用 `spawn` 参数数组、不过 shell（文本作为 `--text=<text>` 单个参数，含 `$()`/`;`/开头 `-` 都只是文字）。
- **缓存/预热**：edge key `sha256(EDGE_ENGINE|TTS_CACHE_VERSION|ttsText|lang|voice|edge-rate|pitch)` → `server/data/tts-cache/*.mp3`；say key 同样含 version/ttsText/voice/rate → `*.wav`。同请求 inflight 合并、临时文件 finally 清理、成功后 rename；缓存命中不出网。启动 800ms 后 `server/prewarm.mjs` 后台预热 51 词（扩展词表 54）+ 51（扩展词表 54）例句 + 14 常用引导（扩展词表 122 条；v4.2 并发 1，非 edge 补跑最多 3 轮；失败不阻塞，下次点读按需重试；`XIAOSHE_TTS_PREWARM=0` 可关，测试隔离服务器会关）。缓存目录 gitignore；edge 的在线文字外发范围见 README（只发朗读文字）。
- **`/api/tts/health`**：始终 200，含 `engine:'edge-tts'|'say'|'none'`、`primaryEngine`、`edgeAvailable`、`engineChain:['edge-tts','say','speechSynthesis']`、`edgeVoices` / `edgeSelectedVoices` / `edgeGuideVoices` / `edgeKindProfiles`（每个 kind 的实际 voice/rate/pitch）、`pronunciation`（33/21/overrides）、`sayVoices`、`selectedVoices`、`voices`、`cacheCount`、`cacheComposition:{edge,say,total}`、`cacheVersion`、`edgeTtsVersion`、`cacheDir`、`edgeTimeoutMs`、`recentErrors`、`lastError`、`metrics`、`edgeProsody`、`maxTextLength`。`available = edgeAvailable || (sayAvailable && afconvertAvailable)`。正常状态 `cacheComposition.say === 0`，全部预热条目 `engine=edge-tts`。
- **自动播放被拒**：`Audio.play()` 抛 `NotAllowedError` → `__AUDIO_PLAY_LOG__` 记 `state:'blocked'`，队列不丢、不报错；App 根部的 pointerdown/keydown/click 会调用解锁，下次手势对同一 Audio 重试 play。普通失败（非 blocked）才走 speechSynthesis 回退；`getVoices()` 为空则记 `fallback-unavailable` 并队列 skip，不 console.error。
- **队列**：`speechQueue` 在 `onStart`（Audio.play resolve）前用 20s `startTimeoutMs`；播放开始后 2.5–15s 兜底；取消/静音/cancelKind(guide) 语义同旧版。声音日志在真正调用前就写 `__VOICE_LOG__.action='speak'`，所以**真实播放证据必须看 `__AUDIO_PLAY_LOG__` 的 playing/ended**；e2e 两者都校验。
- **后台**：`.admin-app` 仍不加按钮/导航/表单音效；自动注音只请求 `/api/lookup`，不发声。

## 「再听一次」按钮语义（用户 2026-12-22 明确修正）

> **按钮文案叫「再听一次 / 再听一遍」时，必须重播“当前这一刻小朋友在读/在学/在答的内容”，绝不能重播引导句。**
> 若要重听引导语，只能点明确叫**「听提示」**的按钮（`data-testid="guide-hint"`，调用 `replayGuide()` → `guideController.current`）。自动引导播报仍然每步一次，不变。

`GuideBanner` 现在接收 `replay?: {text, lang, kind, key}`：**传了当前内容才渲染「再听一次」；没传就不显示**。点击 `guide-replay` 调 `speak(replay.text, replay.lang, {kind: replay.kind, source:'manual', key: replay.key})`；点击 `guide-hint` 才 `replayGuide()`（kind=guide）。`replayGuide()` 只属于「听提示」。

| 页面上下文 | 什么时候有「再听一次」 | 应该读什么 | 日志 kind / text |
| --- | --- | --- | --- |
| 学习卡（`phase=learn`） | 有当前词 | `knowledge.word`（汉字 zh-CN / 英文 en-US） | `kind:'word'`，`key:'learn:replay-current'`；`word-replay` 的“再听一遍”仍是 `learn:replay-word` 同词 |
| listen 题（听音找字/词） | 总是 | 当前目标词 `question.speakText` / `question.speechLang` | `kind:'listen'`，`key:'quiz:replay-listen'` |
| speak 题（看词读音） | **不显示「再听一次」/ `guide-replay`**；不自动播目标词 | 没有可重听入口；**失败一次后**才出现 `speak-hear-word`「听正确读音（可选）」读 `question.speakText` | 目标语言 · word · manual · `speak:hint-word`（仅手动提示，不通过） |
| 听音摘果 | 每轮 playing 时 | 当前目标词 `round.speakText` / `round.speechLang` | `kind:'listen'`，`key:'listen:replay-current'`；`listen-speak` 仍是 `listen:speak` 同词 |
| 记忆翻翻乐 | **翻开第一张牌后**；未翻牌或通关时隐藏 | 选定的确定语义：**刚翻开的第一张牌所属那一对的目标词**（不读 meaning/emoji，即使翻开的是配对卡也读该对 word） | `kind:'word'`，`key:'memory:replay-word'` |
| 首页 / 游戏草地（未弹知识卡）/ 回窝睡觉 / 结算 / 图鉴等 | **不显示「再听一次」**（没有“当前单词/题面文字”） | —— | 只能点「听提示」重播 guide 文案 |

所有「再听一次」点击后的 `window.__VOICE_LOG__` 与 `window.__AUDIO_PLAY_LOG__` 记录 `kind` 为 **word / listen**（**不是 guide**），`text` 等于上面的当前内容；`text !== guideText`。首页无当前内容时 `guide-replay` 节点不存在，只有 `guide-hint`；游戏草地同理。e2e `e2e-audio.mjs` 的 60 项已逐项断言。

## 儿童端按钮逐项对照

| 页面 | 可点元素 / testid | 应该播什么 | 语言 / source | 备注 |
| --- | --- | --- | --- | --- |
| 首页 | `guide-hint`「听提示」 | 当前引导句：`home:pick`「点一点小朋友的头像，选一选今天和谁一起学吧」或 `home:start`「点开始今天的学习，小蛇要去吃知识果啦」 | `zh-CN` · guide · replay | 首页没有当前单词/题面文字，所以**不显示「再听一次」**；只有明确命名的听提示重播引导句。 |
| 首页 | `guide-replay` | **不存在**（无当前单词/文字）；不要渲染、不要读引导句 | — | 2026-12-22 修正：读引导句的旧「再听一次」已移除，改为 `guide-hint`。 |
| 首页 | `voice-toggle` | **不朗读**。切换语音引导开关；关闭时取消当前/排队引导句 | — | 独立持久化 `xiaoshe.xuezi.voiceGuide.v1`；不改变总静音；手动词/例句不受它影响。 |
| 首页 | `sound-toggle`（音量/喇叭图标） | **不朗读**。切换总静音 | — | 静音时全部语音与 WebAudio 音效一起停；`xiaoshe.xuezi.muted.v1`。 |
| 首页 | `student-s_*` 小朋友卡 | 不直接朗读；选中后会让引导切到 `home:start` 并自动播报一次 | guide 由 GuideBanner | 点卡只触发短点按音效。 |
| 首页 | `start-learning` / `open-snake` / `open-memory` / `open-listen` / `open-collection` / `open-dressup` | 不朗读；只导航/切换玩法 | — | `open-listen` 卡片上的「听一听」是玩法名，点它进入 `/listen`，不是直接发声按钮。 |
| 首页 | `pat-snake`、成长/小窝等可点区域 | 不朗读；只点按音效 + 爱心/扭动 | — | 没有「听一听」喇叭样式。 |
| 首页静态文字 | `.hero__features` 里的「👂听一听 / 读一读 / 选一选」 | **不是按钮**，不可点 | — | 不用做成可点，也不该误加朗读。 |
| 学习卡 | `learn-word` 大单词（**已改为 button**） | 读 `knowledge.word` | 汉字 `zh-CN` / 英文 `en-US` · word · manual | 修复前是 `<div>` 不可点；现在点一下重读该词。 |
| 学习卡 | `word-replay` 屏幕「再听一遍」 | 读 `knowledge.word` | 同上 · word · manual | 和自动读词同一个词、同一个语言。 |
| 学习卡 | `guide-replay`（GuideBanner 的「再听一次」） | 当前 `knowledge.word` | 同 `knowledge.type` · word · manual · `learn:replay-current` | **不是引导句**；当前没词时不显示。 |
| 学习卡 | `example-speak` 例句小喇叭 | 读 `knowledge.example` | 同 `knowledge.type` · example · manual | **修复前点它错误读了 word**；现在 `aria-label` 是「听一听例句」。 |
| 学习卡 | `mic-button`「🎤 跟读」 | **不朗读**，只启动 `SpeechRecognition` | — | 启动前 `stopSpeaking()` 停掉当前词/引导，避免麦克风录到扬声器；识别失败只显示文字。 |
| 学习卡 | `read-ok`「我读好啦」 | **不朗读** | — | 停掉当前朗读，进入随机 listen/speak quiz：听音题新 lesson 自动读 `learn:auto-listen`（kind=listen）；speak 题不自动读（题目自动读词，不是按钮读）。 |
| 学习卡/新题型 | `guide-hint`「听提示」（GuideBanner） | 当前模态引导句：`quiz:learn` / `quiz:listen` / `quiz:speak` / `quiz:correct` / `quiz:wrong` | `zh-CN` · guide · replay | 这是唯一重播引导句的按钮；不要让「再听一次」调它。speak 的引导只说“看这个词，大声读出来”。 |
| listen 题（听音找字/词） | `guide-replay`「再听一次」 | 当前目标词 `question.speakText` / `question.speechLang` | 按题目语言 · listen · manual · `quiz:replay-listen` | 不是引导句，也不是选项。 |
| speak 题 | `guide-replay` | **不存在**（不渲染）。不自动/手动从引导条读目标词 | — | 失败一次后的 `speak-hear-word` 是唯一读目标词的可选入口。 |
| listen 题（听音找字/词） | `quiz-speak`「点我听一听」 | 读 `question.speakText` = `knowledge.word`，使用 `question.speechLang` | 其语言依 knowledge.type · listen · manual | 目标词 language 与 `knowledge.type` 一致；不是选项文字。speak 题没有这个按钮。 |
| listen 题（听音找字/词） | `.quiz-option` 文字选项按钮 | **不朗读选项**；选择后提交 `/api/answer` 并触发答对/答错音效、引导句切换 | guide 由 GuideBanner | 不会把选项内容或正确答案念出来。4 个选项都是文字，无 emoji/图片。 |
| listen 题 | `hint-button` 小蜜蜂提示 | **不朗读**；只展示线索文字（不直接给答案） | — | 它不是朗读按钮。提示文字不会成为语音内容；speak 无小蜜蜂提示，只有失败一次后的 `speak-hear-word`。 |
| listen/speak 题 | `consume-fruit` / `requeue-now` | 不朗读；只音效与队列推进 | — | 两者都共用答对后吃果/复习重排；speak 读错不走 requeue 也不写错答。 |
| speak 题（看词读音） | `speak-word` 词文字 | **不朗读**（仅显示词；不是 button） | — | 本题唯一文字线索就是目标词本身；无拼音/音标/释义/例句/emoji。 |
| speak 题（看词读音） | `speak-mic` 麦克风 | **不朗读**；只启动 SpeechRecognition（用户点击后） | — | 设置 `lang=question.speechLang`；未点前绝不开麦。`speak-word`/`speak-instruction` 不读。 |
| speak 题（看词读音） | `speak-hear-word`「听正确读音（可选）」 | **只在失败 1 次后**出现，用户点击才读 `question.speakText` | 目标语言 · word · manual · `speak:hint-word` | 手动提示，不自动通过；提示后仍需重读通过。 |
| speak 题（看词读音） | `speak-teacher-confirm`「老师确认读对」 | 不朗读；由老师明确点击才走降级通过 | — | 记录 `/api/answer` 带 `speechFallback:'teacher-confirmed'`；不是静默通过。 |
| 听音摘果 | `listen-speak` 大喇叭（文案「点我听一听」/ aria「再听一遍读音」） | 读 `round.speakText` = 当前目标词，使用 `round.speechLang` | 目标词 `knowledge.type` → zh-CN/en-US · listen · manual | 每一轮进入时也以 `listen:auto` 自动读一次；点按钮重读就用 `listen:speak`。全部轮次都用同一个目标词和语言，v4 不再有英文选图轮。 |
| 听音摘果 | `listen-option-*` 文字选项 | **不朗读选项**；点击提交 `/api/answer` 并触发答对/答错音效 | — | v4 选项全是字/词文字（displayMode=word），没有 emoji/图片选项；不是「听一听」按钮。 |
| 听音摘果 | `guide-replay`「再听一次」 | 当前目标词 `round.speakText` / `round.speechLang` | 按目标语言 · listen · manual · `listen:replay-current` | 不是引导句。playing 时显示；complete/blocked 无当前词时隐藏。 |
| 听音摘果 | `guide-hint`「听提示」 | `listen:intro`「听一听小蛇读的词，摘走正确的那颗知识果」/ `listen:complete` | `zh-CN` · guide · replay | 只有听提示读引导句。 |
| 记忆翻翻乐 | `memory-card-*` 卡片 | **不朗读**；翻牌/配对成功只音效；配对成功走 `/api/answer` | — | 没有单词喇叭样式。 |
| 记忆翻翻乐 | `guide-replay`「再听一次」 | **翻开第一张牌后**，读这张牌所属那一对的目标词 `pair.word`（即使翻开的是 meaning/emoji 配对卡）；未翻牌/通关隐藏 | 目标词语言 · word · manual · `memory:replay-word` | 确定语义：刚翻开的第一张牌所属目标词；不读引导句、不读 meaning/emoji。 |
| 记忆翻翻乐 | `guide-hint`「听提示」 | `memory:intro`「翻开两张卡片，把词语和它的意思或图片配成一对」/ `memory:complete` | `zh-CN` · guide · replay | 只有听提示读引导句。 |
| 记忆翻翻乐 | `memory-again` / `memory-to-listen` / `memory-home` | 不朗读；只导航/重开 | — | — |
| 结算 | `guide-hint`「听提示」（回窝/睡觉/结算 overlay 内） | `ending:walk`「小蛇吃饱啦，要回小窝睡觉咯」/ `ending:summary`「今天真棒！小蛇又长大了一点」 | `zh-CN` · guide · replay | 结算没有当前词/题干，**不显示「再听一次」**，只听提示读引导句。 |
| 结算 | `settle-again` / `settle-home` | 不朗读；只导航/重开 | — | — |
| 图鉴 / 装扮 / 成长与奖励页 | 页面内没有「喇叭/听一听」可点元素、也没有 GuideBanner | — | — | 不新增喇叭；成长后台不发任何声音。 |
| 成长页 / 图鉴 / 装扮页头 | `voice-toggle` / `sound-toggle` 图标 | 不朗读；只切换语音引导 / 总静音 | — | 顶部喇叭是开关，不是「读一读」按钮。 |
| 任意有 GuideBanner 的儿童页 | `guide-hint`「听提示」 | 只重播当前/上一条 GuideBanner 引导句（`guideController.current`） | `zh-CN` · guide · replay | 重听引导只认听提示。 |
| 任意儿童页 | `guide-replay`「再听一次」 | 只有该上下文传入当前词/当前题干/目标词时才渲染，读当前内容（word/listen）；无内容不渲染 | — | 2026-12-22 语义修正；重播引导句的旧行为已去掉。 |

### 什么时候会自动播（不是点按钮）

- 首页：首次加载显示 `home:pick`（等首次手势解锁后才会出声）；选中后 `home:start`。
- 经典游戏：场景 `play:scene`；新学卡 `quiz:learn`；listen `quiz:listen`；speak `quiz:speak`（只说看词读，不含目标词）；答对/答错 `quiz:correct` / `quiz:wrong`（listen 错）；吃饱/结算 `ending:walk` / `ending:summary`。
- 听音摘果：每轮进入时 `listen:auto` 自动读**当前目标词**一次（属于单词 TTS，不是 guide）。
- 学习卡：新学进入时 `learn:auto-word` 读 `knowledge.word`；listen quiz 进入时 `learn:auto-listen`（kind=listen）自动读目标词；speak quiz **不自动读**（只有用户点 `speak-mic` 后打开 ASR）。
- 记忆翻翻乐：`memory:intro`；完成时 `memory:complete`。
- 所有自动朗读也标 `source:auto|guide`，可以通过 `__VOICE_LOG__` 区分；手动点击全部标 `source:manual` 且优先级最高（3）。

## 修复前发现的根因（逐项验证）

1. **例句喇叭读错字段**：`LearnQuizModal` 的 `example speak` 按钮 onClick 调的是 `speak(knowledge.word, lang)`，不是 `knowledge.example`。这是确定性 bug。已改为 `speak(knowledge.example, lang, {kind:'example', source:'manual', key:'learn:example'})`，并加 `data-testid="example-speak"`；e2e 用中英文各验证一次 `text === example && lang === 对应语言`。
2. **单词大字不是按钮**：`learn-big-word` 是 `<div>`，没有 onClick，孩子点它没有任何声音。已改为 `<button type="button" data-testid="learn-word">`，点击读 `knowledge.word`（保留原 v1 testid 和文字）。e2e 验证中英文文本/语言。
3. **`speak()` 与 `voiceGuide` 两条独立 `cancel() → speak()` 路线**：旧 `speak()` 每读一次立即 `speechSynthesis.cancel(); speechSynthesis.speak(utterance)`；旧引导 backend 也是同样写法。Chrome 常见这套连续调用会丢句；同时引导 Cancel 会取消手动读词，阅读卡自动读词和引导又互相 cancel。  
   已统一到一个队列 `src/lib/speechQueue.ts`：每次 `speak` 前先 `cancel()`，**等 140ms** 再调用 backend.speak（现在主路径是 edge-tts MP3 → Audio；失败才 say，再失败才 speechSynthesis）；`onStart` 后计 2.5s–15s 播放兜底（启动前另有 20s `startTimeoutMs`）。`guideController` 的 backend.cancel 只 `cancelKind('guide')`，绝不取消当前手动词；`speak()` 的手动/自动词不检查语音引导开关，所以关引导后手动词仍朗读。队列优先级：guide 1 < auto word 2 < manual word/example/listen 3。
4. **总静音与语音引导开关没有在队列层分开**：`audio.setMuted(true)` 原来只 `speechSynthesis.cancel()`，排队/“正在读”的状态可能残留。现在 `speech.ts` 订阅 `subscribeMuted`，静音时 `queue.cancelAll('muted')`；`speak()` 入队前 `getMuted()` 直接 skip 并记录 muted。语音引导关闭只调用 `guideController.setEnabled(false)` → `cancelGuideSpeech()` → `cancelKind('guide')`，不触碰当前/排队的词与例句。
5. **听音摘果按钮路径原本字段正确，但会被上面的 cancel 竞态吞掉**：现在 `ListenPage` 的 auto/manual 读词都明确传 `round.speakText` / `round.speechLang`，走同一队列；`listen-speak` manual 的 key `listen:speak`、自动 key `listen:auto`。e2e 验证自动一次、点击再听一次的目标词 `text/lang` 都对。
6. **真机无声 → 服务端 TTS → 可爱神经语音**：旧版只依赖 `speechSynthesis`，真机不出声时只剩按钮音。现在主路径是 **edge-tts 神经语音**（v4.2：word/listen/example 为 XiaoxiaoNeural / JennyNeural，guide 才是 XiaoyiNeural / AnaNeural；按 kind 调 rate/pitch）→ MP3 → `Audio.play()`；断网/超时/报错才回退 `say` WAV；再失败且 `getVoices().length>0` 才用 speechSynthesis（沿用 `voiceschanged` 刷新、按 `utterance.lang` 选同语种 voice；空 voice 时仍设置 `utterance.lang`）；回退 utterance 的 onerror 走队列 `skip/speech-error` 日志而非 `console.error`。`__AUDIO_PLAY_LOG__.state=playing/ended` 且有 `engine=edge-tts` 证据（含 duration/currentTime）。`__VOICE_LOG__` 旧引导字段保持兼容。
7. **「再听一次」读错对象**：旧 GuideBanner 的 `guide-replay` 调 `replayGuide()`，首页/学习卡/四选一/听音摘果/记忆翻翻乐都重播引导句，用户明确说错。现在 `GuideBanner` 接收可选的当前内容 `replay`（word/listen）；**无内容不渲染**该按钮，`guide-replay` 只读传入的当前内容；自动引导另外用明确命名的 `guide-hint`「听提示」重播。详见上方语义表。
8. **旧 say 缓存遮蔽 edge-tts**：切引擎前按 `text|lang|voice|rate` 存的 say `.wav` 在 `synthesize` 里先于 edge 生成被 HIT（所以 apple/book/豆/book examples 仍是 Samantha/Tingting，health 的 edgeFailures=0）。修复：say key 纳入 `say|` 引擎前缀；edge key 本来含 `edge-tts|voice|rate|pitch`。顺序改为：edge 可用时先查/生成 edge（即使磁盘上有 say 缓存也不提前 HIT），只有 edge 不可用/本次失败才使用 say 缓存/生成。缓存版本 `tts-cache-v2-engine-aware-2026-12-22` 在首次启动时清掉旧 `.wav` 并写 `.cache-version`；prewarm 失败落 say 的条目会补跑一轮，正常结果 `total=98 edge-tts=98 say=0`。health 增 `cacheComposition:{edge,say,total}/cacheVersion/edgeTtsVersion`（2026-12-22 最终实测 `{edge:102,say:0}`）。

## 验证

- 单元测试 `tests/speech-queue.test.mjs`（8）：cancel→140ms→speak 顺序、延迟、`text/lang` 日志、同级排队不丢句、优先级抢占、低优引导不抢词、guide cancel 不影响手动词、兜底、`cancelAll`、unsupported 静默 skipped。`tests/tts-audio-backend.test.mjs`（6）用 fake Audio 验证 Audio play→playing→ended、cancel、优先级、blocked→手势重试、服务器失败回退/无 voice skip；`tests/tts-api.test.mjs`（9）实测 `/api/tts` edge-tts 中文/英文 MP3 响应头、时长、缓存/并发、安全、无引擎降级、edge 失败真实回退 say、全量 98 条预热集成（全部 edge-tts/对应 voice、无 say 缓存）；`tests/tts-engine.test.mjs`（6）用 fake 子进程验证 edge 可用→edge / edge 失败→say / 都失败→503（前端再 speechSynthesis）、参数映射、预热清单、旧 say 缓存不得挡住 edge 与换 voice/引擎换键；`tests/pronunciation.test.mjs`（6）验证 pinyin-pro 多音字、英文 IPA、缓存/失败回退、旧数据补全与 `/api/lookup`。
- 既有 `tests/guide-controller.test.mjs`：语音引导开关持久、首次手势解锁、同一步去重、静音优先、读词优先、不支持时静默回退、存储抛错兜底。
- e2e `tools/e2e-audio.mjs`（60 项）：真实页面点击并读 `window.__VOICE_LOG__` 断言 `text`/`lang`，同时读 `window.__AUDIO_PLAY_LOG__` 断言真实 Audio `playing/ended`、**`engine='edge-tts'`**、bytes/duration/currentTime，并用 `performance.getEntriesByType('resource')` 证明 `/api/tts` 200、响应 >44 字节：
  - 英文听音选词：自动读词、大单词、例句喇叭、读好啦（不读单词）、quiz-speak 目标词；
  - 首页：解锁自动引导；**没有「再听一次」**，`guide-hint`「听提示」才重播引导句；实际 queue 的 `kind=guide/lang=zh-CN`；
  - 只关语音引导：游戏场景无 guide speak（文字还在）；中文学习卡自动读词、大单词、再听一遍、例句都仍然生效；
  - 总静音：speak 不产生、只记录 skipped/muted，text/lang 正确；WebAudio 无新 play；`__AUDIO_PLAY_LOG__` 也没有新的 requesting/playing；解除静音后同一按钮恢复；
  - 听音摘果：进入自动读 targetWord、点击 listen-speak 再读同一目标词，`lang` 由目标词类型决定；
  - **再听一次语义（v4）**：学习卡 `guide-replay` → 当前 word (kind=word，≠ guide)；listen 题 → 目标词 (kind=listen)；**speak 题没有 `guide-replay`，也不自动读目标词**；记忆翻翻乐翻第一张后 → 该牌所属目标词 (kind=word)；未翻牌/首页/游戏草地不渲染「再听一次」；「听提示」才读 guide。e2e-speaking 另验证 speak 的 `speak-word` 显示、无自动 TTS、读错重试、失败一次后 `speak-hear-word`、权限 not-allowed 中文提示与 `speak-teacher-confirm` 记录 fallback。
- `tools/e2e-lookup.mjs`（25）：后台「豆」自动 dòu + 豆子释义 + 小豆子圆圆的，真可爱。例句；手改保护/重新识别/清空重填；不手填四项保存；「orange」自动 `/ˈɒrɪndʒ/` + 橙子；橙色 + I eat an orange.；切换英文清旧三项；编辑「小」→「苹果」自动 píng guǒ + 苹果释义/例句。
- v4.2 后：`tools/e2e-v2.mjs` 76、`tools/e2e.mjs` 76、`e2e-audio.mjs` 60、`e2e-lookup.mjs` 29、`e2e-v3.mjs` 29、`e2e-speaking.mjs` 33、`e2e-v41.mjs` 24、`e2e-fonts.mjs` 16 全绿；布局 **229**（81+86+62）；单测 **164**，e2e 合计 **343**（76+76+60+29+29+33+24+16）。旧 voice 断言保留并在语音引导关闭时验证 speak 不自动读；listen 自动键改 learn:auto-listen。TTS/再听一次语义断言完整保留（自动释义不涉及朗读；只把显示文案的星升级为草莓）。
