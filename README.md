# 小蛇学字 🐍🍓

> 给幼儿园小朋友的识字 + 英语单词学习游戏 · **v4.3 按参考图重做的盘卧 3D 小蛇 · v4.2 听音找字 / 看词读音 · 14 级衣橱 · 标准字形与慢而准语音版**

每天认几个新字、学几个英文词，读一读、选一选，小蛇吃到知识果、得到草莓就会升级。v2 有五个成长阶段、会长大的小窝、图鉴贴纸和 7 天贴纸历，也有记忆翻翻乐、听音摘果；v3 把**草莓积分**变成主进度，升级小蛇后到「小蛇衣橱」换颜色/头饰/身体/尾巴，再穿着自己的搭配去闯 6 关。老师可以在后台管理词库、学生、记忆曲线、成长奖励和小蛇升级/闯关。设计细节见 [docs/V3-SNAKE.md](docs/V3-SNAKE.md)。

> 家长/老师请放心：没有倒计时，没有排名，没有抽卡，没有惩罚；草莓和鼓励只来自完成。

## 快速启动

使用 Node.js 24、pnpm 和 Python 3（含 pip）。以下步骤从仓库根目录执行。完整的语音与浏览器测试环境使用 macOS 和 Google Chrome。

```bash
pnpm install --frozen-lockfile
pnpm setup:tts
pnpm setup:dict
pnpm build
pnpm start
```

- 访问 [儿童首页](http://127.0.0.1:5190/) 和 [老师后台](http://127.0.0.1:5190/admin)。首次启动使用预置演示数据。服务不含登录验证，建议仅在本机使用。
- `pnpm setup:tts` 和 `pnpm setup:dict` 分别下载语音依赖和本地字典。网络朗读会发送待朗读文字。测试前请安装两者。离线情况下可用系统语音回退，缺失的词典条目可手动填写。
- 开发时保持后端运行，在另一个终端执行 `pnpm dev`，打开 http://127.0.0.1:5191/。
- 此版本为独立源码快照。学习记录、头像、备份、历史截图与测试报告均留在本地。迁移测试使用 `tests/fixtures/legacy-db.mjs` 生成的虚拟数据。下面的版本说明与设计文档记录历史背景，当前测试结果以本机重新运行的输出为准。
## 玩一轮（儿童端）

1. **首页** `/`：选择豆豆 / 糖糖 / 小满，查看今日「新学 N · 复习 M」，点「开始今天的学习」。
2. **小蛇游戏** `/play?student=…`
   - 9×7 粉彩草地，圆润 SVG 小蛇，发光知识果，小窝、花、云朵都有；
   - 方向键、WASD、屏幕四个大方向按钮（44×44 以上），或在草地上滑动；
   - 小蛇会逐格前进。撞到小花围栏会停下来温柔提醒；咬到自己的尾巴会重新排好队。没有 game over、没有惩罚；
   - 蛇头碰到知识果：
     - **新学**：先看知识卡（大字、拼音/音标、中文释义、例句、emoji），自动 TTS 读一遍，可点「再听一遍」；点「我读好啦」进入题目；
     - **复习**：直接进入题目（不再经过学习卡）；
     - 题目只有两种（随机）：**听音找字/词**（只播读音，无词形/拼音/释义/图片，4 个同类型文字选项）或 **看词读音**（只显示词文字，点麦克风读出来，ASR 判定准确才通过；无自动读音、无喇叭/拼音/释义/例句）；详见 docs/QUESTION-TYPES.md；
     - 答对 → 点「啊呜一口，吃掉它！」→ 果实被吃掉、蛇身长一节、饱食度 +1；
     - 答错 → 轻柔音效 + 温和提示 + 重试；听音题选错后（复习）会被挪到当次队列最后；朗读题读错显示「再读一次」不通过、可重试，失败一次后可手动听正确读音，老师可在无麦克风时「老师确认读对」（明确降级并记录）；
   - **题型 v4**：听音找字/词 `listen` + 看词读音 `speak` 随机；旧 meaning/emoji/pinyin 不再出题。听音选项全是字符/英文单词文字；中文优先避开同音干扰项。speak 的中文用无声调拼音/同音字通过，英文按完整词边界；权限拒绝/无麦克风/超时/无结果不静默通过，可重试或请老师确认；
   - 声音：WebAudio 合成点击、答对、答错、吃饱、回窝音效；右上角可静音，刷新后仍记得；
   - 浏览器支持 Web Speech API 时，学习卡保留可选「🎤 跟读」（非通过判定）；新 speak 题需要麦克风，无支持/权限被拒用明确老师确认降级；
   - 吃完全部任务 → 「吃饱啦！」小蛇摇回小窝 → 蜷起睡觉 + Zzz → 结算卡（新学/复习数量、今天新认识的朋友、三颗星星与鼓励语）→「再学一次」/「回首页」。

> 同一天重复进入时，新学额度不会重新灌满；已经学过的词可能以「余量补弱」的方式再复习一次。点「再学一次」会重新调用同一个 `buildSession`，不会重复塞新词。

### v2：成长、奖励与两个新玩法

- **五个成长阶段**：绿芽小蛇 → 花环小蛇 → 学者小蛇 → 星光小蛇 → 知识小龙。默认阈值是 `0 / 5 / 15 / 25 / 35` 个「已掌握知识果」（第一次答对即算学会），可在后台调整；**升上去的阶段永不回退**（调高阈值、删词也不会把已到达的阶段退回去）。
- **真的会变样子**：阶段变了，小蛇的调色、花纹、体型和配件（花环、圆眼镜、星星斗篷、龙角与胡须）都会变，首页、游戏棋盘和结算卡都能看到。升级时会有全屏的成长庆祝卡、专属音效和彩屑。
- **成长不可回退的永久证据**：学生档案里有 `rewards.highestStageIndex`，不会因知识果被删除、阈值调高而下降。
- **小窝演化**：花环小蛇时长出**小花圃、暖光小灯**；学者小蛇长出**小树苗、读书小垫**；星光小蛇有**星星毯、小书架**；知识小龙有**金风铃、知识小旗**。首页的小窝场景会按阶段出现，点小蛇会冒爱心、轻轻扭动。
- **知识果图鉴**：第一次答对的知识果永久点亮一张贴纸，可按汉字 / 英文、按分类筛选，显示整体和分类型完成度。图鉴页在 `/collection?student=…`。
- **v2 旧星星的结局**：v2 的「星星装扮小铺」已停用（旧接口返回 410）；`stars` 保留为旧画面的等值镜像，不再当货币。现有星星按 1:1 迁成**初始草莓积分**，旧贴纸/进度/已购字段都保留。新外观只按草莓等级解锁，不抽卡、不看概率。
- **每日目标与 7 天贴纸历**：每天的目标默认 3 个知识果；完成后贴一颗固定轮转的贴纸、加星星。**断签不清零、不惩罚**，集满 7 颗给额外的星星小礼；每天的登录小惊喜也是固定轮转，不是随机抽奖。
- **经典小蛇加料**：每 3 颗（第 3 / 6 颗…）知识果是彩虹果，答对额外加星；连对 3 次有额外星与彩带提示；小蜜蜂提示一次（只给线索，不直接报答案，一个会话一次）；做题时有更丰富的粒子、音效和扭动动效。
- **记忆翻翻乐**：`/memory?student=…`。从当天 `buildSession` 队列取 3–4 对卡片，翻两张，把词语和它的意思 / emoji 配成一对；配错只温和翻回，不扣分；每配成功一对会经 `/api/answer` 更新记忆曲线和每日进度。
- **听音摘果**：`/listen?student=…`。仍从当天队列取词，**统一为听音找字/词**：听 TTS 读音，从 4 个同语言文字选项里选对（不再有 emoji/图片选项；中文尽量不同同音字），答对才吃、并更新记忆曲线。
- **引导语音**：首页、游戏、知识卡、听音题/朗读题、答对/答错、吃饱、结算、翻翻乐和听音摘果都有自动**中文引导**；画面固定保留可读文字和「听提示」（只重播引导句）。**「再听一次 / 再听一遍」只复读当前这一刻的内容**：学习卡读当前词；**listen** 题读当前目标词；**speak 题绝不自动读目标词、也没有再听一次/喇叭按钮**（只有失败一次后的可选「听正确读音」）；听音摘果读目标词、翻翻乐翻牌后读刚翻开牌所属目标词；首页、游戏草地、结算等没有当前词/题内容时不显示「再听一次」。首次点击/按键后解锁播放；每一步只自动播一次，换步骤先取消上一条；读核心单词的 TTS 优先，不抢读词。右上角「语音引导」可单独关闭（静音时音效和语音一起关）。详见 [docs/QUESTION-TYPES.md](docs/QUESTION-TYPES.md)。
- **头像照片**：后台 → 学生，每个孩子头像旁有「上传照片 / 更换头像 / 恢复默认」。选择本机 JPG / PNG / WebP（≤5MB），**浏览器端居中裁成正方形并缩到 256×256**，预览确认后保存。图片只写入本机 `server/data/uploads/avatars/`，`db.json` 只存相对 URL；不上传到第三方。首页档案卡、游戏顶栏、结算、图鉴、装扮间、后台学生 / 计划 / 曲线 / 记录 / 成长页都使用同一套圆形照片头像，图片加载失败自动回退 emoji。没有旧字段的 v1 数据启动时自动补 `avatarImage: null`。

### v3：草莓积分、升级、衣橱与闯关

- **草莓积分是主进度**：每答对一颗知识果 +1 颗草莓（连对/彩虹/每日目标/读词/登录等额外奖励沿用可调的奖励规则）；`strawberries` 只增不减，`dailyStrawberries` 当日有效。首页、游戏 HUD、听音摘果/记忆侧栏、结算、图鉴/衣橱和后台都展示；听音找字/看词读音、听音摘果、记忆翻翻乐、经典小蛇与闯关均计入。
- **14 级小蛇（v4.1）**：默认阈值 `0/8/20/36/56/80/110/200/320/480/700/1000/1400/1900`，对应 Lv.1–14；第 8 级从 150 提到 200，9 级起间隔拉长到 200、320……1900 颗，后半程更耐攒。首页主进度显示当前级与下一门槛；满级可继续囤草莓。升级解锁新一套颜色 + 头饰 + 身体 + 尾巴（1–14 级共 57 件），达到阈值全屏庆祝、音效、射线/彩屑和 `snake-level-celebration` 解锁清单；升级只升不扣，`snakeWardrobe.owned` 只并入。旧默认 8 级阈值会由启动迁移一次性升到 14 级；`owned/equipped/最高阶段/草莓`不动，自定义阈值不覆盖。
- **3D 小蛇与 57 件外观（v4.1；v4.3 主视觉按参考图重做）**：14 套配色、15 头饰、14 身体、14 尾饰。**Three.js + React Three Fiber** 的真实 3D 模型：20 控点盘卧 S + Tube 身（5539 顶点），744 片超椭圆立体鳞片（InstancedMesh）+ 40 段连续奶黄腹鳞、大金琥珀眼/上眼睑/眨眼+pointer 跟随、张嘴笑/粉舌/两颗小尖牙/奶黄下颚、头顶卷须+侧卷叶+红莓、暖金 bokeh+接触阴影；mint 基础色改参考图翠绿。拖动转圈、呼吸/摇尾继续（`data-spin`）。57 件配件都能点击试穿；14 级缩略图仍 2D SVG（省 WebGL context），WebGL 不可用/动态 chunk 失败/context lost/低帧时回退新的同画风 2D SVG，不白屏。详见 [docs/V4.3-3D.md](docs/V4.3-3D.md)。
- **解锁 ETA**：每个未解锁装饰旁显示 `⏳ 按最近 N 天平均，约 X 天后`（取最近 7 个自然日内有草莓进账的活跃日均值；没有历史时按每天完成 `dailyGoal` 个知识果的小目标估算）；下一级升级行也显示 ETA。纯函数 `getRecentStrawberryPace` / `estimateSnakeUnlockEta`，详见 docs/V4.1-3D.md。
- **小蛇衣橱** `/dressup`（别名 `/wardrobe`）：大预览可转圈；四槽点选已解锁即试穿；未解锁显示 `Lv.X 解锁 · 还差 N 颗草莓` 且不能穿；可逐个脱下、回到已保存、打开「已保存 vs 试穿中」并排对比、一键保存；页面底部展示 Lv.1/4/6/8 四组等级外观；首页、棋盘、记忆翻翻乐、听音摘果、闯关、结算、后台预览共用同一 `snakeWardrobe.equipped` 外观。
- **闯关** `/challenge?student=…`：首页第四张模式卡「小蛇闯关」。6 关（草地热身、花园小径、小溪石桥、萤火虫林、云端小屋、星空之巅）各 5 题，只出已学知识果，每题随机 listen/speak（听音文字四选一 / 看词读音判定）；无倒计时，答错/读错温和提示可重试，不失败；答对蛇沿线前进一格。首次通关按「5 题答对 + 该关首通奖励」发草莓（草地共 8），按错误次数给 1–3 星并解锁下一关；重玩默认 0 草莓，不重复首通。**闯关不写 progress/records，不影响记忆曲线/到期/dailyNew，也不发贴纸/学识阶段。** 进度 `cleared/stars/attempts/bestStars` 按学生落盘。
- **成长阶段与小蛇等级分开**：v2 的五阶段保留为「学识称号/小窝演化」（按掌握数，不降级）；v3 的草莓等级是主外观、衣橱解锁和闯关主线。两者各自庆祝，互不覆盖。
- 旧星星按 1:1 迁成初始草莓积分，保留原有学习记录。详见 [成长系统设计](docs/V3-SNAKE.md)。
- **自然日到期与备份**（2026-12-22 同日修复）：`dueAt` 改为 Asia/Shanghai 本地 00:00 + N 自然日（答错仍精确 10 分钟）；启动/迁移/重置前自动写 `server/data/backups/db-<timestamp>.json`，保留最近 20 份。e2e/layout 全部走 `tools/run-isolated-e2e.mjs` 的 5192 临时库，脚本以 `assertSafeE2eTarget` 拒绝正式 5190 库；`/api/health`、后台页脚可看数据文件/最后保存/最近备份。详见 [docs/V3-SNAKE.md](docs/V3-SNAKE.md)。

### v4：题型统一为 listen 听音找字 / speak 看词读音

- **经典小蛇 + 闯关**的题只出 `listen` 或 `speak` 随机；旧 meaning（选意思）/ emoji（看图选词）/ pinyin（选拼音）不再生成，只在旧记录标签中兼容显示。学习卡和调度、每日额度、记忆曲线不变。
- **listen 听音找字/词**：只播放 TTS 读音（可重听），不显示词形/拼音/音标/释义/emoji；4 个同类型文字选项打乱；中文优先避开同音字/词（无声调拼音比较）。答错温和提示可重试。
- **speak 看词读音**：只显示词文字（无自动播放、无喇叭、无拼音/释义/例句，语音引导只说“看这个词，大声读出来”）。v4.2 起会累积本轮**所有 final/interim alternatives**（`continuous=true`、`interimResults=true`、`maxAlternatives=5`），首条 final 后等 650ms settle / onend 再判；开口前等 15s、开口后最后一条结果/speechend 起静默 3.5–4s 才超时。中文同时接受包含目标字、同音字、无声调拼音和受限近音（zh/z、ch/c、sh/s、in/ing、en/eng、ang/an）；英文接受 apple↔apples、book↔books、dance↔danced/dancing、所有格和长度≥4 的 Levenshtein≤1（不撞其它词库词），低置信（0<conf<0.4）宽容匹配不直接通过。读错显示「再读一次」不通过，失败 1 次后才出现可选「听正确读音」；network/no-speech/timeout 有更准确提示和重试，仍保留老师确认降级。
- **ListenPage 听音摘果**也全部改为文字选项（四个词/字），不再有 emoji/图片选项。**MemoryPage 翻翻乐保持不变**。
- 判定规则、testid、ASR mock、风险与所有数字见 [docs/QUESTION-TYPES.md](docs/QUESTION-TYPES.md)。

### v4.1：14 级衣橱、解锁 ETA 与 3D 小蛇

- 新增 9 个汉字：**六 七 牛 四 五 八 果 山 大**（拼音/新华释义/例句；`h22`–`h30` 追加迁移，不覆盖旧词）。
- 14 级阈值 `0/8/20/36/56/80/110/200/320/480/700/1000/1400/1900`；Lv.9–14 新 24 件（晨光橙/海水蓝/莓果红/水晶紫/极光绿/星耀金 等）。旧默认 8 级迁移幂等只升不降；自定义不覆盖。
- 未解锁装饰和下一级升级行显示按最近 7 天活跃日均得到的 `⏳ 约 X 天后`；无历史时按每日小目标算。
- 主视觉 Three.js + R3F 3D：可拖动转圈、眼睛跟随、头/身/尾配件实际穿戴、14 级缩略图 2D、WebGL 不支持/context lost/慢时 SVG 降级；主包按需动态 import。
- 详见 [docs/V4.1-3D.md](docs/V4.1-3D.md)。

### v4.3：按参考图重做的盘卧 3D 小蛇

- **全量重做 `Snake3D` 主视觉**：20 控点盘卧 S + `TubeGeometry(190×28)` 赋半径曲线 5539 顶点；**744 片**超椭圆立体鳞片（62 排×12 向，单个 InstancedMesh，颜色深绿→亮绿、错位重叠）；**连续 BellyStrip 128×12 曲面 + 40 段横向腹鳞**，不再是零散腹斑。头 scale [1.09,.91,.99] 更深更厚，眼缩 10% + 细深绿眼睑 + 上眼睑弧线 + 本地 CanvasTexture 金琥珀虹膜/大瞳孔/高光；笑嘴收窄、尖牙/舌头收敛；奶黄下颚/颊团/鼻孔/腮红；头顶卷须、脸侧卷叶、藤蔓红莓、暖金 bokeh+接触阴影/软轮廓光。
- **14 色、57 配件仍全**：mint 改参考图亮绿 `#7fd049` 等；Band 围巾/背带/背心/披肩改绕新颈/躯干，`crystal-plates` 用曲线 frame 动态锚定，尾饰整体 1.36 放大；e2e 逐个点击 57/57 立即试穿，仍只有 1 个 canvas。
- **2D 降级同步新画风**：v3 用新 `hero-snake--v43`（盘卧 SVG 路径、鳞片 pattern、奶黄腹带、金琥珀大眼、笑嘴、卷须红莓），旧 `hero-snake--stage-*` 仅在非 v3 舞台保留。无 WebGL/context lost/低帧回退路径不变。
- **实测**：1440×1000 DPR1 59.1fps/16.93ms、drawCalls 62、triangles 222,476、geometries57、textures4、744 鳞片、40 腹鳞、5539 顶点；DPR=2 时 renderer DPR=1.5。懒加载 `Snake3D-*.js` 981.93kB raw / 263.46kB gzip（较 v4.2 +9.07 raw/+3.27 gzip），主 JS 842.34/301.43、CSS 204.35/43.13。顺手修复 ≤1010px 一列预览被 grid shrink-to-fit 成 0 宽的 CSS bug（`.wardrobe-preview{width:100%}`），820/390 可见。详见 [docs/V4.3-3D.md](docs/V4.3-3D.md)。
- 新截图 16 张：`v43-3d-snake.png`（1440 清配绿主图）、`v43-3d-three-quarter/side/back.png`、`v43-home-3d.png`、`v43-3d-accessories.png`、`v43-3d-level14.png`、`v43-wardrobe-level-series.png`、`v43-wardrobe-1024/820/390.png`、`v43-3d-2d-fallback.png`、`v43-14-colors.png` 与 3 张 head/body/tail 43 件全量 contact sheet。

### v4.2：正经汉字、语音识别更宽容、朗读慢而准

- **全站字体**：`--font-round`、`--font-body` 统一为 `"PingFang SC", "Hiragino Sans GB", "Heiti SC", "Microsoft YaHei", "Noto Sans CJK SC", -apple-system, …`，彻底删除 Arial Rounded MT Bold / Hiragino Maru Gothic ProN / Yuanti SC（本机命中会把「门」等字显示成异形）。全站 font-weight 900→700、800→600；学习大字/拼音/选项/后台词条 `letter-spacing: normal`、`text-shadow: none`、无旋转/斜切/变形。学习卡「门」截图见 `shots/v42-font-door-learn.png`；详见 [docs/TYPOGRAPHY.md](docs/TYPOGRAPHY.md)。
- **语音识别累积与容错**：SpeakPrompt 不再第一条 final 就结束；累积本轮 final+interim 的全部 alternatives（最多 5），`continuous=true`；final 后 650ms settle、onend 后 650ms settle 才判；仅有 interim 正确也能过；首条错 final 后迟到的正确 final 仍能过；另接受近音/英文词形/一词差（带词库冲突保护与 confidence 保守阈值）。开口前 15s、开口后静默 3.5–4s 超时才结束；网络错误给“网络没连上/再试一次”并可重试，仍不静默放行。学习卡跟读 mic 同样累积 interim/alternatives（非判定）。真实麦克风质量仍需人工试听。
- **发音慢而准**：word/listen 用标准的 zh-CN-XiaoxiaoNeural / en-US-JennyNeural，rate -29%、pitch +0Hz；example -15%/+0Hz；只有 guide 留 Xiaoyi/Ana、-6%/+8Hz。新增 `server/pronunciation.mjs` 全量 33 汉字+21 英文审校表，其中 长→常、分→芬（同音同调，只改 TTS 内部 ttsText）。
- **缓存/预热**：`TTS_CACHE_VERSION` 升到 v3 并清旧 mp3/wav；key 含 version/voice/rate/pitch/ttsText；edge 超时 25s，prewarm 并发1并补跑至多3轮；扩展词表 最终 122/122 条 edge-tts、say=0、recentErrors=[]（54 词 +54 例句 +14 引导）。逐词实测表与限制见 [docs/TTS-PRONUNCIATION.md](docs/TTS-PRONUNCIATION.md)。
- 新增 `tools/e2e-fonts.mjs`（16 项 computed-style/门学习卡/后台/衣橱/闯关字体）与扩展 `e2e-speaking.mjs`（33 项，含错 final→迟到正确 final、仅 interim、多 alternatives、apples、低置信、network、9.3s 仍听、开口后静默超时）。

### 预置演示数据

- 豆豆：第一次来，今日 3 个新词，还没有学习进度；
- 糖糖：已认识 4 个英文词，2 个到期复习（今日复习 4 = 2 到期 + 2 补弱）；换词表前攒的 6 星与最高阶段保留；
- 小满：已认识 7 个英文词，4 个到期复习；等级覆盖 L1–L6 的英文词；换词表前 12 星与最高阶段保留。

词库预置 **30 个汉字 + 21 个英文词**（英文 21 个全部保留）：原 21 字 **豆 小 点 勺 工 厂 问 高 气 面 刀 分 开 出 长 多 少 半 关 入 弓** + 2026-12-25 新加 **六 七 牛 四 五 八 果 山 大**，以及 apple / banana / cat / dog / egg / fish / girl / boy / milk / red / blue / sun / moon / star / tree / book / hand / happy / water / bird / dance。每个字词都有拼音/音标、中文释义、例句、emoji、分类和难度；30 个预置汉字全部是无进度的新学候选。`hanziExpansionRevision` 的启动迁移只追加缺的 9 字（保留已有自建汉字、进度、记录、奖励，幂等）；旧的破坏性中文换库迁移仍以原 `HANZI_DATASET_REVISION` 只跑一次，旧中文（人/口/日/月/水/火/木/手/心/上/下/中/书/花/鸟/鱼/天）不会回来；之后老师新加汉字不会被重启清掉。

---

## 老师后台 `/admin`

本地演示版，不需要登录。所有操作都会立刻写入 `server/data/db.json`（临时文件 + fsync + rename 的原子写）。

| 页签 | 能做什么 |
| --- | --- |
| **词库** | 搜索、按类型/分类筛选；新增、编辑、删除；emoji 快捷选择；重复词校验；**输入汉字/英文后自动识别拼音/音标**（输入停顿 520ms 自动填入、显示「识别中…」，失败可手补，切换类型清旧读音）；删除时一并清理学习进度（旧答题记录留文字快照） |
| **学生** | 3 个演示孩子的档案卡：掌握度、今日任务、每日新词数和复习上限；可新增、改名、换 emoji/颜色、一句话介绍、删除；**头像旁可上传 / 更换本地照片、恢复默认**（前端裁成 256×256 预览后保存） |
| **今日计划** | 选择孩子预览今日课程：到期复习 / 新学 / 补充弱项的顺序、原因、题型；可直接调「每日新词数」「复习上限」并保存；每次刷新或修改后重新生成预览 |
| **记忆曲线** | 6 级间隔输入（默认 1/2/4/7/15/30 天）、恢复默认、保存；复习节奏 SVG 曲线；按孩子筛选的到期分布柱状图；每个已学知识果的等级、下次到期、错误次数、答对次数 |
| **学习记录** | 最近答题记录（对/错、时间、孩子、知识果、类型、新学/复习、题型）；按孩子/结果筛选；**重置演示数据**（二次确认） |
| **成长与奖励** | 每个孩子的学识称号阶段、连续天数、贴纸完成度和已装备新造型；调整 5 个成长阈值、每日目标和草莓奖励规则；查看最近 80 条奖励记录 |
| **小蛇升级**（v3 新） | 每个孩子的草莓/等级/已解锁件数/当前颜色头饰身体尾巴/闯关进度与星级；调整 8 个草莓等级阈值、每关首通奖励、重玩奖励与每关题量；查看装饰解锁表和闯关奖励记录 |

后台顶部的「知识果 / 现在到期 / 小朋友 / 答题记录」会随数据同步更新。

---

## 记忆曲线与调度（一页看懂）

完整推导、边界与例子见 **[docs/DESIGN.md](docs/DESIGN.md)**。

- 每个 `学生 × 知识点` 一条记录：`level`（0–6）、`dueAt`、`lastSeenAt`、`learnedAt`、`correctCount`、`wrongCount`、`streak`。
- **新词第一次答对**：`level=1`，`dueAt = 上海本地今天 00:00 起的第 intervals[0] 个自然日`（例如 12-22 20:00 答对 L1 → 12-23 00:00 到期，12-23 早上任何时候都 `isDue`）。
- **答对**：`level = min(6, level + 1)`，`dueAt = 上海本地今天 00:00 起的第 intervals[level - 1] 个自然日`（`dueAtAfterLocalDays`）。失败重试的 10 分钟仍是精确时刻，不按自然日化。
- **答错**：已经学过的词降一级（最低 L1），未学新词保持 L0，不扣新学名额；`dueAt = now + 10 分钟`，`streak=0`，`wrongCount+1`。
- **每次组卷都调用同一个** `buildSession(studentId)`（`shared/scheduler.mjs`，纯 ESM，无 I/O、无隐式时钟）：
  1. 到期复习：`level≥1 && dueAt ≤ now`，按逾期久→错误多→低等级优先，最多取「复习上限」；
  2. 新学：不超过「每日新词数」，且扣掉今天已经学会的数量；同难度下新添加的词优先，并尽量让汉字/英文交替；
  3. 复习名额有空余时，从还没到期的已学词中补弱项（错得多、等级低、断签优先）；不挤占到期复习，也不超过复习上限；
  4. 每个题目独立随机分配 **listen（听音找字/词）或 speak（看词读音）**；再打乱并尽量避开相邻同题型/同语言。旧 meaning/emoji/pinyin 已退役。
- 「今天」按 `Asia/Shanghai` 自然日切分；`dueAt <= now` 恰好到期也算到期。
- 答错在当次会话中的重排由客户端负责（把当前项移回队尾、生成新位置知识果），并已经持久化为一次错误作答；答对才增加饱食度、蛇身变长。

**为什么不是简单随机**：简单随机可能反复抽到已经会的词、迟迟不复习快忘的词，还会在当天重复灌新词；既不尊重记忆曲线，也会让小朋友觉得「怎么又是它」。本项目的优先级、每日上限、补弱和混排都有明确规则，可在后台预览，也能被单测逐条验证。

---

## 技术栈与目录

- 前端：Vite 7 + React 19 + TypeScript（无 UI 框架、无外部图片/字体/音频）
- 后端：Node 24 原生 `http`，零 Web 框架；JSON 原子持久化
- 纯调度：`shared/scheduler.mjs`（ESM；单测直接 `node --test`）
- 纯成长逻辑：`shared/growth.ts`（五阶段、星星、每日目标、装扮、贴纸图鉴的纯函数；Node 24 可直接 import）
- 测试：`node:test` 单元 / API 测试 + 自写 CDP 驱动真实 Chrome 的 e2e / 布局与输入回归（无 Playwright 依赖）
- 图形：手写 SVG + CSS 动画；音效：WebAudio 合成；语音：**edge-tts 神经语音**（word/listen/example 用 XiaoxiaoNeural / JennyNeural，guide 用 XiaoyiNeural / AnaNeural；项目内 vendor）→ `/api/tts` MP3 → Audio，macOS `say`/`afconvert` 离线兜底，`speechSynthesis` 最后回退；`SpeechRecognition` 可选（Chrome 159 本地语言包状态见 docs/TTS-PRONUNCIATION.md）
- 自动注音 + 中文释义/例句：汉字用离线 `pinyin-pro`；中文释义主源为**新华字典**（word.json/ci.json，苹果从苹字条抽），未命中回退本地 → 有道；英文音标/释义仍本地 IPA→有道。中文例句优先新华高置信句→本地精选→有道，语义来源分别标注；未知英文音标才查 dictionaryapi.dev 并缓存

```
xiaoshe-xuezi/
├─ shared/scheduler.mjs      纯调度器：gradeAnswer / buildSession / dayKey / arrangeMixed
├─ shared/growth.ts          纯成长与奖励：STAGES / 草莓等级与外观 / 挑战 / 每日 / 图鉴 / 升级摘要
├─ server/
│  ├─ seed.mjs               42 个预置知识果（新 21 汉字 + 21 英文）+ 3 个孩子 + 演示进度/记录
│  ├─ migrate.mjs            旧 v1 补 rewards/avatar；中文词库一次性换新并清理旧中文进度/贴纸
│  ├─ tts.mjs                edge-tts 主引擎 → MP3；say/afconvert 离线兜底；voice/缓存/并发/错误摘要
│  ├─ prewarm.mjs            启动后后台预热 51 词+ 例句 + 常见引导句（并发 1，非 edge 最多补跑 3 轮）
│  ├─ vendor/edge-tts/       固定版本 edge-tts 7.4.2 + 依赖（重启/离线安装后仍可用）
│  ├─ pronounce.mjs          pinyin-pro + 本地 IPA + dictionaryapi.dev 缓存（/api/lookup）
│  ├─ lexicon.mjs            释义/例句编排：中文新华→本地→有道；英文本地→有道；来源标注
│  ├─ xinhua.mjs            新华字典 word.json/ci.json 解析/幼儿友好短义/xinhua-cache（30天）
│  ├─ store.mjs              JSON 原子读写事务
│  ├─ app.mjs                /api 与静态托管（含管理接口）
│  └─ index.mjs              5190 入口
├─ src/
│  ├─ pages/                 HomePage / PlayPage / AdminPage + MemoryPage / ListenPage / CollectionPage / DressupPage
│  ├─ components/            GrowthHeroSnake、GrowthWidgets、SnakeBoard、学习卡与 listen/speak 新题型、回窝结算、GuideBanner、StudentAvatar…
│  ├─ admin/                 六个后台页签（新增 GrowthTab + AvatarUploadModal）
│  ├─ lib/                   router、audio（节流 + 音效探针）、voiceGuide / guideController、minigames、speech、questions、game
│  └─ styles.css             奶油 / 薄荷 / 蜜桃粉彩主题与 v2 响应式
├─ tests/                    167 个测试（v4.3：v43-snake3d 3 项；其余见 `pnpm test`）
├─ tests/fixtures/           avatar-test.png（320×240，头像裁切 e2e 用）
├─ tools/
│  ├─ cdp.mjs                零依赖 CDP 驱动
│  ├─ snake-driver.mjs       e2e 用真实方向按钮 + BFS 驾驶小蛇
│  ├─ e2e.mjs               主流程真实浏览器 e2e
│  ├─ e2e-v2.mjs            v2 成长 / 新玩法 / 图鉴 / 装扮 / 头像 / 语音与音效 e2e
│  ├─ e2e-audio.mjs         真实 /api/tts edge-tts → Audio playing/ended + 「再听一次」语义 e2e
│  ├─ e2e-lookup.mjs        后台自动注音/释义/例句 e2e（新增/切换类型/编辑/手改保护）
│  ├─ layout-check.mjs       v1 4 种视口与键盘/滑动/撞墙/静音/语音回退
│  └─ layout-v2.mjs          v2 新页面 / 开关 / 上传弹窗 4 种视口布局回归
├─ docs/DESIGN.md            调度与记忆曲线设计
├─ docs/AUDIO-MAP.md         儿童端按钮 → 应该播什么 / lang / TTS 链路对照表
├─ docs/QUESTION-TYPES.md    v4 题型：listen/speak、ASR 判定、老师确认与风险
├─ docs/V4.1-3D.md            14 级装饰、解锁 ETA、Three/R3F 3D 小蛇与降级
├─ docs/TTS-PRONUNCIATION.md   TTS 慢而准：声线/语速/pitch、多音字 override、54 词实测表
├─ docs/TYPOGRAPHY.md         标准简体字体栈 / 字重 / 字形测试证据
├─ docs/e2e-report.json      最新 e2e 机器可读报告
├─ docs/layout-report.json   最新布局回归报告
├─ docs/e2e-v2-report.json   v2 e2e 报告
├─ docs/e2e-lookup-report.json 自动注音/释义专项 e2e 报告
├─ docs/LEXICON.md             自动释义/例句的数据源、筛选规则、缓存与隐私
├─ docs/XINHUA.md              新华字典主源：安装/许可/解析清洗/回填/来源/风险
├─ docs/layout-v2-report.json v2 布局报告
├─ shots/                    86 张运行截图（原 70 + v4.3 新 16：3D主图/3/4/侧/背/首页/配饰/Lv14/三尺寸/降级/14色/配件全量 contact sheet）
├─ AGENTS.md                 项目约束与验收命令
└─ README.md
```

### 主要 API

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/api/health` | 存活检查 |
| GET | `/api/tts/health` | `engine:'edge-tts'` 优先、edge/say 是否可用、edge 与 macOS voice 列表、选中的 voice、缓存数、最近错误摘要 `recentErrors/lastError`；始终 200 |
| GET | `/api/tts?text=&lang=zh-CN\|en-US&rate=&kind=` | 主引擎 edge-tts → `audio/mpeg`，失败回退 say → `audio/wav`（200，Range 206）；头 `x-tts-engine/x-tts-voice/x-tts-cache/x-tts-rate/x-tts-pitch/x-tts-duration-ms`；同句缓存 HIT；文本 ≤200 字、rate 0.5–1.5、kind∈{word,listen,example,guide,other}；都失败 503 友好 JSON |
| GET | `/api/lookup?type=hanzi\|english&word=` | 自动注音+中文释义+例句：`{ok,type,word,phonetic,meaning,example,exampleTranslation?,source,sources,meaningSource,exampleSource,xinhuaEntryWord?,...}`；汉字 `pinyin-pro`+**新华字典**→本地→有道，英文本地 IPA→本地→有道；例句按新华→本地→有道标注 exampleSource；失败 `lexiconOk:false` 与可手填提示（旧字段/调用兼容）。详见 docs/XINHUA.md / docs/LEXICON.md |
| GET | `/api/overview` | 首页：3 个孩子、任务概要、词库（用于干扰项） |
| POST | `/api/session` | `{studentId}` → 调用 `buildSession`，返回带知识点的打乱计划 |
| POST | `/api/answer` | `{studentId, knowledgeId, correct, mode, questionType, rainbow?}` → 打分、记忆曲线、每日进度、星星 / 贴纸 / 成长摘要并持久化 |
| POST | `/api/reward/read` | `{studentId, knowledgeId}` → 每个词每天第一次读对可得读词星（不写答题记录） |
| POST | `/api/daily/login` | `{studentId}` → 当天第一次登录的固定轮转小惊喜与星星；同日重复调用 `alreadyClaimed: true` |
| POST | `/api/rewards/costume` | **v2 旧星星小铺已停用**：410，去 `/dressup` 小蛇衣橱按等级穿搭 |
| GET | `/api/challenge?studentId=` | 6 关解锁/进度、当前可闯关的已学词、题量 |
| POST | `/api/challenge/start` | `{studentId, levelId}` → 校验已学/上一关 cleared，attempts+1 |
| POST | `/api/challenge/complete` | `{studentId, levelId, correctCount, mistakes, totalQuestions}` → 首通奖励/星级/解锁下一关 |
| POST | `/api/snake/look` | `{studentId, look:{color,head,body,tail}}` → 一键保存已解锁穿搭（可传 null 脱下），不扣草莓 |
| GET | `/api/admin/overview` | 后台全量：词库、学生、设置、进度、最近 400 条记录、今日预览 |
| POST/PUT/DELETE | `/api/admin/knowledge[/:id]` | 词库增改删 |
| POST/PUT/DELETE | `/api/admin/students[/:id]` | 学生增改删（含个人设置） |
| PATCH | `/api/admin/settings` | 复习间隔、时区、答错重考间隔 |
| PATCH | `/api/admin/settings`（新增字段） | `rewards: { growthThresholds, dailyGoal, starRules, snakeLevels, challenge:{questionCount,replayReward,levels} }` → 调成长阈值、每日目标、草莓奖励规则、8 级阈值与 6 关奖励/题量 |
| POST / DELETE | `/api/admin/students/:id/avatar` | 上传 `{dataUrl}` 或恢复默认；文件最大 5MB、仅 JPG/PNG/WebP，保存到本机 `server/data/uploads/avatars/`，`avatarImage` 存相对路径 |
| GET | `/uploads/avatars/:file` | 本地上传头像的静态访问（与前端同源，不走外链） |
| POST | `/api/admin/reset` | 恢复预置演示数据 |

数据持久化策略：每次写入在同目录生成临时文件，`fsync` 后 `rename` 覆盖 `db.json`；写入事务在单进程内同步执行。上传头像为独立文件，`db.json` 只存 `/uploads/avatars/…` 相对 URL，重启与刷新后仍在；`server/data/uploads/` 已 gitignore。见 `server/store.mjs`、`server/migrate.mjs`。旧 v1 的 db.json 启动时自动补齐 `rewards` 与 `avatarImage: null`，`version` 仍是 1，迁移幂等、不重复发欢迎星。

---

## 测试与验收

需要 Chrome 的检查使用独立的临时数据库。

```bash
pnpm build
pnpm typecheck
pnpm test       # 167 个单测/API 测：v4.3 v43-snake3d 3 项
pnpm test:e2e   # 364 项：v1 76 + v2 76 + 听读音频 60 + 自动注音/释义 29 + v3 29 + 新题型/语音 33 + v4.1 24 + 字体 16 + v4.3 21（自动隔离 5192）
pnpm test:v41   # 只跑 3D/14级/9字/ETA 专项（24 项，隔离）
pnpm test:fonts # 只跑字体专项（16 项，隔离）
pnpm test:audio # 只跑听读按钮「真实 Audio」+ 再听一次语义专项（60 项）
pnpm test:lookup # 只跑后台自动注音/释义专项（29 项）
pnpm test:speaking # 只跑 listen/speak 新题型/语音容错专项（33 项，SpeechRecognition mock）
pnpm test:layout # 229 项：v1 81 + v2 86 + v3 62（自动隔离 5192）
# 一次运行完整检查
pnpm verify
```

`test:e2e` 由 `tools/run-isolated-e2e.mjs` 依次跑 `e2e.mjs`（76）、`e2e-v2.mjs`（76）、`e2e-audio.mjs`（60）、`e2e-lookup.mjs`（29）、`e2e-v3.mjs`（29）、`e2e-speaking.mjs`（33）、`e2e-v41.mjs`（24）、`e2e-fonts.mjs`（16）；`test:layout` 依次跑 `layout-check.mjs`（81）、`layout-v2.mjs`（86）、`layout-v3.mjs`（62）。runner 每次创建 `/tmp` 的临时 `XIAOSHE_DB`、在 5192 起隔离服务、跑完删掉（失败时保留），并在 `/api/health.storage` 确认不是正式库；所有脚本开头 `assertSafeE2eTarget` 会拒绝正式 `server/data/db.json`（5190），所以不会再误 reset 用户数据。报告分别为 `docs/e2e-report.json` / `docs/e2e-v2-report.json` / `docs/e2e-audio-report.json` / `docs/e2e-lookup-report.json` / `docs/e2e-v3-report.json` / `docs/e2e-speaking-report.json` / `docs/e2e-v41-report.json` / `docs/e2e-fonts-report.json`、`docs/layout-report.json` / `docs/layout-v2-report.json` / `docs/layout-v3-report.json`。

**v2 e2e 覆盖**：后台上传真实本地 PNG → 裁成 256×256 预览 → 保存 → 首页/底部栏图片头像 → 刷新仍在 → 恢复默认回 emoji；首次手势解锁语音；首页 / 游戏 / 学习卡 / 新题型 / 答对 / 吃饱 / 结算 / 新玩法引导都有 `window.__VOICE_LOG__` 探针；关闭语音引导后只记 skip 不调用 speak；静音后 `window.__AUDIO_LOG__` 不再产生可播放音效；经典一局 3 个新学；第 5 颗掌握触发绿芽→花环庆祝、首页进度/外形/小窝演化、8 件装扮页、花 3 星解锁并自动装备、首页爱心 + 游戏内 stage/equipped、记忆翻翻乐错配翻回→4 对通关→/api/answer 记录、听音摘果答对→通关、贴纸册类型/分类筛选、成长后台调整每日目标并还原、7 天贴纸历与每日目标。所有 run 都检查 Console error 0 与失败网络请求 0。

**听读专项 e2e（`e2e-audio.mjs`，60 项）**：逐按钮点击后读 `window.__VOICE_LOG__` 断言 `text/lang`，并读 **`window.__AUDIO_PLAY_LOG__`** 断言真实 `Audio.play()`：`state=playing/ended`、`engine=edge-tts`、`url=/api/tts?...`、`bytes`/`duration`/`durationMs`，`ended` 时 `currentTime>0`；还用浏览器资源计时证明 `/api/tts` HTTP 200 且响应体 >44 字节。覆盖英文 listen 新学卡（自动读词、大单词、例句、进入听音题自动读 kind=listen key=learn:auto-listen、`quiz-speak`）、只关语音引导时中文学习卡自动读词 / 大单词 / 再听一遍 / 例句仍生效、总静音时既不产生 speak 也没有新的 `/api/tts` requesting/playing、解除静音恢复、听音摘果 auto / `listen-speak` 读同一个目标词并按目标词语言。**「再听一次」语义**：学习卡读当前 word（非引导句）、listen 题读目标词；**speak 题不自动读目标词、无喇叭/再听一次，引导只说“看这个词，大声读出来”**（只有失败后的可选「听正确读音」）；听音摘果读 targetWord、记忆翻翻乐翻开第一张后读该牌所属目标词；首页与游戏草地无当前内容时不渲染「再听一次」，首页只有「听提示」才重播引导句。自动引导句仍照常播。

**自动注音/释义专项 e2e（`e2e-lookup.mjs`，25 项）**：后台新增汉字只输入「豆」→ 出现「识别中…」→ 拼音 `dòu`、中文释义「豆子，小小的、圆圆的」、例句「小豆子圆圆的，真可爱。」一起自动出现；手改三项点「重新识别」不被覆盖；清空后重识别自动回填；不手填四项直接保存；切换英文清掉旧三值，orange → IPA `/ˈɒrɪndʒ/`、中文释义「橙子；橙色」、例句 `I eat an orange.`（带中文翻译提示）并保存；打开已有「小」改成「苹果」→ 四项同步重算；全程 Console 0 error / 网络 0 error。
完整按钮-声音对照、根因与修复在 **[docs/AUDIO-MAP.md](docs/AUDIO-MAP.md)**。

### 服务端 TTS 与自动注音（本轮）

- **`server/tts.mjs`**：主引擎 `edge-tts`（`server/vendor/edge-tts` 的 7.4.2，`python3 -m edge_tts --voice=… --rate=… --pitch=… --text=<text> --write-media=<tmp>`），word/listen/example 默认 `zh-CN-XiaoxiaoNeural` / `en-US-JennyNeural`，guide 独立 `zh-CN-XiaoyiNeural` / `en-US-AnaNeural`；env `XIAOSHE_TTS_ZH_VOICE` / `XIAOSHE_TTS_EN_VOICE`（guide 用 `..._GUIDE_VOICE`）可覆盖，另有 Xiaoxiao/Jenny/Aria 备选列表在 health。生成 `.mp3`，缓存命中不再联网；文本 ≤200 字、lang 白名单、rate 0.5–1.5、kind∈{word,listen,example,guide,other}，否则 400。
- **兜底与参数**：edge 超时 25s/失败/网络断开时 `rememberError('edge-tts')` 并自动用 `spawn(say -v Tingting|Samantha -r … -o aiff -- text)` → `afconvert -f WAVE -d LEI16@22050` 的 `audio/wav`；say 也失败才 503 给前端 `speechSynthesis`（需 `getVoices` 非空）。全部用 spawn 参数数组、不走 shell（文本放 `--text=` 一个参数里，含 `$()`/`;`/开头 `-` 也只是文字）。word/listen **`-29%/+0Hz`**（rate .78；.82 时 -28%）、example **`-15%/+0Hz`**、guide 仍 `-6%/+8Hz`（按传入 rate 缩放，见 `edgeProsody`）；头 `x-tts-engine/x-tts-voice/x-tts-kind/x-tts-rate/x-tts-pitch/x-tts-cache/x-tts-duration-ms/x-tts-spoken-text/x-tts-pronunciation-source`。
- **缓存与预热**：缓存键含 `TTS_CACHE_VERSION`（v3）+ 引擎 + voice + rate + pitch + 内部 `ttsText`：edge → `.mp3`、say → `.wav`，都在 `server/data/tts-cache/`（gitignore）。**切换引擎/voice/ttsText 必换键；只要 edge 可用，即使磁盘上有旧 say WAV 也绝不会被提前 HIT（先尝试 edge，失败才看 say 缓存）。`tts-cache-v3-clear-voice-slow-2026-12-25` 首次升级会删除旧 v2 的 `.mp3` 和 `.wav`**；`.cache-version` 存版本。`/api/tts/health` 含 `cacheVersion/edgeTtsVersion/cacheComposition:{edge,say,total}/edgeGuideVoices/edgeKindProfiles/pronunciation`；正常状态 seed 116 / 扩展词表 122 条预热都应为 edge-tts、say=0。`server/prewarm.mjs` 在服务启动 800ms 后后台预热 51 词 + 51 例句 + 14 句常见引导（扩展词表 54 词 → 122，按文本去重；v4.2 并发 1，非 edge 补跑最多 3 轮；`XIAOSHE_TTS_PREWARM=0` 可关）。同请求 inflight 合并，temp→rename，失败/超时清临时文件；`server/index.mjs` 仅在 listen 后触发，不占启动返回。
- **前端播放**：`src/lib/ttsAudioBackend.ts` 依赖注入 `loadAudio/makeAudio/waitForUnlock/fallbackSpeech`；成功路径 `fetch('/api/tts?...&kind=…')` → audio blob（MP3 或 WAV）→ `Audio.play()` → `onended` 接队列；真实播放日志 `window.__AUDIO_PLAY_LOG__` 的 `engine` 直接取 `x-tts-engine`（`edge-tts` / `say`），并有 bytes/duration/currentTime；旧 `__AUDIO_LOG__` 仍只记 WebAudio 按钮音；`__VOICE_LOG__` 仍记统一队列的 text/lang/kind/source/key。
- **「再听一次」语义（2026-12-23 v4 修正）**：`GuideBanner` 只有传入 get_current 内容才渲染「再听一次」并 `speak(replay.text, …, kind=word|listen|…)`；首页/游戏草地/结算等无当前词/题干时隐藏它。引导条另有固定「听提示」（`data-testid=guide-hint`）只重播引导句。学习卡 → 当前 word；**listen 题 → 当前 word（kind=listen）；speak 题 → `replay=null`，彻底不显示/不读目标词**；听音摘果 → targetWord；记忆翻翻乐 → 翻牌后读刚翻开牌所属目标词。`__VOICE_LOG__`/`__AUDIO_PLAY_LOG__` 的点击记录 kind 为 word/listen（不是 guide），text 等于当前内容。
- **自动注音 + 释义/例句（新华字典主源）**：`server/pronounce.mjs` 的 `/api/lookup?type=hanzi|english&word=` 支持任意汉字/词组（`pinyin-pro`），英文本地 IPA 优先、未知词 dictionaryapi.dev 成功后写 `server/data/ipa-cache.json`；`server/xinhua.mjs` 用 `word.json`/`ci.json` **中文释义主源**（过滤古代、姓、地名、器皿、文言/引文，去 `～` 例词，幼儿友好短义；苹果因 ci 无词条从「苹」词条抽，标 `char-in-word`），未命中回退 `server/lexicon.mjs` 本地 49 词 → 有道。`/api/lookup` 返回 `meaning/example/exampleTranslation?/meaningSource/exampleSource/sources`；例句优先新华高置信句→本地精选→有道；英文仍是本地→有道。新华字典 `xinhua-cache.json` 成功 30 天，有道组合缓存 `lexicon-cache.json` 30 天/失败 5 分钟；缺数据/失败 `lexiconOk:false`+友好手填提示，不阻塞保存。筛选/缓存/隐私完整规则见 [docs/XINHUA.md](docs/XINHUA.md) / [docs/LEXICON.md](docs/LEXICON.md)。

### e2e 覆盖的主要路径

首页选小朋友（含任务概要切换）→ 开始 → 小蛇出发 → 知识卡（查看按钮/自动 TTS 可用）→「我读好啦」→ 随机 listen/speak 题 → 第一次故意读错/选错 → 温和提示/不扣饱食度/可重试 → 答对 → 吃掉 → 饱食度 +1、蛇身变长 → 连续完成 3 个新学 → 回窝走路 → 蜷起睡觉 → 结算卡（新学 3 / 复习 0 / 三颗星）→ 再学一次（只剩复习、不重复灌新词）→ 后台新增「彩虹」出现在词库和糖糖今日计划 → 修改并还原记忆曲线 → 3 张学生档案/学习记录 → 通过界面重置演示数据 → 糖糖到期复习随机题（该次取 listen 验证错选重排；speak 读错只重试不写错答）→ 答错后改到队尾 → 证明全程无 Console error / 无失败请求。

单元测试覆盖：新词升级、答对按间隔推进与封顶、答错降级与 10 分钟重试、到期筛选/排序、逾期质量优先、余量补弱、每日新词上限、同一自然日重复进入不灌新词、时区/日期边界、去重混排、新词汉字/英文交替、新添加词优先、纯函数不改入参等。

v2/v3 单测还覆盖：成长阈值不可回退、草莓奖励规则、连对/彩虹、每日目标与断签不清零、7 天礼、固定登录惊喜、草莓升级解锁/衣橱不扣草莓、闯关首通/重玩防刷、图鉴完成度；记忆翻翻乐的配对被洗牌可复现、错配判定与进度；听音摘果的选项同语言、不重复、题型切换；v1→v2 JSON 迁移幂等与 v2 奖励 API；头像上传/非法类型/格式不符/5MB 上限/恢复默认/重启后仍可访问；语音控制器的解锁、同一步去重、取消上一条、静音优先、读词优先、不支持时静默回退与存储异常兜底；WebAudio 静音持久化与 28ms 节流门限。

`tests/game.test.mjs` 额外用纯 reducer 单测覆盖：逐格转向、不能掉头、撞墙只停住、自撞重置、答对才加饱食度与蛇身、复习答错把当前题移到队尾、最后一口进入回窝/睡觉/结算。

---

## 设计取舍与已知边界

- **本地为本，联网只用于这些自动识别文字**：没有外部图片、字体、音频或 CDN；所有图形用 SVG/CSS，音效由 WebAudio 合成。① 主引擎 edge-tts 会把**待朗读的文字**发送给 Microsoft Edge 在线语音服务；成功后按全文缓存到 `server/data/tts-cache/`（gitignore），失败回退本机 `say`/`afconvert`。② 后台自动音标在本地 IPA/缓存都查不到时，服务端 `GET https://api.dictionaryapi.dev/api/v2/entries/en/<word>`，**只发送英文单词文本本身**；成功后写 `server/data/ipa-cache.json`。③ 后台自动中文释义/例句先在**安装在本机的新华字典数据**（`server/data/xinhua-dict/`）和本地精选词表里查，不发请求；都查不到时，服务端 `GET https://dict.youdao.com/jsonapi?q=<word>`，**只发送输入词文本本身（q 一个参数）**，成功后写 `server/data/lexicon-cache.json`（成功 30 天 / 失败 5 分钟）。三者都不发送学生名、学习记录、进度或答案。上传头像纯本机保存在 `server/data/uploads/avatars/`，不上传到任何第三方。新华字典数据源/许可/安装（`sh tools/setup-dict.sh`）见 docs/XINHUA.md。
- **语音判定与降级（v4）**：听音题必须选对，朗读题必须 ASR 判定通过或由老师点明确的「老师确认读对」才提交 correct:true；不会静默放行。`SpeechRecognition` 不可用/被拒/无麦克风/超时时给中文提示和重试，并显示老师确认折中；老师确认在记录中写 `speechFallback=teacher-confirmed`。旧「我读好啦」仍是学习卡的继续按钮，不是 speak 题的通过条件。详见 docs/QUESTION-TYPES.md。
- **不排名、不扣分**：答错只影响记忆曲线（降级 + 10 分钟后再来）和当次练习队列；没有游戏结束、没有倒计时、没有排行榜。升级/衣橱只按草莓等级解锁，**没有抽卡 / 概率 / 限时**；闯关答错可立即重试，不扣草莓、不失败。
- **语音链路**：主路径是服务端 edge-tts 神经语音 → `/api/tts` 的 MP3（word/listen/example 用 XiaoxiaoNeural / JennyNeural -29%/-15% +0Hz；guide 才是 Xiaoyi/Ana -6%/+8Hz）→ 前端 `Audio.play()`；edge 25s 超时/断网/报错时自动回退 macOS `say`/`afconvert` WAV，再失败才 `speechSynthesis`（必须有 voices，否则 skip）。`window.__AUDIO_PLAY_LOG__` 记 `requesting/loaded/playing/ended/blocked/cancelled/tts-error/fallback`、`engine=edge-tts|say`、bytes/duration/currentTime；`/api/tts/health` 公开 engine、edgeAvailable、voices、cacheCount、recentErrors。autoplay 被拒会记 `blocked` 并在下一次 pointerdown/keydown/click 重试；首次手势也会解锁播放。静音、语音引导开关、queue 的 140ms cancel→speak、优先级（guide 1 < auto 2 < manual 3）和 `cancelKind('guide')` 语义都保留；当前读数由 `onStart`（Audio play resolve）驱动，另有 20s startTimeout 与 2.5–15s 播放兜底。**手动读词/例句永远优先、不受语音引导开关影响**；所有儿童端语音最终都还经同一个 `speechQueue`，按钮点击音只是 WebAudio 反馈，绝不替代语音。逐按钮声音对照见 [docs/AUDIO-MAP.md](docs/AUDIO-MAP.md)，详见 DESIGN。
- **自动注音 + 中文释义/例句（新华字典主源）**：后台新增/编辑时，输入停顿 520ms 自动 `/api/lookup`，状态显示「识别中…」；结果一起写拼音/音标、中文释义、例句（英文另有 `exampleTranslation` 仅显示提示、不改 Knowledge 字段）。之后老师手改的字段单独保护、不被覆盖；改文字自动重新识别，切换类型立刻清旧三项，清空后点「重新识别」可重填。汉字用离线 `pinyin-pro`（长=cháng / 长大=zhǎng dà）；**中文释义优先查本机新华字典**，未命中回退本地精选→有道；英文仍本地→有道。成功缓存 30 天、失败缓存 5 分钟；失败 `lexiconOk:false`+友好提示不阻塞手填保存。校验/旧数据补全也走同一套（只补空字段，不覆盖老师值）。详见 [docs/XINHUA.md](docs/XINHUA.md) / [docs/LEXICON.md](docs/LEXICON.md)。
- **头像边界**：只接受 JPG / PNG / WebP，原图 >5MB、损坏、非图片都会给中文提示；浏览器端 canvas 居中裁正方形缩到 256×256，保存为 JPEG。GIF / 视频不支持。旧 `avatar` emoji 永远保留作 fallback（图片加载失败时自动变回 emoji）；`server/data/uploads/` 是运行时文件，不会进 git。
- **v2 的边界**：单机本地 JSON 与本地文件；成长/星星/每日/装扮的统计是激励设计，不是教育评估；每日目标与成长阈值只影响本机演示数据。
- **v1 的边界**：单机本地 JSON，不是多租户服务；没有登录/权限；内存中的会话队列不跨刷新保存（已作答进度会保存）；语音合成音色取决于系统；不同浏览器的 `SpeechRecognition` 行为有差异；间隔复习是受艾宾浩斯启发的可配置规则，不是经临床验证的个体记忆模型。
- **可能下一步**：更细的答题记录导出、更多题型/配图上传、老师口令、按主题筛选的复习、FSRS 类自适应难度、离线 PWA，以及让孩子自己查看「小蛇的成长」页面。

---

## 文档

- [docs/DESIGN.md](docs/DESIGN.md)：记忆曲线、调度器公式、组卷流程、为什么不是简单随机
- [AGENTS.md](AGENTS.md)：后续 agent / 开发者的项目约束与验收命令
- [docs/AUDIO-MAP.md](docs/AUDIO-MAP.md)：儿童端按钮 → 应该播什么 / 语言 / 开关语义与根因修复
- [docs/QUESTION-TYPES.md](docs/QUESTION-TYPES.md)：v4 listen/speak 新题型、ASR 判定、明确老师确认降级、风险
- [docs/V4.1-3D.md](docs/V4.1-3D.md)：14 级装饰、解锁 ETA、Three.js + R3F 3D 小蛇、性能与 2D 降级
- [docs/V4.3-3D.md](docs/V4.3-3D.md)：v4.3 按参考图重做：盘卧管身、744 立体鳞片、连续奶黄腹带、金琥珀眼/笑嘴、配件重锚、2D 新画风、帧率/DPR/体积实测
- [docs/TYPOGRAPHY.md](docs/TYPOGRAPHY.md)：v4.2 标准简体黑体栈、字重/字形约束与 computed-style 证据
- [docs/TTS-PRONUNCIATION.md](docs/TTS-PRONUNCIATION.md)：v4.2 慢而准朗读、多音字 override 与 54 词实测表
