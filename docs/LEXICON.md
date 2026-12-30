# 自动中文释义 / 例句 / 拼音·音标（后台词库）

> 2026-12-23 · 在原有 `/api/lookup` 自动拼音/音标上扩展。
>
> **2026-12-23 更新**：中文释义主源已改为**新华字典**（`meaningSource:'xinhua-dict'`，见 [XINHUA.md](XINHUA.md)）。本文第 3/4 节已按“新华→本地→有道”更新；英文仍为本地→有道。老师新增/编辑词时，只需输入汉字或英文单词；解析成功后四个字段（拼音/音标、中文释义、例句）一起填好，仍可手改后保存。学习卡和 `Knowledge{meaning,example}` 字段/数据结构未变。

## 1. 从输入到保存

1. `WordEditor` 输入 `word` 停 520ms（统一 debounce）→ `GET /api/lookup?type=hanzi|english&word=…`。
2. 加载中 `phonetic-status[data-state=loading]` 文本及中文释义/例句输入框占位显示「识别中…」。
3. 响应回来且请求仍是最新：自动写 `phonetic`（拼音/音标）、`meaning`（中文释义）、`example`（例句）；`exampleTranslation` 只作为输入框下方「例句中文：…」提示（可选，不写入 Knowledge、不改学习卡字段）。`phonetic-status` 变 `ready`，提示「已自动识别拼音、中文释义和例句，可以手动修改。」
4. 老师手动改某个字段后，该字段进入**手改保护**：自动结果/「重新识别」都不覆盖它。三个字段分别独立判断，不是一刀切。
5. **重新识别**：点 `lookup-again` 重新 debounce 请求；只填没有手改保护（空着或此次自动填）的字段，手改值保留。把字段**清空**会解除该字段的手改保护，再点重新识别即按最新响应重填。
6. 改 `word`：立刻清 `phonetic/meaning/example`（以及可选翻译显示），重新识别四项；切换 中/英文：立即清这四个旧值并重新识别（不合法就友好提示/等输入）。
7. 已存在词打开时：已有四项**原样保留**，不主动重查（缺失的字段才触发补全）。改词才重算；手改字段依然保护。`保存` 仍只校验四字段非空，自动识别失败不阻塞：可在提示下补完手填再保存。
8. API 失败/没查到会显示中文提示（如「释义小助手暂时没有回应，可以手动补一下中文释义和例句」），不清空已填；`lookup-again` 可重试。

## 2. `GET /api/lookup` 返回

旧字段全部保留，并新增：

```json
{
  "ok": true,
  "type": "english",
  "word": "orange",
  "phonetic": "/ˈɒrɪndʒ/",
  "source": "local-ipa",
  "meaning": "橙子；橙色",
  "example": "I eat an orange.",
  "exampleTranslation": "我吃一个橙子。",
  "lexiconOk": true,
  "meaningSource": "local-lexicon",
  "exampleSource": "local-lexicon",
  "lexiconSource": "local-lexicon",
  "sources": { "phonetic": "local-ipa", "meaning": "local-lexicon", "example": "local-lexicon" }
}
```

- `source` 保持旧的**读音来源**：`pinyin-pro | local-ipa | dictionaryapi | cache`；拆开后的来源在 `sources.phonetic / sources.meaning / sources.example` 与 `meaningSource`/`exampleSource`/`lexiconSource`。释义来源为 **`xinhua-dict`**（中文主源）或 `local-lexicon | youdao | cache`；例句来源为 **`xinhua-dict | local-lexicon | youdao`**。失败时 cache 可为 `cache-negative`，且 `lexiconOk:false`、`lexiconError`。
- `ok = 读音成功 || 释义成功`（为了旧调用兼容：未知英文只有读音成功仍为 `ok:true`；此时看 `lexiconOk:false` 和提示）。`meaning`、`example` 永远字符串，没有就 `''`；`exampleTranslation` 只在有值时出现。
- 非法 type/空 word/空格多个英文词仍 400 `{ok:false,error}`（旧行为）。对拼音/音标失败但仍释义成功的词，返回释义并 `ok:true`、`phonetic:''`；词编辑器会使用可用字段，并在状态行提示手动补缺的。
- `lexicon` 是独立服务，`createApp()` 返回里也暴露 `pronounce`/`lexicon` 便于测试；`createApp({lookupFetch})` 只为读音注入时，lexicon 自动禁用外网（但本地词表仍命中），旧 pronunciation 测试不会访问有道。

## 3. 数据源链条与隐私（2026-12-23 新华字典更新）

- **中文主源：新华字典**（`server/xinhua.mjs`）。`word.json` 单字；`ci.json` 多字；缺失 ci（实测苹果）从单字词条方括号释义抽。完整安装 `pnpm setup:dict` → `server/data/xinhua-dict/`（约 53MB，gitignore）；数据与许可/清洗/缓存见 [XINHUA.md](XINHUA.md)。成功 `meaningSource:'xinhua-dict'`。
- **中文回退**：本地精选 `local-lexicon` → 有道 `youdao`；无数据时 `xinhua.lookup` 返回 unavailable，绝不阻塞。英文仍是 local → youdao（不查新华）。
- **本地精选 49 词**：seed 42（21 中文的 meaning 现在来自新华字典摘要 `XINHUA_CURATED_MEANINGS`；原 21 中文例句逐字保留；21 英文 untouched）+ 补充 苹果/外/里/门/雪/orange/tiger。本地命中零外发；来源 local-lexicon。
- **有道回退**（中文只在新华/本地都无时）：`GET https://dict.youdao.com/jsonapi?q=<word>`，仅发送输入词文本（q 一个参数），6.5s 超时。中文读 `newhh...sense[].def[]/examples[]` 与 `blng_sents_part.sentence-pair`；英文读 `ec...tr[].l.i[]`、`blng_sents_part`。以下第4节的中文解析规则仅用于此回退（及回退英文例句）；字段与旧版相同。
- **隐私**：中文/英文自动音标在本地 IPA/缓存都查不到时只发送英文单词到 dictionaryapi.dev；中文释义/例句在新华/本地都查不到时才把词文本发给 dict.youdao.com；edge-tts 发送待朗读文字。三者都不带学生名/进度/答案，详见 README 隐私段。新华数据集安装在本机磁盘，查新华不会外发。
- **例句优先级**：新华字典可用的严格短句（极少数高置信）→ 本地精选例句 → 有道双语例句；`exampleSource` 如实分别标注 `xinhua-dict | local-lexicon | youdao`。本批豆/外/长/苹果/雪 都是 `local-lexicon`（新华无完整幼儿句；原 seed 好例句保留；外/里/门/雪补了本地短句）。
- **失败/离线**：lexicon 层 `{ok:false, meaning:'', example:'', error:'…手动补一下…'}`；完整 `/api/lookup` 若读音仍成功则 `ok:true, lexiconOk:false, lexiconError`；UI 提示手填不阻塞保存。没有机器翻译备用源，不编造释义。新华仅成功缓存，未命中不伪造缓存。

## 5. 英文释义/例句的清洗

实现：`parseYoudaoEnglish(word, data)`：

- 从 `ec.word[0].trs[].tr[].l.i[]` 取中文翻译；删掉 `n.` `v.` `adj.` `adv.` `prep.` 等词性前缀、删括号内容；按 `；`/`;` 拆义项，**丢弃含人名/地名/姓氏/旧时/旧称/比喻/俚语/方言或本身是英文词性标签**的义项。
- 每个义项按逗号取最靠前的常用短义；学龄前**只保留第一条最常用义**（`unique[0]`）：orange→`橙子`（把「橙」「柑橘」「橙；柑橘」归一为橙子，不把「橙树/橙黄色蝴蝶/地名」混进来）、banana→`香蕉`、tiger→`老虎`（丢弃「凶暴的人」第二义）；意义长度 ≤60。
- 英文例句：从 `blng_sents_part.sentence-pair` 挑**含完整单词（词边界）、句长 8–80 字符、最短**的英文句；追加句号；例：orange→`I plucked an orange from the tree.`、tiger→`The tiger prowled through the undergrowth.`、banana→`The banana smells good.`（最多 80 字，去掉多余符号）。带对应中文 `exampleTranslation`。没有短句时回退 `I like <word>.`（并给「我喜欢…。」翻译），避免空例句。
- e2e/本地补充词手动校验过的更短更常用例句优先是在本地词表里（orange `I eat an orange.`、tiger `The tiger is big and strong.`、苹果），所以 acceptance 的示例用词天然友好。在线真实词典仍可能语义/风格不完美（见风险）。

## 6. 缓存：`server/data/lexicon-cache.json` / `server/data/xinhua-cache.json`

- 独立于原有 `server/data/ipa-cache.json`。`.gitignore` 已忽略这些文件。格式 `{version:3, entries:{ "type:word": {ok, meaning, example, exampleTranslation?, source, meaningSource, exampleSource, at, expiresAt} }}`。关键词位 lower-case（英文）。新华另有 `server/data/xinhua-cache.json`：成功 TTL 30 天（version 1），重启命中 `cacheHit`。
- **成功 TTL = 30 天**（`LEXICON_TTL_MS`）。命中返回 `source:'cache'`，不再发网；服务重启读同一文件仍命中（持久缓存）。
- **失败缓存 TTL = 5 分钟**（`LEXICON_FAILURE_TTL_MS`），防止离线/限流时反复打外部；返回 `source:'cache-negative'`、原 `error`。到期自动重试。`local-lexicon` 不写 cache 文件（无必要，常驻）。
- 缓存写失败不影响本次 lookup；文件损坏按空 cache。修改词典逻辑不强制清缓存（若改筛选规则需手动删 `lexicon-cache.json` / `xinhua-cache.json` 重新取；`LEXICON_CACHE_VERSION=3`）。缓存文件本地，含查询过的词与释义，不入 git。
- 有道 404/5xx/网络超时/无有效释义都走失败缓存与手填提示；不返回 `ok:true` 的半成品。

## 7. 测试与验收

- `tests/lexicon.test.mjs`（6 个）：本地 seed 词/补充词 + 零外发；中文主源转新华后相应断言已更新；有道中文解析 豆→豆子 / 长→最常用形容词义 / 苹果→水果短义，过滤古代/姓/器皿；英文 orange/banana/tiger 去词性标签、取最常用义、短例句+中文翻译；成功缓存 30 天/重启命中/过期重查 + URL 仅 `q`；失败 ok:false+手填提示、404、失败缓存 5 分钟/过期重试、无 fetch；`/api/lookup` 集成返回 meaning/example/exampleTranslation + 旧 phonetic/source，本地不外发，在线失败仍可手填。
- `tools/e2e-lookup.mjs` 扩成 **29 项**：新增 豆 只输入就是 `dòu`+新华「豆子，也指豆类植物。」+`小豆子圆圆的，真可爱。`，无「古代/器皿」；手改三项点「重新识别」不被覆盖；清空重识别自动回填；不手填任何字段保存；切英文立即清三项旧值，orange 自动 `/ˈɒrɪndʒ/`+`橙子；橙色`+`I eat an orange.`（带中文翻译提示），不手填保存；新增 雪 → `xuě` + 新华「天气很冷时，从天上落下的白色结晶物。」+ 例句；编辑 h02 小→苹果同步重算并落盘。全程 Console/network 0 error。截图 `e2e-lookup-xinhua-autofill.png`、`e2e-lookup-autofill.png`、`e2e-lookup-english-autofill.png` 等。
- 全量最终数字见 `README.md`：新华更新后 **164 单测 / 343 e2e / 229 layout**（原 144 / 255 / 228 及新华基线全部继续通过；旧断言未删弱）。截图 70 张。
- 无外网 fixture：`tests/fixtures/youdao-lexicon.json`（有道 6 词）、`tests/fixtures/xinhua-sample.json`（新华 word/ci 样本：豆外长雪苹/水果西瓜）。新 `tests/xinhua.test.mjs` 5 项验证解析/缓存/回退/API。e2e 用本地词表 + 已安装新华数据，不访问外部。

## 8. 风险 / 边界

- 有道/词典api 是免费外部服务，可能限流、改字段或断网；已做 6.5s 超时、失败缓存、提示手填，但**首次在线查询仍依赖网络**。本地 49 词不受影响。成功结果 TTL 30 天；若在线词义以后更新，最多 30 天后重取（或删 `lexicon-cache.json`）。
- 自动选义是启发式，不等同人工审校；新华主源下当前 26 个常用词有校过短义，其余通用解析可能回退本地/有道；不完美。**老师可在保存前手改，手改不被后续重识别覆盖**；保存前可看到全部四项。
- `exampleTranslation` 仅 UI 提示，不进入 `Knowledge`（不改变学习卡/API 数据结构）；若未来要存，必须新增可选字段并迁移，不影响旧字段名。
- 本地补词（苹果/orange/tiger/外/里/门/雪）是精选；中文未命中新华时才用有道清洗；英文仍用有道。硬过滤词表可能误伤某些正常义，老师手填即可；失败/无结果不会阻塞保存。
- 请求只外发 `q=<word>`；但输入词文本本身就是用户输入，请勿在词输入框粘贴隐私句子。该外发已在 README 隐私段告知。
- 旧 `ipa-cache.json` 行为不变；`lexicon-cache.json`/`xinhua-cache.json` 已 gitignore。数据库 schema/学习卡字段名原样，无 migration 需求；当前 24 个中文 meaning 已回填新华摘要（21 seed 例句保留），英文不动。
