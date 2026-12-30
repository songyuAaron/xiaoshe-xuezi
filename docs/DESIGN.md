# 小蛇学字 · 调度与记忆曲线设计

> 适用版本：v1 + v2 + v3 · 调度实现：`shared/scheduler.mjs`（测试 `tests/scheduler.test.mjs`）· 成长/奖励实现：`shared/growth.ts`（测试 `tests/growth.test.mjs`、`tests/minigames.test.mjs`、`tests/v3-snake.test.mjs`）
>
> **v4.3（2026-12-25）**：全量重做 `Snake3D` 主视觉（20 控点盘卧 Tube 身、744 超椭圆立体鳞片、连续奶黄 BellyStrip+40 腹鳞、金琥珀大眼、笑嘴、卷须红莓、暖金 bokeh）；14 色/57 配件保留并重锚，2D fallback 同步新画风，DPR 1.5、实测 59.1fps/drawCalls62/222,476 triangles、Snake3D chunk 981.93kB raw(263.46 gzip)。当前 **167 单测 / 364 e2e / 229 layout**。详见 [V4.3-3D.md](V4.3-3D.md)。
>
> **v4.2（2026-12-25）**：全站标准简体黑体（PingFang SC 第一，字重 600–700，无花哨字形/阴影/旋转）；SpeakPrompt 累积本轮全部 final+interim alternatives、650ms settle、开口前15s/开口后静默3.5–4s超时、受限近音/英文词形/一词差/低置信保护；word/listen 朗读换 XiaoxiaoNeural/JennyNeural -29% +0Hz，example -15% +0Hz，guide 只留 Xiaoyi/Ana -6% +8Hz，33汉字+21英文审校表（长→常、分→芬 override）。详见 [TYPOGRAPHY.md](TYPOGRAPHY.md)、[QUESTION-TYPES.md](QUESTION-TYPES.md)、[TTS-PRONUNCIATION.md](TTS-PRONUNCIATION.md)。

> **v4.1（2026-12-25）**：14 级（阈值 `0/8/20/36/56/80/110/200/320/480/700/1000/1400/1900`）、57 件装饰（14 色+15 头+14 身+14 尾）、每件未解锁装饰 ETA（最近 7 天活跃日均 / 每日小目标回退）、9 个新汉字（`hanziExpansionRevision` 只追加）和 Three.js+R3F 的 3D 主视觉（2D SVG 为加载/无 WebGL/context lost/慢帧降级）。详见 [V4.1-3D.md](V4.1-3D.md)、[QUESTION-TYPES.md](QUESTION-TYPES.md)。

> **v3（2026-12-22）**：答对到期改为 Asia/Shanghai 自然日 00:00（`dueAtAfterLocalDays`，答错 10 分钟不变）；新增草莓积分、8 级小蛇/衣橱/闯关；旧星星 1:1 迁成初始草莓。v2 段落的“星星/买装”在 v3 已由草莓与等级解锁替代，完整规则见 [V3-SNAKE.md](V3-SNAKE.md) 与 §16。
>
> 这是一份「可解释、可配置、可单测」的间隔复习规则，不是医学或临床模型。默认间隔受到艾宾浩斯遗忘曲线的启发，但孩子真实的记忆差异仍需要老师观察与后续数据验证。

---

## 1. 设计目标

1. **不刷题**：在「刚刚快要想不起来」的时候复习，而不是重复已经会的，也不是等到全忘光。
2. **不惩罚**：答错不扣星星、不结束游戏；只是把这道题降一级，十分钟后再见，并在当次练习后段重排。
3. **有上限**：每天新学有额度、复习有上限，重复进入不会无限灌新词。
4. **可解释**：老师能在后台看到每道题为什么出现在今天（到期 / 新学 / 补弱）、是什么题型、下次什么时候到期。
5. **可单测**：调度器是纯函数模块，不读文件、不取系统时钟、不改入参；同样的输入必得同样的结果（传入同一个 RNG）。

---

## 2. 每个「学生 × 知识点」的记录

`progress` 数组中的每条记录代表一个孩子对一个知识点的记忆状态：

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `studentId` | string | 孩子 id |
| `knowledgeId` | string | 知识点 id |
| `level` | 0–6 | 0 = 还没学；1–6 = 记忆等级 |
| `dueAt` | ISO string \| null | 下次应复习的时刻（UTC ISO 字符串，展示时按设置时区） |
| `learnedAt` | ISO string \| null | 第一次学会的时刻；用于计算今天已经学了多少个新词 |
| `lastSeenAt` | ISO string \| null | 最近一次作答时刻 |
| `correctCount` | number | 累计答对次数（记录用，不用于排名） |
| `wrongCount` | number | 累计答错次数（优先级用） |
| `streak` | number | 连续答对次数（补弱排序用） |

新知识点的空白记录由 `createRecord(studentId, knowledgeId)` 生成：

```js
{ studentId, knowledgeId, level: 0, dueAt: null, learnedAt: null,
  lastSeenAt: null, correctCount: 0, wrongCount: 0, streak: 0 }
```

**level 0 的未学词不进入到期复习**。`isDue(record, now)` 要求 `level ≥ 1` 且 `dueAt ≤ now`。
新学答错时会给 `dueAt = now + 10 分钟`，但它仍是 level 0，所以只会继续作为「新学候选」（并由当次弹窗重试），不会被当成复习。

`maxLevel` 默认等于 `intervalsDays.length`（默认 6）。v1 后台默认展示 6 级；API 允许 1–12 级，`gradeAnswer` 会把等级限制在 `[0, maxLevel]`。

---

## 3. 一次作答怎么改变记忆状态

核心函数：

```js
gradeAnswer(record, correct, {
  now, studentId, knowledgeId,
  intervalsDays = [1, 2, 4, 7, 15, 30],
  maxLevel = intervalsDays.length,
  wrongDelayMinutes = 10,
  timeZone = 'Asia/Shanghai',
})
```

默认间隔 `intervalsDays = [1, 2, 4, 7, 15, 30]`（单位：天）。

### 3.1 答对

| 作答前 level | 作答后 level | `dueAt` |
| --- | --- | --- |
| 0（未学新词） | 1 | 上海本地今天 00:00 + intervals[0] 天 = 次日 00:00 |
| 1 | 2 | 本地今天 00:00 + intervals[1] 天 |
| 2 | 3 | 本地今天 00:00 + intervals[2] 天 |
| 3 | 4 | 本地今天 00:00 + intervals[3] 天 |
| 4 | 5 | 本地今天 00:00 + intervals[4] 天 |
| 5 | 6 | 本地今天 00:00 + intervals[5] 天 |
| 6（已封顶） | 6 | 本地今天 00:00 + intervals[5] 天 |

形式化：

```text
nextLevel = (before === 0 ? 1 : min(maxLevel, before + 1))
dueAt     = dueAtAfterLocalDays(now, intervals[nextLevel - 1], timeZone)  // 本地今天 00:00 + N 自然日
```

- 第一次答对（level 0→1）时写入 `learnedAt = now`；
- `correctCount += 1`；`streak += 1`；`lastSeenAt = now`；
- 其它计数不变。

**新学通过后 `level=1` 且 `dueAt` = 上海本地明天 00:00**（例如 12-22 20:15 答对 → 12-23 00:00）；明早任何时间打开都算到期。答错仍精确 `+10 分钟`，不按自然日化。

### 3.2 答错

| 作答前 level | 作答后 level | `dueAt` |
| --- | --- | --- |
| 0（未学新词） | 0 | `now + 10 分钟` |
| 1 | 1（已学最低保留 L1） | `now + 10 分钟` |
| 3 | 2 | `now + 10 分钟` |
| 6 | 5 | `now + 10 分钟` |

- 形式化：`nextLevel = before === 0 ? 0 : max(1, before - 1)`；
- `wrongCount += 1`；`streak = 0`；`lastSeenAt = now`；
- **不会清空 `learnedAt`**，已经学过的词不会掉回「新词」；
- 未学新词答错仍是 L0，不扣 `learnedAt`，也不消耗当天新学名额。

> 重要：在实现中，**答错和之后答对是两次独立作答**。第一次答错会立即降级并写入 +10 分钟的到期；如果孩子后来（在同一会话后段）答对这道题，会再按答对规则从「降级后的 level」升一级并重算正常间隔。例如 L4 答错 → L3（10 分钟后再见），复考答对 → L4（7 天后）。这既保留了答错当次的影响，也不把孩子永远按在低等级。

### 3.3 时间计算

- `addDays(now, n)` = `now + n × 24h` 的 UTC 毫秒数（不依赖机器本地时区）；
  对默认 `Asia/Shanghai`（无夏令时）来说就是自然的「n 天后」。
- 分钟级错题延迟用 `wrongDelayMinutes`（默认 10，API 可设为 1–180）。
- 比较到期使用**闭区间**：`dueAt <= now` 即算到期。
- 所有时间存储为 UTC ISO 字符串，展示和「今天」判断按设置时区。

### 3.4 为什么不是「对一次升一级、错一次清空」的简单积分

等级表示的是**下一次见面的合适间距**，不是一个分数：

- 答对升级 → 间距拉长（1→2→4→7→15→30 天），避免过度复习；
- 答错降级 → 间距缩短到下一级，并加一个 10 分钟级别的短期重试；
- 已学词答错最低 L1，新词答错保持 L0，避免把「不会」误标成「忘了」或直接清空。

---

## 4. 组卷：`buildSession(studentId, ctx)`

这是**唯一**的组卷入口：首页任务概要、进入游戏、后台今日计划预览都调用它（服务端封装见 `server/app.mjs` 的 `buildPlan`）。

```js
buildSession(studentId, {
  knowledge,      // 全部知识点
  progress,       // 全部进度（函数内部只取该学生的）
  settings,       // dailyNew, reviewLimit, intervalsDays, timeZone...
  now,            // 可注入；默认 Date.now()
  rng,            // 可注入的随机函数；默认 Math.random
})
```

### 4.1 输入检查与范围

- `knowledge` / `progress` 是数组，不修改它们；
- 不存在的知识点进度忽略；`progress` 里同一知识点重复时以 `Map` 的最后一条为准；
- 只选**当前存在**于 `knowledge` 的词；
- `dailyNew` / `reviewLimit` 会被夹到非负整数；默认 `dailyNew=3`、`reviewLimit=4`。

### 4.2 ① 到期复习（due ≤ now）

1. 从该学生 `level ≥ 1` 的记录中筛出 `dueAt` 可解析且 `dueAt ≤ now` 的词；
2. 排序（越靠前越优先）：
   1. **逾期越久越前**：`now - dueAt` 降序；
   2. 逾期相同：**累计错误次数多**者前；
   3. 再相同：**等级低**者前（更不稳）；
   4. 最后按 `knowledgeId` 字典序，保证结果稳定；
3. 最多取 `reviewLimit` 个。

这正是后台到期分布里「已到期」的那批。

### 4.3 ② 新学（不超过每日上限）

1. 找还没有 `level ≥ 1` 记录的知识点（没有记录，或记录是 level 0）；
2. 计算今天已经学会的新词数：

```text
learnedToday = count(level ≥ 1 且 dayKey(learnedAt, timeZone) === dayKey(now, timeZone))
newQuota = max(0, dailyNew - learnedToday)
```

3. 新词候选的排序：
   - 先按 `difficulty`（1 入门 → 3 挑战）升序；
   - 同难度下，**老师最近添加的在前**（`createdAt` 降序）；
   - 再按 `id`；
4. 为了不让孩子一口气只学同一种语言，候选分成汉字/英文两个队列，然后**尽量交替**取（起始语言由两个队列队首按上述排序谁更靠前决定；一侧取完后另一侧继续），直到 `newQuota` 个；
5. 所以：**同一天反复进入游戏，新学数不会恢复**；第二天（按设置时区过零点）`learnedToday` 清零，额度才恢复。

> 注意：这里「已学会」按 `level ≥ 1` 算。当天答错的新词仍是 level 0，不扣额度，会继续出现在新学候选里。
> 「补弱」不等于「新学」：补弱只能从已学（level≥1）的词里选。

### 4.4 ③ 余量补弱（只补空位）

只有到期复习**不足** `reviewLimit` 时才启动：

- 候选：已学（`level ≥ 1`）、**未到期**（不在今天的 `dueAll` 里）、且不在已选复习里的词；
- 弱项分数：

```text
weakness = wrongCount × 4
         + max(0, 3 - level) × 2
         + (streak === 0 ? 1 : 0)
```

- 按 weakness 降序；相同则 `lastSeenAt` 更早者（更久没见）优先；再相同按 id；
- 依次补到 `reviewLimit` 满或候选耗尽；
- 这些词的 `reason = 'weak'`，在后台显示为「补弱复习」，**不挤掉到期词**，也不会让总数超过复习上限。

### 4.5 ④ 题型分配 + 打乱混排

**题型分配**（v4，在打乱之前，按 raw 顺序）：

- 每个选中的 plan item 独立用同一个 `rng` 抽 `rng() < 0.5 ? 'listen' : 'speak'`。两种语言共用同一套新题型，不再有按语言轮换的游标，也不再产出 meaning/emoji/pinyin。
- listen = 听音找字/词（只播 TTS，4 个同类型文字选项，中文优先避同音）；speak = 看词读音（只显示词文字，SpeechRecognition 判定通过才过）。规则、ASR 判定和老师确认降级见 [QUESTION-TYPES.md](QUESTION-TYPES.md)。

**打乱**用可注入的 `rng`（Fisher–Yates）；相同 RNG 得到相同结果，所以单测可复现。服务端每次进入游戏用新的随机 seed，所以**每次顺序都可能排列组合**。

**相邻回避**（`arrangeMixed`）是一个带回溯的约束搜索：

1. 最高优先级：相邻两项 `questionType` 不同 **且** `language` 不同；
2. 如果做不到（例如素材里只剩同一种语言）：只要求 `questionType` 不同；
3. 仍做不到（某个题型数量数学上必然相邻）才允许相邻相同；
4. 软偏好：优先错开 `mode`（新学/复习），并先安排剩余数量最多的题型/语言，减少走进死路；
5. 有节点预算上限，但单次会话规模很小（默认上限 3 新 + 4 复习），回溯足够完成任务；失败时退回洗牌，不丢题。

`knowledgeId` 在一次计划中**不会重复**（到期、补弱、新学彼此不重叠）。因此「不连续同一题」天然成立。

### 4.6 返回的计数

```js
counts: {
  total,            // items.length
  new,              // 新学选择数
  review,           // due + weak
  due,              // 到期复习数
  weak,             // 补弱数
  dueAvailable,     // 符合条件的到期总数（可能 > due）
  newAvailable,     // 今天剩余新学额度
  learnedToday,
  dailyNew,
  reviewLimit,
}
```

**总题数 = 到期（最多 reviewLimit） + 补弱（补足上限） + 新学（最多剩余 dailyNew）**，即不超过 `reviewLimit + newAvailable`；当可用的到期/补弱词不够时（新学生、词库小、或全部已学完）会自然少于上限。题面里的「复习上限 + 新学数」是上限而不是必须凑满的硬指标。

### 4.7 一个例子

以预置数据、`Asia/Shanghai` 时区、默认间隔为例：

- **豆豆**（还没有任何已学词，每日新 3 / 复习上限 4）
  - 到期 0 个 → 补弱 0 个 → 新学候选按「难度 + 新添加优先 + 语言交替」取 3 个；
  - 豆豆第一次进入是 **3 个新学**。新学第一个词答完后（当天）再进入：`learnedToday=1`，剩余新学 2 个；学完后当天再进入：`learnedToday=3`，新学 0，只可能从刚学过的 3 个词里补弱复习（不超过 4）。
- **糖糖**（已学 6 个，其中 4 个已经到期；每日新 3 / 复习上限 4）
  - 4 个到期正好填满复习上限 → 不补弱 → 再取 3 个新学 → **共 7 题**（4 复习 + 3 新学）。
- **小满**（已学 12 个，其中 6 个已到期，逾期从 20 天到 18 小时不等；每日新 3 / 复习上限 4）
  - 从 6 个到期中按「逾期久 → 错误多 → 等级低」取前 4，达到复习上限 → 不补弱 → 取 3 个新学 → **共 7 题**；其余 2 个到期词本次不选，留到下次。
- **后台刚新增一个简单词「彩虹」**：`difficulty=1` 且 `createdAt` 最新，同难度里排到最前；糖糖当天还有 3 个新学额度，所以在今日计划的新学里能看到「彩虹」；而当天已用完 3 个新学名额的豆豆不会再被灌新词（会看到复习/补弱，而不是更多新学）。

### 4.8 时区 / 日期边界

`dayKey(timestamp, timeZone)` 用 `Intl.DateTimeFormat('en-CA', {timeZone, year, month, day})` 得到 YYYY-MM-DD。测试覆盖：

- `2026-01-01T15:59:59.999Z`（上海 1 月 1 日 23:59:59）→ `2026-01-01`；
- 1 毫秒后 `2026-01-01T16:00:00.000Z`（上海 1 月 2 日 00:00:00）→ `2026-01-02`，每日新学额度恢复；
- `dueAt == now` 算到期，`dueAt == now + 1ms` 不算；
- 非法时区 `Mars/Olympus` 会抛 `RangeError`，非法时间会抛 `TypeError`，不静默产生 `NaN`。

时区默认 `Asia/Shanghai`，可在 `PATCH /api/admin/settings` 修改并持久化；后台记忆曲线页会显示当前时区。

---

## 5. 当次会话里的答错重排

调度器只负责「此刻该考什么集合」；一次进入游戏后的**队列顺序**由客户端 `src/lib/game.ts` 的 reducer 维护：

1. `POST /api/session` 返回打乱后的 `items`；客户端 `queue = items[0..n-1]`，当前队首放在棋盘上，一次只显示一颗发光知识果。
2. 蛇头碰到知识果时：
   - 新学：知识卡 → 听音找字/看词读音（随机）；
   - 复习：直接听音找字/看词读音（随机）。
3. **答错**立即提交 `POST /api/answer`（`correct:false`）：
   - 若当前是**新学**：不移动队列，弹窗里温和提示、重试，直到答对；
   - 若当前是**复习**：弹窗提示「先去队伍后面排个队」，约 2.2 秒后关闭；reducer 把当前项从队首移到队尾（只有一道时仍是它自己），把下一项的知识果放到新的随机空闲格；
   - 队列数据不会被修改：就是同一次会话的尾部。
4. **答对**提交 `correct:true`，服务端按 3.1/3.2 改变等级/到期；客户端只有在点击「啊呜一口，吃掉它！」后才：
   - 当前项真正移出队列；
   - 蛇身加长一节、饱食度 +1；
   - 生成下一颗知识果，或进入「吃饱回窝」。
5. 因此「答错 → 后段重排 → 最后答对」会形成两次作答记录；`wrongCount` 增加一次，等级先降，后来答对再按当时等级升。当次练习不会因答错结束。
6. **v4 的 speak 例外**：读错/ASR 失败在 `SpeakPrompt` 本地显示「再读一次」，**不调用 `/api/answer` 错答、不降级、不把题移回队尾**；通过（或老师明确点「老师确认读对」）才走原有 correct:true 提交。听音题错选仍按上面的复习题重排/新学重试逻辑。

**为什么客户端队列不持久化**：v1 每次进入游戏都重新调用 `buildSession`；已答对的进度立刻落盘，刷新/重进时不会丢，但正在进行的「这一轮队列顺序」会重新生成。这是有意的 v1 简化，也是可能升级为服务端会话快照的地方。

---

## 6. 为什么不是简单随机

| 工作 | 简单随机 | 本项目的 `buildSession` |
| --- | --- | --- |
| 记不住的词 | 与已掌握词机会相同，甚至一直抽不到 | 错误多、等级低、逾期久优先；到期不足时补弱 |
| 快忘的词 | 由运气决定，可能错过最佳复习点 | `dueAt ≤ now` 必进候选；逾期越久越前 |
| 每日新学 | 可能随机到很多未学词，超过预期 | 扣减 `learnedToday`，绝不超出当日额度；第二天恢复 |
| 同一天重复进入 | 会不断给新词，负担不可预测 | 新学额度当天用尽后停止灌新词，只保留合理的复习/补弱 |
| 题序 | 可能连出同一题型/语言 | 听音/看词随机分配，洗牌 + 回溯尽量避开相邻同题型/同语言（不再保证严格语言交替） |
| 错题 | 可能立刻再抽到导致挫败，或不考了 | 当前弹窗温和重试（新学），复习题移回队尾，降级并 10 分钟后再到期 |
| 老师可解释性 | 「随机的」 | 后台预览每题是 到期 / 新学 / 补弱、什么题型、为什么 |

简单随机不是不能用，而是**不足以保证间隔复习的节奏、每日上限的公平约束，以及错题的重新安排**。本调度器把这几件事显式化：

- `level` 是「下次间隔的档位」，不是分数；
- `dueAt` 是唯一决定「今天考不考」的钟表；
- `dailyNew` / `reviewLimit` 是孩子每天的预算；
- `wrongCount` / `streak` / `lastSeenAt` 是预算内排队的小原则；
- 随机只负责**顺序的排列组合**，不负责「考什么」。

---

## 7. 配置、持久化与后台对应

- 默认：
  - `intervalsDays = [1, 2, 4, 7, 15, 30]`
  - `wrongDelayMinutes = 10`
  - `timeZone = "Asia/Shanghai"`
  - 每个孩子 `dailyNew=3, reviewLimit=4`
- 后台「记忆曲线」可以修改间隔并保存（校验：1–12 级、全部为正数且从小到大；当前界面用 1–365 的整天数输入，默认 6 级）；修改会立即影响**之后**的作答所计算的 `dueAt`，已经写入的 `dueAt` 不会自动重算（这是 v1 简化）。
- 后台「今日计划」可以单独调整每个孩子的 `dailyNew` / `reviewLimit`；保存后预览立即重算。
- 后台「词库」「学生」的新增/编辑/删除均直接写 `server/data/db.json`；刷新或重启 Node 服务后数据仍在。
- 重置演示数据会恢复：51 个知识果（30 个汉字（原 21 + 9 新字）+ 21 英文）、3 个孩子（豆豆/糖糖/小满）、预置进度与记录、默认间隔。
- **中文词表修订（`HANZI_DATASET_REVISION = hanzi-dou-2026-12-22`）**：预置的 21 个新汉字固定顺序 `豆 小 点 勺 工 厂 问 高 气 面 刀 分 开 出 长 多 少 半 关 入 弓`（h01..h21），21 个英文词原样保留；新汉字全部是新学候选。旧 `db.json` 首次加载时 `migrateChineseKnowledgeRevision` 替换所有 `type:'hanzi'`（含老师自建），清掉旧汉字的 progress、records、reward stickers / daily.readRewarded / reward log 引用；英文进度、星星、装扮、`highestStageIndex` 不动。`knowledgeRevision` 标记保证只做一次，之后老师新加的汉字不会在重启时被清掉。seed 换新后仍保留糖糖 6 星/阶段1、小满 12 星/阶段1 的既有成长（贴纸只保留英文 4/7 张）。
- **v4.1 九字追加**：`HANZI_EXPANSION_REVISION` 的 `migrateHanziExpansion` 只给已有 DB 追加缺的 六 七 牛 四 五 八 果 山 大（h22–h30；id 冲突用 h_expand_*）；不删除/不覆盖旧词、progress、records、奖励；幂等。新的 seed 为 51 词（30 汉字+21 英文）；扩展测试另有 3 个汉字 → 54 词。原 `HANZI_DATASET_REVISION` 不变，旧破坏性换库迁移不会重跑。
- **自动注音 + 中文释义/例句**：后台词条表单在 word/type 变化后 debounce 520ms 调 `GET /api/lookup?type=hanzi|english&word=`；输入框显示「识别中…」，成功一起写 phonetic、meaning、example（另有 `exampleTranslation` 仅提示），并按字段保护老师手改值；改 word 会清空重算，切换 type 立即清三项旧值；点 `lookup-again` 只补未手改的字段，清空则解除该字段保护；失败在字段下友好提示不阻塞老师手填保存。`server/pronounce.mjs` 语音部分仍为 `pinyin-pro` / `LOCAL_IPA` / `ipa-cache.json` / `api.dictionaryapi.dev`；`server/xinhua.mjs` 为中文释义主源（word.json 单字 / ci.json 多字，`xinhua-cache.json` 30 天，安装见 [XINHUA.md](XINHUA.md)）；`server/lexicon.mjs` 编排中文新华 → 本地 49 词 → 有道，英文本地 → 有道，`lexicon-cache.json` 成功 30 天 / 失败缓存 5 分钟。`fillMissingPronunciations` 只补空值，不覆盖老师值。完整规则见 [LEXICON.md](LEXICON.md)。
- 词语排序中「老师最近添加的在前」使得**新加词当天就能进入有余量的孩子的计划**；如果当天该孩子的新学额度已用尽，则不会灌新词，只会在第二天进入新学候选。

---

## 8. 测试矩阵（`tests/scheduler.test.mjs`，22 个）

| 组别 | 覆盖点 |
| --- | --- |
| 时区边界 | 上海午夜的毫秒边界、UTC 对照、非法时区/时间 |
| 新词升级 | L0→L1、`learnedAt`、`dueAt=+1d`、不改入参 |
| 答对推进 | 1→2 用 +2d、5→6 用 +30d、封顶仍 +30d、自定义间隔索引 |
| 答错降级 | 4→3、1→1、0→0、10 分钟、`streak`/`wrongCount`、不丢 `learnedAt` |
| 到期筛选 | `level≥1`、`due≤now`、逾期久优先、同逾期错误多优先、恰好到期 |
| 复习上限 | 到期 + 补弱总数不超上限、不重复、补弱不挤到期 |
| 每日上限 | 今天已学不重复灌、次日配额恢复、跨午夜边界 |
| 新学排序 | 难度优先、同难度新添加优先、语言交替、新添加词入选 |
| 去重混排 | 无重复题、相邻题型不重复、语言尽量交替、约束无解时不丢题 |
| 边界/健壮性 | 0 新词、空词库、全学完、非法输入、纯函数/幂等/换 seed 换顺序 |
| 题型 | 只有 listen/speak 合法、旧类型不再生成、多 seed 两类都出现；旧记录标签仍可显示 |

API 测试在 `tests/api.test.mjs`（11 个）覆盖：健康检查/首页概要、会话生成、新学答对与限额、新学答错保持 L0、复习答对/答错、词库 CRUD 与级联删除、学生 CRUD 与个性设置、记忆曲线设置校验与生效、重置、JSON 持久化、错误语义。

游戏状态机测试在 `tests/game.test.mjs`（11 个）覆盖：`START/STEER` 逐格转向与禁止掉头、蛇头碰果先停下弹窗不先吃、`CONSUME` 后才饱食度+1/蛇身+1、复习答错 `REQUEUE` 移回队尾、撞墙与自撞的温和重置，以及最后一口后的 `homecoming → sleep → summary`。

浏览器 e2e 在 `tools/e2e.mjs`（76 项检查）与 `tools/layout-check.mjs`（81 项检查），覆盖真实 UI 与 Chrome 行为；结果见 `docs/e2e-report.json`、`docs/layout-report.json`。

v2 的 e2e 在 `tools/e2e-v2.mjs`（76 项）与 `tools/layout-v2.mjs`（86 项），结果见 `docs/e2e-v2-report.json`、`docs/layout-v2-report.json`；完整数据模型与约束见下。

---

## 9. 局限与下一步

- v1 的间隔是「每个 level 一个固定天数」，没有 FSRS 那种根据每次作答估算记忆稳定性的自适应参数；
- 「今天学过的词当天不重复新学」按 `learnedAt` 自然日计算；跨时区或手动改时区可能出现一天边界偏移，需要老师知晓；
- 修改间隔不会回溯更新已经写入的 `dueAt`；这是为了避免老师调参把当天计划搅乱，下一步可提供「按新曲线重算所有未到期项」的显式操作；
- 一次会话的最长队列是 上限相加；v1 没有服务端会话快照，刷新会重新组卷（已学进度不会丢）；
- `SpeechRecognition` 是实验性浏览器能力；v4 的 speak 题用它作通过条件，不支持/被拒/无麦克风/超时/无结果有中文提示、可重试与**明确的老师确认降级**（记录带 `speechFallback`），不会静默通过。e2e 用注入的 SpeechRecognition mock（`tools/speech-mock.mjs`）验证，真实麦克风/识别质量需人工手测；
- 后续可加：按分类/难度的老师可调节奏、记忆等级的历史曲线、导出学习记录、多端点同步、PWA 离线。

---

## 10. v2 成长与奖励模型（`shared/growth.ts`）

### 10.1 学生上的 `rewards`

`student.rewards` 是持久化的纯数据：

- `stars`（可花的余额）、`totalStarsEarned`（历史总获得，用于结算 +星）
- `stickers: knowledgeId[]`（永久贴纸；level≥1 即拥有）、`ownedCostumes`、`equipped: {hat, face, neck, back, color}`
- `highestStageIndex`：历史最高成长阶段；所有展示和升级判断都只看**已掌握知识果数**和 `highestStageIndex`，不会因为调高阈值、删词或贴纸减少而回退。
- `daily: {date, completed, rewarded, readRewarded[], loginSeen, loginSurpriseId, sevenStamps[], sevenCycles, lastGoalDate, streakDays, bestStreak}`
- `combo: {count, best}`、`log[]`（每条奖励 / 解锁都有记录，后台最多显示 220 条跨学生日志）

`settings.rewards` = `{growthThresholds:[0,5,15,25,35], dailyGoal:3, starRules:{correct:1, read:1, dailyGoal:2, sevenDayBonus:3, rainbow:1, combo:1, login:1}}`。后台改任何一项都校验为整数/非负/阈值递增；每日目标 1–20；规则 0–20（单测覆盖非法值）。

### 10.2 五个阶段（默认阈值）

| index | id | 名字 | 达到所需已掌握 | 小窝解锁 |
| --- | --- | --- | --- | --- |
| 0 | sprout | 绿芽小蛇 | 0 | — |
| 1 | bloom | 花环小蛇 | 5 | 小花圃、暖光小灯 |
| 2 | scholar | 学者小蛇 | 15 | 小树苗、读书小垫 |
| 3 | starlight | 星光小蛇 | 25 | 星星毯、小书架 |
| 4 | dragon | 知识小龙 | 35 | 金风铃、知识小旗 |

每个阶段有独立 `palette {light, body, dark, outline, belly, accent}`；`getSnakePalette(stageIndex, equipped.color)` 再应用颜色装扮。外形由 `GrowthHeroSnake`（首页/结算/装扮预览）与 `SnakeBoard` 内 `SnakeHeadArt` + CSS 变量（游戏）共同实现：体型/头部比例、花纹、花环、圆眼镜、星形斑点、星星披风、龙角与胡须。`highestStageIndex = max(previous, computeStageIndex(masteredCount, thresholds))`；`normalizeRewards` 只保留已拥有且槽位正确的装备。

### 10.3 奖励顺序（`applyAnswerRewards`，每一步都带回 `rewardSummary`）

一次 `POST /api/answer` 在同一个事务内：

1. 已有的 `normalizeDaily`（跨自然日清理当日 completed/rewarded/readRewarded/loginSeen，**保留** sevenStamps/streak）。
2. 按原调度器 `gradeAnswer` 更新 progress / record。
3. 答对：`+starRules.correct`；`combo.count+1`，若为 3 的倍数则 `+combo` 星；`rainbow===true` 时 `+rainbow` 星；新贴纸加入 stickers；`daily.completed+1`。
4. 首次达到 `dailyGoal`：`daily.rewarded=true`、`+dailyGoal` 星、更新 `streakDays`（昨天有记录则 +1，否则 1；bestStreak 取最大）、`sevenStamps.push({date, emoji})`。
5. `sevenStamps.length` 达 7：发 `+sevenDayBonus` 星，`sevenCycles+1`；下一轮第一次完成目标时清空重新开始。**断签不清空已得贴纸**，也不重置连续天数为负/扣星。
6. 答错：不扣星、无罚时；只清空 combo 当前计数（best 不动）。
7. 写回 `student.rewards`；若 `stageIndex > previousHighest`，summary 里有 `stageUp {fromName,toName,toEmoji,unlockedHomeItems}`，由全局 `celebrateGrowth` 总线弹出全屏 `stage-celebration`；首页和结算直接读最新 rewards。

其他奖励：`applyReadReward` 每个知识点每天首次读得 `starRules.read`（不写答题记录，不动每日目标）；`applyLoginReward` 每天首次固定轮转惊喜 `surpriseForDay(dayKey, studentId)`（按日期序数 + FNV hash 选 1/6，**不是随机抽奖**）并得 `starRules.login`，重复调用 `alreadyClaimed:true` 不加星。`buyCostume` 要星星足够、扣星、加入 owned、自动装备对应槽；`setEquipped` 只能穿已拥有且槽匹配的装扮。

初始学生 `createRewardsState` 按已学贴纸数发等量欢迎星（糖糖 6 / 小满 12）；已有 rewards 的迁移不会重复发。`normalizeRewards` 不允许把 `highestStageIndex` 降下来。

### 10.4 迁移 / 持久化

- 仍 `db.version === 1`（v1 测试契约）。`server/migrate.mjs` 在 store 载入时检查：缺 `settings.rewards` 补默认；每个学生缺 rewards 时用 `normalizeRewards(undefined,{masteredIds, thresholds,...})` 生成；缺 `avatarImage` 补 `null`；有 rewards 的只修结构不重发欢迎星。`changed` 才原子写回，所以启动一次后再次载入无变化。
- 新字段兼容 v1 API：旧表 `progress` 不动；旧 `mastery` 仍按原口径；v1 的 44 个测试仍通过。
- 删知识果时同步清掉所有学生 `rewards.stickers` 里该 id 与 progress，但**不降低**已达到阶段；删学生随学生对象自动删 rewards，旧头像文件清理。重置演示数据恢复默认设置与预置 rewards。

## 11. 两个新玩法（`src/lib/minigames.ts`）

两个玩法都先 `createSession(studentId)`，首页 / 游戏 / 后台显示的今日任务来自同一个 `buildSession`，所以不会另起一套题库或重复灌词。两者答对都调同一 `POST /api/answer`（记忆配对：`mode: pair.mode`，`questionType: pair.questionType`；听音摘果：`questionType:'listen'`, `mode: target.mode`），于是记忆曲线、贴纸、每日目标、星星、成长全部一致；**错配/答错都没有任何惩罚**。

- **记忆翻翻乐**：从 `plan.items` 取前 `memoryPairCount = min(4, available)` 对，不足 3 对给出温和 blocked 提示。`buildMemoryRound(items, rng)` 对每对生成一张 `word` 卡（显示单词 + 音标/英文音标）和一张 `match` 卡（`matchField` 偶数位 `meaning`、奇数位 `emoji`；汉字始终 meaning），用可复现的 `shuffleWithRng` 洗牌。`isMemoryMatch` 必须同 `pairId`、不同 `kind`；`memoryProgress` 计数。配错 820ms 后翻回，不提交 `/api/answer`；配成 620ms 后提交正确回答并计入 reward。全部配完成显示 `memory-complete`，可 `memory-again`（重新取今日队列）或去听音摘果。
- **听音摘果**：`listenRoundCount=min(4, available)`，每轮 `buildListenRound(item, bank, index, rng)` 取 4 个不重复、同语言**文字**选项，正确项保留目标 `knowledgeId`。v4 起全部 `displayMode='word'`（不再有 emoji/图片选项：英文也不再偶数轮听音选图），中文干扰项优先避开同音。TTS 读目标词（`speakText` / `speechLang`）；答对（`questionType:'listen'`）才加星、才推进下一轮；答错会提交 `correct:false` 记入记忆曲线但温和可重试、不扣星。4 个完成显示 `listen-complete`。

`tests/minigames.test.mjs` 覆盖：随机可复现、成对数量与可用性、配对判定（同对/不同类）、进度、选项不重复同语言、选图/选词轮换等。

## 12. 本地头像（`server/app.mjs` + `src/admin/AvatarUploadModal.tsx`）

- `student.avatar` 是 v1 emoji，永不删除；新增 `student.avatarImage: string | null` 存 `/uploads/avatars/avatar-<uuid>.(jpg|png|webp)` 相对 URL。
- 前端只接受 `image/jpeg|image/png|image/webp`，>5MB 或解码失败中文报错；用 `Image` + canvas **居中裁成 1:1、缩到 256×256**、白底导出 JPEG 质量 0.86 作为预览，确认后才 `POST /api/admin/students/:id/avatar {dataUrl}`。拖拽和 `<input type=file>` 都走同一处理。
- 服务端按 data URL 解码，校验 MIME 前缀、base64、原图 ≤5MB 与 magic bytes（JPEG/PNG/WebP；格式与声明不符拒绝），唯一文件名原子写入 `server/data/uploads/avatars/`（`dataFile` 同目录，测试用临时目录）；`db.json` 只写相对路径。替换 / 恢复默认 / 删学生时清理旧文件（`safeRemoveAvatar` 只删该目录内文件）。`DELETE /api/admin/students/:id/avatar` 把 `avatarImage` 置 null。
- `GET /uploads/avatars/:file` 静态提供同源本地文件（阻止路径穿越）。`/api/health` 仍 200；重启 Node 后文件与角色头像仍在。
- 所有展示经 `AvatarFace`：有图且加载成功渲染 `<img>`，`onError` 自动回到 `student.avatar` emoji；容器都是圆角裁切。用了它的位置：首页档案卡 + 启动卡、游戏顶栏、结算、次级页面头图、图鉴/装扮孩子切换、后台学生列表/编辑预览/成长档案/今日计划/记忆曲线/学习记录。上传入口：后台学生卡头像下方「上传照片 / 更换头像」按钮 + 已上传时的「恢复默认」；弹窗里还有「恢复默认」/ 取消 / 确认保存，并明示「照片只保存在本机」。
- 测试：`tests/avatar-api.test.mjs` 覆盖 v1 缺字段迁移、上传、唯一文件、静态 GET、换头像清理旧文件、重启服务后仍读、非法类型/格式不符/超过 5MB 拒绝且不破坏旧头像、恢复默认、404。e2e 在后台用真实文件选择上传 fixture → 预览 256×256 → 保存 → 首页头像/刷新仍在 → 恢复默认。

## 13. 语音引导与按钮音效

### 13.1 按钮音效

- 全部音效在 `src/lib/audio.ts` 用 WebAudio 合成；`playSound` 同一声源有 28ms 节流门（`soundGateOpen(last, now)`），低 gain 的软 sine 音，不会叠爆音。音效开关 `setMuted` 写 `localStorage['xiaoshe.xuezi.muted.v1']='1'`，刷新仍记得；静音同时取消 `speechSynthesis`。
- `installUiClickSounds()` 在 App 根部挂 document 冒泡监听：`button, a[href], [role=button], summary` 的点击若不在 `.admin-app` 内且没有 `data-no-ui-sound`，且 80ms 内没有显式音效（React 处理器里 `playSound('click'|'pop'|'correct'…)` 先记了 lastSoundAt）→ `playSound('click')`；禁用按钮不响。快速连点只响一次。后台完全安静。`window.__AUDIO_LOG__` 记录每次 attempts 的 `{name,result:'play'|'skip',reason,at}` 供 e2e 探针。
- `button:active` / `.btn:active` 与现有 hover 同步给轻微 scale/亮度反馈（视觉反馈，不只是声音）。

### 13.2 引导语音

> **2026-12-22 主路径更新**：所有朗读已改为 **edge-tts 神经语音 MP3 → 真实 Audio 播放**；edge 15s 超时/断网/失败时服务端自动回退本机 `say` WAV，两者都失败且 `getVoices()` 非空时才用 speechSynthesis。以下依赖 `speechSynthesis` 的细节仅描述最后回退路径（队列、优先级、静音/引导隔离、文案和按钮边界仍全部适用）。

- **服务端 TTS（edge-tts 主、say 离线兜底）**：`server/tts.mjs` 用 `spawn` 参数数组调用 `python3 -m edge_tts --voice=zh-CN-XiaoxiaoNeural|en-US-JennyNeural --rate=… --pitch=… --text=<ttsText> --write-media=<tmp.mp3>`（guide 用 XiaoyiNeural/AnaNeural）（vendor 7.4.2 在 `server/vendor/edge-tts`；env `XIAOSHE_TTS_ZH_VOICE`/`XIAOSHE_TTS_EN_VOICE` 可改，备选 Xiaoxiao/Jenny/Aria），不过 shell。`GET /api/tts?text=&lang&rate=&kind=` → `audio/mpeg`（≤200 字、rate 0.5–1.5、kind∈word/listen/example/guide/other，否则400），头 `x-tts-engine: edge-tts`、`x-tts-voice`、`x-tts-kind`、`x-tts-rate`、`x-tts-pitch`、`x-tts-cache: HIT|MISS`、`x-tts-duration-ms`、Range 206。`edgeProsody(kind, rate)`：word/listen -29%/+0Hz（rate .78；.82 时 -28%）、example -15%/+0Hz、guide -6%/+8Hz（按 rate 缩放）。edge 25s 超时/失败调 `say -v Tingting|Samantha -r … -o aiff -- text` → `afconvert -f WAVE -d LEI16@22050` → `audio/wav`，`recentErrors` 记摘要；say 也失败才 503。缓存 `server/data/tts-cache/`：edge `sha256('edge-tts|text|lang|voice|rate|pitch').mp3`，say `sha256('say|text|lang|voice|rate').wav`；同请求 inflight 合并、temp→rename、finally 清理、命中不出网。`/api/tts/health` 始终200：`engine/edgeAvailable/edgeVoices/edgeGuideVoices/edgeKindProfiles/sayVoices/voices/selectedVoices/cacheCount/cacheComposition:{edge,say,total}/cacheVersion/edgeTtsVersion/engineChain/recentErrors/lastError/metrics/edgeProsody/pronunciation`。`server/prewarm.mjs` 在服务 listen 后 800ms 后台预热 51 词+51例句+14 引导句（v4.2 并发1，非 edge 补跑最多3轮；失败不阻塞、可重试，`XIAOSHE_TTS_PREWARM=0` 关；`server/index.mjs` 调用，不阻塞启动）。`tests/tts-api.test.mjs`（9）实测中英 MP3 响应头/时长、缓存/并发、安全、无引擎、edge失败回退真实 say WAV、全量 116（扩展词表 122）条预热集成断言；`tests/tts-engine.test.mjs`（6）用假子进程验证引擎选择/参数/都失败/prewarm 清单/旧 say 缓存不得挡住 edge 与换 voice/引擎换键。**2026-12-22 旧缓存修复**：edge key `sha256('edge-tts|text|lang|voice|rate|pitch')`、say key `sha256('say|text|lang|voice|rate')`；`cacheVersion='tts-cache-v3-clear-voice-slow-2026-12-25'` 首次启动删除旧 `.wav`+`.mp3` 并写 `.cache-version`（edge key 还含 version/voice/rate/pitch/ttsText）；先尝试 edge，只有 edge 不可用/本次失败才读 say 缓存；`/api/tts/health` 增 `cacheComposition:{edge,say,total}`、`cacheVersion`、`edgeTtsVersion`；prewarm 对落 say 的条目补跑一轮。
- **前端 Audio 后端** `src/lib/ttsAudioBackend.ts`：fetch `/api/tts?...&kind=…` → audio blob（MP3 主 / WAV 兜底）URL → `new Audio(url).play()`，onended 才回调队列 onEnd；`onStart`（play resolve）后才开始 2.5–15s 兜底，启动前 20s `startTimeoutMs`。`Audio.play()` 的 `NotAllowedError` 记 `blocked`（队列不丢、不报错），App 根部的 pointerdown/keydown/click 会解锁并在下一次手势重试同一 Audio；其它 TTS/audio 失败才回退 speechSynthesis（有 voices 才回退，否则 log `skip`）。真实播放探针 `window.__AUDIO_PLAY_LOG__` 记 `requesting/loaded/playing/ended/blocked/cancelled/tts-error/audio-error/fallback...` 以及 `url/bytes/voice/engine/cache/durationMs/duration/currentTime`；`engine` 取 `x-tts-engine`（edge-tts/say），e2e 断言首段真实播放是 edge-tts 并验证 `/api/tts` 资源 200。
- **自动注音**：见 §7 的「自动注音」和 §13.3；`pinyin-pro`、本地 IPA、dictionaryapi.dev 缓存都不改变词库校验；语音与按钮音效互不替代（`__AUDIO_LOG__` 仍只记录 WebAudio 短音）。

- `src/lib/guideController.ts` 是纯逻辑：`createGuideController({backend, storage, isMuted, isWordSpeaking, now, log,onChange})` 不依赖 DOM，单测用 spy 验证 `speak()/cancel()`、开关持久化、首次解锁、同一步去重、换步骤取消、静音优先、读词优先、不支持时退回、存储抛错兜底。
- **唯一语音队列 `src/lib/speechQueue.ts`（v2 听读修复，2026-12-22 改为 Audio 主路径）**：`speak()`、`ListenPage`、`LearnQuizModal` 与 `voiceGuide` 的 backend 都只经 `speech.ts` 的同一个 `speechQueue`。每次开始下一句前先 `backend.cancel()`，**等 140ms 再调用 `backend.speak`**（现在主路径是 fetch `/api/tts` → Audio.play；`speechSynthesis` 只在失败且 getVoices 非空时回退）；`onStart`（Audio play resolve）后按 2.5–15s 播放兜底，启动前另有 20s `startTimeoutMs`；`onError` 只记 `skip/speech-error` 日志，不 console.error。优先级 `guide 1 < auto 2 < manual 3`：手动点读会抢占当前引导并丢掉过期的排队引导；低优引导不会打断正在播放的词，而是排队等它读完（若 controller 判断 `isWordSpeechActive` 则不排队/由 GuideBanner 重试）。同级/低优请求排队不丢句，旧回调的晚到 `onend` 用 generation token 忽略。`cancelAll('muted')` 用于总静音；`cancelKind('guide')` 只清当前/排队的引导，**绝不触碰手动词/例句**。
- 浏览器壳 `src/lib/voiceGuide.ts` / `speech.ts`：`speechSynthesis` + `SpeechSynthesisUtterance` 可用才 `supported`；`speech.ts` 在 `voiceschanged` 后刷新音色缓存并在每次 speak 前重读列表，按 `utterance.lang` 选同语种 voice（中文优先常见女声）；**voice 列表为空时仍设置 `utterance.lang`**，绝不让 voice 选择阻止朗读。引导中文 rate **0.96**，pitch **1.10**；词/例句默认 rate **0.78**，pitch 1.0，volume 0.86。`speech.ts` `speak(text,lang,options)` 必带 `kind/source/key`，`lang` 由 `knowledge.type` 决定（汉字 zh-CN，英文 en-US），并在统一 `window.__VOICE_LOG__` 记 `text/lang/kind/source/key/action/reason`；引导入口由 `voiceGuide` 统一标 `lang:'zh-CN'`。`voiceGuide` 仍负责开关、解锁、引导去重/重听文字；`getMuted` 独立于引导开关：`speak()` 只检查总静音与支持，不检查语音引导开关。`speech.ts` 订阅 `subscribeMuted`：静音时 `queue.cancelAll('muted')`；关语音引导只调用 `cancelGuideSpeech()` → `cancelKind('guide')`。
- `GuideBanner` 组件是「画面可读文字 + 自动播报 + 听提示 +（有当前内容时）再听一次」：`useEffect` 按 `guideKey/text` 触发一次 `announceGuide`；遇到 `word-priority` 每 750ms 重试最多 5 次，绝不打断读词；改变 key/text 或卸载时 cleanup 调 `stopGuideSpeech()`。**v4（2026-12-23）语义**：`GuideBanner` 接受 `replay?:{text,lang,kind,key}`，学习卡→当前 word；**listen 题→当前目标词（kind=listen，key=quiz:replay-listen）**；**speak 题→`replay=null`，没有 `guide-replay`，绝不读目标词**（只有失败一次后的可选 `speak-hear-word` 是手动提示）；听音摘果→target word；记忆翻翻乐→翻第一张牌后该牌所属目标词（未翻牌隐藏）；首页/游戏草地/结算无当前内容不渲染。固定 `guide-hint`「听提示」才调用 `replayGuide()` 读 `guideController.current` 引导句。`window.__VOICE_LOG__` 记录 action/reason/text/lang/kind/source/key；`window.__XIAOSHE_VOICE__.snapshot()` 有 enabled/unlocked/current/muted/logCount；`window.__AUDIO_LOG__` 是音效探针，`window.__AUDIO_PLAY_LOG__` 是真实 Audio 探针。逐按钮应该播什么见 **`docs/AUDIO-MAP.md`**。
- 文案（按 `guideKey` 去重、≤25 字中文）：首页 `home:pick` / `home:start`；游戏 `play:scene`；新学卡 `quiz:learn`「先听一听，再大声读出来，读完点我读好啦」；**listen 题 `quiz:listen`「听一听，选出你听到的词/汉字」**；**speak 题 `quiz:speak`「看这个词，大声读出来」**（绝不包含目标词）；答对 `quiz:correct`「答对啦，小蛇长大一口！」/ 听音错 `quiz:wrong`「没关系，再想一想」；`ending:walk` / `ending:summary`；`memory:intro` / `listen:intro` 各一句玩法说明。
- 浏览器限制：自动播报必须在用户手势解锁之后（首次加载首页会只显示文字并记 `skip locked`）；`speechSynthesis` 不存在、无 zh-CN 音色、被系统/隐私策略拒绝、speak 抛错都**静默回退**（只留文字、重听仍可尝试），不显示错误、不阻塞答题；语音合成音色/速度取决于系统。
- **v4 按钮边界**：`learn-word`/`word-replay` 读 `knowledge.word`；`example-speak` 读 `knowledge.example`；学习卡的 `mic-button` 仍是非判定跟读；`read-ok` 不朗读。**listen 题**：进入 quiz 用 `learn:auto-listen`（kind=listen/source=auto）自动读目标词，`quiz-speak` 手动重读，`guide-replay` → `quiz:replay-listen`；4 个 `.quiz-option` 都是文字。**speak 题**：没有自动读目标词、无 `quiz-speak`/`guide-replay`/`quiz-option`，`SpeakPrompt` 的 `speak-mic` 开麦克风，`speak-hear-word` 只在失败一次后可选手动读正确读音（kind=word），`speak-teacher-confirm` 是老师显式降级（记录 `speechFallback:'teacher-confirmed'`）。顶部 `sound-toggle` 总静音、`voice-toggle` 只关步骤引导语；静音时全部不读，手动词也不例外的 `speak()` 会 skip/muted。

### 13.3 自动注音与读音缓存

- `server/pronounce.mjs`：汉字用离线 `pinyin-pro`（`toneType:'symbol'`，`长→cháng`、`长大→zhǎng dà`、`长度→cháng dù`），任意汉字/词组，不限 21 字；英文先查 `LOCAL_IPA`（21 个预置英文 + orange）→ 磁盘缓存 → 免费 `api.dictionaryapi.dev`；外发请求只含英文单词（URL 编码）、不带学生/进度。成功结果写 `server/data/ipa-cache.json`（gitignore），重启/重复查直接命中。失败返回 `{ok:false, phonetic:'', error:'…手动补一下'}`，绝不编造音标；非法输入 400 中文。
- `GET /api/lookup?type=hanzi|english&word=` → `{ok,type,word,phonetic,source:'pinyin-pro'|'local-ipa'|'dictionaryapi'|'cache'}`。`fillMissingPronunciations` 启动时只给空字段补拼音/音标，并把旧默认 banana 拼法 `/bəˈnænə/` 校正为 `/bəˈnɑːnə/`，不覆盖老师手动值。后台 WordEditor 的 520ms debounce、识别中占位、手动修正后停止覆盖、改文字重新识别、切换类型清旧值见 §7。
- **v3.1/v3.2 扩展**：同路由还返回 `meaning/example/exampleTranslation?/lexiconOk/meaningSource/exampleSource/sources/xinhuaEntryWord?`（旧 `phonetic/source` 兼容，`source` 仍读音来源）。**中文 meaning 主源=新华字典**（word.json 单字 / ci.json 多字；苹果 ci 缺词条从「苹」的［苹果］释义抽；过滤古代/姓/地名/器皿并去～；当前 26 常用词精选摘要）；未命中 → 本地 49 词 → 有道（只发 q=<word>）。英文仍本地→有道，去 n./v. 等标签。例句：新华高置信句→本地→有道，来源分标 `exampleSource`。`xinhua-cache.json` 30 天；`lexicon-cache.json` v3 成功30天/失败5分钟。完整见 [XINHUA.md](XINHUA.md)/[LEXICON.md](LEXICON.md)。
- 测试：`tests/pronunciation.test.mjs`（6）验证汉字多音字、本地 4+ 英文 IPA、未知词外发只含单词并缓存、重启命中、网络/404 失败友好、补全不覆盖手动值、`/api/lookup` 集成；`tests/knowledge-revision.test.mjs`（3）验证新 21 字/读音/英文保留、迁移清旧中文引用、星星与 highestStage 保留；`tests/tts-api.test.mjs`（9）、`tests/tts-engine.test.mjs`（6）与 `tests/tts-audio-backend.test.mjs`（6）覆盖服务端 edge-tts/say 引擎选择、MP3/WAV、缓存/并发、失败回退、旧 say 缓存隔离/全量 98 条预热集成与 Audio 后端。

## 14. v2 测试矩阵

- `tests/growth.test.mjs`（16）：阈值/阶段、五阶段与调色板、星星规则边界、连对/彩虹、每日目标、断签不清零、7 天礼与周期、登录惊喜固定轮转与重复已领、读词每天每词一次、买装扣星/自动装备/不能越槽/星星不足、图鉴完成度、`normalizeRewards` 旧数据修补/升级不回退/不重复欢迎星。
- `tests/growth-api.test.mjs`（8）：v2 预置奖励数据；v1 db 自动迁移并落盘（幂等，`version` 仍 1）；`/api/daily/login` 同日幂等；`/api/reward/read` 每日每词一次；答题奖励（每日目标/连对/彩虹/第 5 张升级 + `stageUp.unlockedHomeItems`）；装扮买/穿/脱/星星不足/未拥有；后台改阈值/目标/星星规则 + 不可回退 + 校验；删知识果/重置带 v2 字段。
- `tests/avatar-api.test.mjs`（4）：旧字段迁移、上传与静态取、换头像清理旧文件、重启后仍可访问、非法类型/格式不符/5MB 拒绝、恢复默认与错误语义。
- `tests/guide-controller.test.mjs`（6）与 `tests/audio-controller.test.mjs`（2）：语音/音效控制器、解锁、开关持久、静音优先、读词优先、静默回退、去重、取消、重播、28ms 节流、静音时候选 AudioContext 不创建振荡器。`tests/speech-queue.test.mjs`（8）新增：cancel→140ms→speak 顺序/延迟、同级排队不丢句、手动优先级抢占引导、低优引导不抢词、guide cancel 不清手动词、onend 缺失兜底、cancelAll、unsupported 静默 skipped；日志 text/lang 正确。
- e2e：`tools/e2e-v2.mjs` 76 项检查，覆盖头像真实文件选择上传 / 预览 256×256 / 保存 / 首页与刷新 / 恢复默认；首次点击解锁媒体；首页、游戏、学习卡、新题型、答对与错、吃饱、结算、翻翻乐、听音摘果的 `__VOICE_LOG__`；语音开关关闭后无 speak；静音后 `__AUDIO_LOG__` 无 play；经典一局；第 5 颗升级庆祝；首页 stage/进度/小窝/贴纸历/每日目标；装扮购买自动装备；首页爱心与游戏内 `data-stage`/`data-equipped`；记忆翻翻乐错配翻回与通关；听音摘果答对与通关；贴纸册类型/分类筛选；成长后台调每日目标并还原。全程 Console error 0，失败网络请求 0。
- 听读专项 `tools/e2e-audio.mjs`（60 项）：英文 listen 新学卡进入自动读词、`learn-word` 大单词、`example-speak` 读 `knowledge.example`（en-US）、进入 listen 题自动读（`kind=listen`，`key=learn:auto-listen`）、`quiz-speak`；只关语音引导时中文学习卡自动读词 / 大单词 / `word-replay` / 例句仍生效且场景引导不 speak（文字还在）；总静音时 `word-replay` 只写 `skip/muted`，WebAudio 无新 play、`__AUDIO_PLAY_LOG__` 无 requesting/playing，解除后恢复；`read-ok` 不读词/例句；**speak 题不自动播目标词、无选项/喇叭/再听一次/拼音/例句、引导不含目标词**；听音摘果 auto 和 `listen-speak` 都读同一个目标词并按目标词语言。**再听一次语义**：学习卡 `guide-replay` 读当前 word；listen 题读目标词（kind=listen）；**speak 题没有 `guide-replay`**；听音摘果读目标词；记忆翻翻乐翻第一张后读该牌所属目标词；首页/游戏草地只有 `guide-hint` 听提示（guide）重播引导句。逐项用 **`window.__AUDIO_PLAY_LOG__`** 断言真实 `Audio.play()` 的 `playing`/`ended`、首段并最终断言全程所有真实播放都是 `engine:'edge-tts'`、`/api/tts?...`、bytes/duration/currentTime，并用 resource timing 断言 `/api/tts` HTTP 200。`tools/e2e-lookup.mjs`（29 项）另测后台自动注音/释义/例句。
- layout：`tools/layout-v2.mjs` 86 项，1440×900 / 1024×768 / 820×1180 / 390×844 检查首页新区域、游戏引导条与语音/音效开关、记忆翻翻乐、听音摘果、贴纸册、装扮间、成长与奖励后台、后台学生头像上传区与头像上传弹窗：无页面级横向滚动、关键可点区 ≥44px、弹窗在视口内、8 件装扮卡都在。

## 15. v2 的边界与下一步

- 成长/星星是激励设计（不是学习能力评价）；阈值和每日目标由老师设，不影响记忆调度。
- 每日目标与 7 天礼在实时时钟的 `Asia/Shanghai` 日切换；调整 `dailyGoal` 不追溯补发以前日期的奖励，也不回收已经发的星；登录/读词按自然日，读词星每词每天一次。
- `avatarImage` 只是本机文件路径；没有多用户权限/云同步。图片只在浏览器端裁切（256×256 JPEG），服务端只校验 MIME 与文件签名、大小、相对目录；没有服务端图片解码/病毒扫描。
- 语音主路径是 edge-tts 在线神经语音（把待朗读文字发 Microsoft 服务），成功后缓存；断网/失败/edge 不可用时回退本机 `say`（Tingting/Samantha 优先，需 macOS voices），再失败才 speechSynthesis。在线文字外发仅朗读文本本身，不含学生名/进度/选项数据。自动播报受浏览器 autoplay 限制：被拒时记 `blocked` 等下一次手势重试；声音失败时文字与听提示按钮仍在。silent 只在 JS 层保护，系统 TTS 自身行为不由我们控制。
- 自动注音未知英文依赖外部 dictionaryapi.dev；只发单词且成功会缓存，离线时已缓存词可用、未知词显示可手填提示。音标为词典常用音标，可能因口音体系有差异；老师可手动修正且修正后会保留。
- 下一步可做：成长阶段可自定义名称/图片、按分类浏览贴纸、装扮更多组合槽位、老师导出奖励记录、家长 PIN、可分享的成长周报（仍保持本地优先）。

---

## 16. v3 更新：草莓积分、小蛇升级、衣橱、闯关、自然日到期与备份

> 本节是 v3 的权威规则；上面的 v2 段落中“星星买装扮 / dueAt = now + N 天”等旧描述仅作历史记录。完整清单、迁移前后表、截图与验收数字见 [V3-SNAKE.md](V3-SNAKE.md)。

### 16.1 草莓与等级

- `rewards.strawberries` 累计（只增不减）、`totalStrawberriesEarned`、`dailyStrawberries`（`normalizeDaily` 换日归 0）。`starRules` 键名保留，数值成为草莓奖励规则：答对 `+correct`（默认 1）、连对、彩虹、每日目标、7 天礼、读词和登录也按原规则发草莓。旧 `stars` 与草莓等值同步，但**不再是货币**。
- `snakeWardrobe {owned, equipped:{color,head,body,tail}}`，旧 `ownedCostumes/equipped` 数据保留不用。`challenge {levels:{[id]:{cleared,stars,attempts,bestStars,clearedAt}}}`。
- `getSnakeLevelView(strawberries, settings.snakeLevels)`：默认 `[0,8,20,36,56,80,110,200,320,480,700,1000,1400,1900]` → Lv.1–14；44→Lv.4/next56/12；旧默认 8 档由 `migrateSnakeLevelPlan` 一次性升 14（自定义不覆盖），`validateRewardSettings` 接受 8–24 个递增阈值。`getRecentStrawberryPace` / `estimateSnakeUnlockEta` 给 DressupPage 的 locked 装饰与下一级显示 ETA（最近 7 个活跃日均 / 无历史用 dailyGoal 小目标）。`buildSummary` 增 `strawberriesBefore/After/Earned/dailyStrawberries/snakeLevelUp/snakeWardrobe`。`snakeLevelUp` 与学识 `stageUp` 独立；`GrowthCelebrationHost` 优先处理纯草莓升级（`snake-level-celebration`，光效/彩屑/解锁 chips），两者同发时旧的 `stage-celebration` 带 `snake-level-celebration` 小提示。
- `snakeWardrobe.owned` 在升级时并入 `snakeUnlockedIds(level)`，阈值调高也不清空。`setSnakeLook` / `POST /api/snake/look` 是唯一换装入口：校验已拥有、槽位匹配，可传 null 脱；**不扣草莓/星星**。旧 `/api/rewards/costume` 返回 410（星店停用）；旧 `buyCostume` 只保留历史代码，不属于新流程。
- 外观目录共 57 件（14 色 + 15 头饰 + 14 身体 + 14 尾巴），每件带 `unlockLevel`；每级至少一套（Lv.8 两个头饰）。颜色/花纹/高光/柔光与头身尾装饰在 `GrowthHeroSnake`（`look`/`level` props）和 `SnakeBoard`（`appearance`/`level`）统一渲染；后续调用必须在首页/棋盘/记忆/听音/闯关/结算/衣橱/后台传 `rewards.snakeWardrobe.equipped`。v4.1 的 GrowthHeroSnake 主视觉是 **lazy 的 Three.js+R3F 3D**（`Snake3D.tsx` 真实几何；交互见 V4.1-3D），首帧/不支持/失败/context lost/慢帧回退 2D SVG；14 级 showcase 用 `forceSvg`。`getSnakePalette` 仅旧 v2 回退。

### 16.2 闯关

- 6 关配置 `RewardSettings.challenge.levels`（默认 3/3/4/4/5/5 首通），`questionCount=5`，`replayReward=0`。关卡按顺序 cleared 解锁；无已学词不能出发；种子题只来自 `progress.level>=1` 的已学词（没有新学题），**v4 每题独立随机 listen/speak**（旧 listen/meaning/emoji/pinyin 循环已删）；没有倒计时，错选/读错不禁整个题，可重试。
- API：`GET /api/challenge?studentId=`、`POST /api/challenge/start`（attempts+1、校验上关已通）、`POST /api/challenge/complete`（校验题量=questionCount、正确数=题量、0≤mistakes）。`beginChallengeAttempt` / `applyChallengeComplete` 是纯函数。
- 首次通关奖励 `correctCount * starRules.correct + level.reward`（默认草地=5+3=8）；重玩只发 `challenge.replayReward`（默认 0，防刷）。星级：0 错=3★、1 错=2★、其余 1★；`stars/bestStars` 只升不降，`attempts` 每次 start 增加。
- **不影响记忆曲线**：complete 不调用 `gradeAnswer`，不写 `progress`、`records`、贴纸、掌握/学识阶段、dailyNew 或 daily.completed。只写 `strawberries/dailyStrawberries/challenge/log`（及等值旧星星字段）。`/api/admin/overview.progress/records` 在闯关前后严格相同（`tests/v3-api.test.mjs`）。
- 闯关页 `/challenge` 地图 → 5 题 → 通关星星/草莓/解锁；地图/答题/结算都用当前 `snakeWardrobe.equipped`；首页第四模式卡 `open-challenge` 进地图。后台 `admin?tab=snake` 可看每个孩子进度并改阈值/奖励/题量 via existing `/api/admin/settings` (validated `RewardSettings.snakeLevels/challenge`)。

### 16.3 自然日到期与迁移

- `startOfDayInTimeZone(timestamp,tz)` 通过 `Intl.DateTimeFormat` 求指定时区自然日 00:00 的 UTC 毫秒（不依赖机器本地时区）；`dueAtAfterLocalDays(timestamp,n,tz)` = 本地今天 00:00 + N 天（日历日，非 24h）。
- `gradeAnswer` 答对用 `dueAtAfterLocalDays(now, intervals[nextLevel-1], ctx.timeZone ?? 'Asia/Shanghai')`；答错仍 `addMinutes(now, wrongDelayMinutes)`。`/api/answer` 传 `studentSettings.timeZone`。`dailyNew` 仍由 `learnedAt` 的 `dayKey` 判断。
- `migrateDueDatesToLocalDays(db)` 只迁移“旧答对公式”的记录（`|dueAt - (lastSeenAt + interval(level)*24h)| ≤1s`）到 `dayStart(lastSeenAt)+interval`；答错 10 分钟不匹配，保持精确；写 `dueDayRevision='local-day-start-2026-12-22'`，再次调用返回 `{changed:false,migratedCount:0}`。`migrateDb` 自动调用。
- 真机/启动实测：`/api/overview` 和 `/api/admin/overview.plans[id].counts` 同源 `buildSession`，固定时钟测试已断言两者相同。

### 16.4 本地数据、备份与 e2e 隔离

- `createStore` 增加 `backupsDir`（默认 `server/data/backups`）、`backupRetention`（默认 20）、`backupNow(reason)`（启动读取已有库时 `'startup'`、reset 前 `'reset'`、也手动）；`db-<ISO-ts>.json` 复制后保留最新 N 份；`storageInfo()` 暴露路径/最后保存/最近备份/份数/`isDefaultDataFile`。`/api/health.storage`、`/api/admin/overview.storage`、后台页脚 `admin-storage-info` 使用它。`.gitignore` 增 `server/data/backups/`。
- e2e 安全：`tools/run-isolated-e2e.mjs`（`XIAOSHE_DB` 临时文件、5192、`XIAOSHE_TTS_PREWARM=0`、`/api/health.storage.dataFile` 校验）成为 `pnpm test:e2e/test:audio/test:lookup/test:layout/verify` 默认入口；`tools/e2e-isolation.mjs` 的 `assertSafeE2eTarget` 被六个旧脚本和 `e2e-v3/layout-v3` 在 `reset` 前调用，正式 `isDefaultDataFile` 直接拒绝。**不要直接对 5190 跑 reset 脚本**。
- 测试覆盖：`tests/scheduler.test.mjs`（23，含 20:15 打卡/明早 due 的固定时钟）；`tests/due-day.test.mjs`（3，样本迁移/明天 buildSession/API overview+plan）；`tests/storage-backup.test.mjs`（3，reset/重启/迁移前备份与 retention、storageInfo）；`tests/v3-snake.test.mjs`（6），`tests/v3-api.test.mjs`（2）；`tests/questions.test.mjs`（3，listen/speak 无泄露+同音避让+旧 type 映射+标签）、`tests/speech-judge.test.mjs`（7，中文近音/英文词形与一词差/词库冲突/候选累积/confidence/错误码）；`tools/e2e-v3.mjs` 29、`layout-v3.mjs` 62、`tools/e2e-speaking.mjs` 33（ASR mock/迟到 final/仅 interim/多 alternatives/超时/老师确认）、`tools/e2e-v41.mjs` 24（9新字/14级/ETA/3D/降级）、`tools/e2e-fonts.mjs` 16（门学习卡/全站字体 computed）。
- 最终（v4.2）：**164 单测 / 343 e2e**；v4.3 后：**167 单测 / 364 e2e（76+76+60+29+29+33+24+16+21）/ 229 layout（81+86+62）**；e2e 全走隔离 5192，5190 未 reset。改题型后真 Chrome 麦克风的识别质量未在 headless 验证（e2e 用 SpeechRecognition mock + 真实 UI/判定）；风险与人工验收见 [QUESTION-TYPES.md](QUESTION-TYPES.md)。中文释义主源新华/源标注见 [XINHUA.md](XINHUA.md)，原扩展到全部见 [LEXICON.md](LEXICON.md)。
