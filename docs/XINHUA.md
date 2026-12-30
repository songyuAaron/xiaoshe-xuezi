# 新华字典中文释义（v3.2）

> 2026-12-23 · 后台 `/api/lookup` 的中文释义主源已从本地/有道改为 **新华字典**。
> 单词拼音/音标逻辑、WordEditor 自动填四项与手改保护、英文释义/例句仍按 [LEXICON.md](LEXICON.md)。

## 1. 数据与许可

- 数据源：[pwxcoo/chinese-xinhua](https://github.com/pwxcoo/chinese-xinhua) 的 `data/word.json`（**16,142 个汉字**，含 word/oldword/strokes/pinyin/radicals/explanation/more）和 `data/ci.json`（**264,434 个词语**，`{ci, explanation}`）。README 最后 changelog 为 2018-12-16（`chinese-xinhua-2018-12-16`）。
- 许可：仓库的 GitHub 元数据显示 **MIT License**；其 README 同时说明数据是“从网上收集整理、无任何商业目的，如有侵权会删除”。若用于正式商业发布，请再复核数据集许可/来源；本项目只在**后台自动补词**时读取本地数据，不重新分发为公共数据集。
- `ci.json` 实测**没有「苹果」词条**（精确匹配 0 条；`word.json`也没有多字「苹果」）。因此多字词优先 ci；无 ci 时从单字词条的［苹果］等方括号释义抽取（如 `苹` → `［苹果］落叶乔木…`，输出标 `xinhuaEntryWord:'苹'`、`xinhuaEntryKind:'char-in-word'`）。仅命中指针式“见葡”时会被拒绝，避免无效释义。

### 安装（大文件不提交 Git）

```bash
sh tools/setup-dict.sh        # 或 pnpm setup:dict
# 已存在且 SHA-256 匹配会跳过；FORCE=1 sh tools/setup-dict.sh 重新下载
```

- 下载到 `server/data/xinhua-dict/word.json`（约 25 MB）与 `ci.json`（约 25 MB），目录已在 `.gitignore`；脚本固定校验值：
  - word `8ae3453eacc5b0f3fdfba47eac8bb686cd73914d278e8b851ae6ef81082f80e7`
  - ci `739e086d61dc9b95cd1df92095720e6391f952a41c476d3281ef95ebed869a09`
- 写入方式：curl 到临时文件 → SHA-256 验证 → 原子 rename。服务重启时 `server/xinhua.mjs` 从磁盘读取（懒加载一次建 Map）；安装后重启仍然可用，不靠临时文件/内存，也不会因为重启丢。
- 未安装/文件缺损时**不捕获也不阻塞**：`xinhua.lookup` 返回 `{ok:false, unavailable:true}`，lexicon 自动回退到本地精选 → 有道，提示手动补全，WordEditor 行为不变。
- 没有裁剪版入库：完整数据集需要覆盖任意查词；只在运行时按查过的词缓存精简结果。若只要部署词库现有词，仍建议安装完整数据（下载脚本幂等）。缓存文件：`server/data/xinhua-cache.json`（gitignore）。

## 2. 优先级与来源

中文查词：

1. **新华字典** `word.json`（单字）/ `ci.json`（多字）→ `meaningSource:'xinhua-dict'`。
2. 新华未命中/数据不可用 → 本地精选（`local-lexicon`）。
3. 本地也无 → 有道 `dict.youdao.com/jsonapi?q=<word>`（`youdao`）；失败返回手填提示，不阻塞保存。
4. 英文仍为 本地精选 → 有道，`meaningSource` 同 `local-lexicon` / `youdao`（英文不查新华）。

- `/api/lookup?type=hanzi&word=…` 还返回 `exampleSource`；来源可为 `xinhua-dict | local-lexicon | youdao`。`meaningSource` 与 `exampleSource` 是独立字段，不为同一来源硬凑。
- 顶层 `source` 仍是旧的**读音来源**（`pinyin-pro/local-ipa/dictionaryapi/cache`）；`sources:{phonetic,meaning,example}` + `meaningSource/exampleSource` 给出完整拆分。`lexiconOk` 仍表示释义/例句查询成功；个别只有释义没有例句时 `ok:true, example:''`（UI 提示手动补）。
- 新增透明字段 `xinhuaEntryWord`/`xinhuaEntryKind`（仅从单字/方括号路径时出现，例如 苹果→苹 / char-in-word；`sourceRevision:'chinese-xinhua-2018-12-16'`）。
- **例句优先级**：新华字典不提供完整幼儿句，多为“～”例词/古书引文。`extractXinhuaExample` 只接受极少数能去占位并成为短句的高置信候选；当前人工校过的 26 个短义词条不使用生硬例词（返回空），优先回退**本地精选例句（`local-lexicon`）**→ **有道双语例句（`youdao`）**。因此本批 豆/外/长/苹果/雪 的 `exampleSource` 都是 `local-lexicon`（原 seed 例句较优的保留；外/里/门/雪 补了简短中文例句）。这是有意回退，不是漏取。

## 3. 解析/清洗规则（幼儿友好优先）

实现 `server/xinhua.mjs` 的 `parseXinhuaWordDefinition / parseXinhuaCiDefinition / cleanXinhuaDefinition`：

- **现代义**：在 `explanation` 中找“字 + 拼音”的现代条目起点（如 `豆 dòu` 后 ①②、`外wài` 后的 ⒈⒉、`雪xuě`），切掉后面的【豆豉】等词条；只取编号义项里的现代短义，不读 `more` 中大段甲骨/说文引文。
- **过滤古义/生僻义**：命中 `古代|古时|古义|文言|通假|姓氏|^姓|人名|地名|国名|年号|祭祀|礼器|器皿|朝代|旧称|方言|书面语|本义|象形|会意|形声|《|--|—|借指` 的候选跳过。豆古义「古代盛食物的器具」和「姓」被跳过 → 「豆类植物」/「豆子」。
- **去 ~ 占位**：删掉 `～`/`~` 引出的例词片段（如 `～面`、`～兆丰年`），去括号注释/题头编号/多余引号；不在释义留 `～`、古书引文或“①”编号。
- **精选短义表** `XINHUA_CURATED_MEANINGS`：给当前词库 21 个汉字和 外/里/门/雪/苹果 26 个词做了人工复核的幼儿版一句摘要（仍从新华字典对应词条选取的核心现代义，不是另编数据源）；其余字词走通用解析器，不会因没有手调条目就停止工作。摘要例：
  - 豆 → `豆子，也指豆类植物。`（不用古代食器/姓）
  - 外 → `跟“内”“里”相对，指外面。`
  - 长 → `长度大；两端之间的距离大，跟“短”相对。多音字：长大、长辈的“长”读 zhǎng。`
  - 苹果 → `苹果，一种圆圆的、甜甜的水果，长在苹果树上。`（从 `苹` 词条抽）
  - 雪 → `天气很冷时，从天上落下的白色结晶物。`
- **长多音字**：保留原 pinyin-pro 读音 `cháng`（读词卡/拼音），释义补“长大、长辈的‘长’读 zhǎng”注记；`长大` 的拼音仍 `zhǎng dà` 不受影响。长短与现代常用“两端距离大”优先，不取“长处/长度”名词或古义/姓。
- **ci 词语**：去 `1. 2.` 编号，取最前面仍通过过滤的一条现代义（如 水果→“供食用的含水分较多的植物果实的统称”）；不直接拼漫画式长句，长度 ≤100。通用解析不求全，查不到就回退本地/有道，不产生错误释义。
- 现有 42 seed/知识的中文释义也改为《新华字典》摘要（`server/seed.mjs` 引用 `XINHUA_CURATED_MEANINGS`）；**例句逐字保留原 seed 的 21 句**（local-lexicon），英文 21 词完全不动。

## 4. 缓存

- **新华缓存** `server/data/xinhua-cache.json`：`{version:1, entries:{word:{meaning, meaningSource:'xinhua-dict', entryWord, entryKind, at, expiresAt, sourceRevision}}}`，成功 TTL **30 天**（`XINHUA_TTL_MS`）；重启后命中并带 `cacheHit:true`，不必读 25MB JSON。过期重新解析；只有成功写缓存，未命中不写假条目。缓存文件不上传 git。
- 本地词表始终常驻，优先于有道；lexicon 组合缓存 `lexicon-cache.json` 升 `version 3`（旧 v2 自动作废），保留成功 30 天/失败 5 分钟。新华缺失时 lexicon 会走现有有道失败缓存，提示手填。
- 需要按新规则重算：删 `server/data/xinhua-cache.json`/`lexicon-cache.json` 后重启；仅部署安装数据不自动改已存 Knowledge 的释义。

## 5. 词库字段来源
- `/api/lookup` 现已返回：豆 `meaningSource:xinhua-dict, exampleSource:local-lexicon`；外、长、苹果同；英文 orange 保持 `local-lexicon`；`source` 仍是读音 `pinyin-pro/local-ipa`。逐条见测试输出/README。

## 6. 测试 / 验收

- `tests/xinhua.test.mjs`（新增 **5**）：`parseXinhuaWordDefinition` 豆/外/长/雪 去古义/姓/`～`，长含 zhǎng 多音字；ci 水果解析、苹果从「苹」［苹果］得到 `char-in-word`；xinhua-cache 30 天重启命中/过期/缺数据 unavailable；新华缺→本地→有道的分源；API 实测 豆/外/长/苹果 全 `meaningSource:'xinhua-dict'` + `exampleSource:'local-lexicon'`，英文 orange 保持。用 `tests/fixtures/xinhua-sample.json` 小样本，不依赖运行时大文件/外网。
- `tests/lexicon.test.mjs` 6 个已按新中文来源更新（仍保留有道解析单测）；`tests/pronunciation.test.mjs` 6 个继续过（读音旧契约不变）。
- `tools/e2e-lookup.mjs` 现 **29 项**：豆自动 `dòu` + 新华「豆子，也指豆类植物。」+ 例句，手改保护/清空重填，不手填保存；orange 四项；**新增 雪** → `xuě` +「天气很冷时，从天上落下的白色结晶物。」+ 例句，保存；编辑 小→苹果 重新算新华释义/例句。截图 `shots/e2e-lookup-xinhua-autofill.png` 新增，另有 `e2e-lookup-autofill.png` 等。
- 全量：**164 单测 / 343 e2e / 229 layout**（原 144/255/228 与新华基线均通过）；截图 **70** 张。详见 README。
- 真实 5190 实测 `/api/lookup` 豆/外/长/苹果 `meaningSource=xinhua-dict`，并确认 5190 health 200；重启后仍可用（已实测重启 + 数据文件持久）。

## 7. 风险 / 边界

- 数据源时效：2018 年整理，个别字词定义缺/老/或 explanation 截断；当前 26 个常用词用人工校过短义，其他走通用解析并可能回退有道。`苹果`/`葡萄`等 ci 缺词条是真实缺口，已用单字方括号释义/拒绝指针义处理，不是硬编码“所有词都新华”。
- 许可：仓库 MIT 标记与 README“从网上收集、非商业”的声明并存；正式商用请复核，不要直接把全量数据集再分发。当前仅 gitignore 本地安装。
- 新华字典为书面释义风格，虽人工压短但不保证每词幼儿完全理解；老师仍能看四项并手改，手改保护。释义筛选是启发式，古义过滤可能误伤正常义，未命中会回退。
- 新华数据/cache 都不入库：部署后需跑 `pnpm setup:dict`（我们已在本机安装并验证重启持久）；无数据时自动回退本地/有道，不会报错/阻塞；但“主源全是新华”依赖本机数据安装。cache TTL 30 天内不自动感知上游修订，删 cache 可重取。
- 本次只回填 24 个中文 knowledge 的 meaning + 少数例句；未存 `meaningSource` 到 Knowledge（API 实时返回 sources），也没改 schema。学习卡的例句、题目都读更新后的字段。未做全词库批量自动回填（只当前 24 个）。
