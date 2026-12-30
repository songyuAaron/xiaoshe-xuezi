# TTS 发音审校（v4.2 · 慢而准）

> 2026-12-25 · 本表是**实际 /api/tts 返回的 header + 时长**逐词审计；未用孤立单字的 ASR 当硬证据（本轮环境没有 whisper/vosk），真人试听仍是最后一道验收。

## 1. 朗读声线与节奏（只改服务端，不改显示字）

| 用途 | 中文声线 | 英文声线 | 语速（frontend rate=0.78 / guide=0.96） | pitch |
|---|---|---|---|---|
| word / listen（学词、听音题） | **zh-CN-XiaoxiaoNeural**（清晰） | **en-US-JennyNeural**（清晰） | **-29% / -29%** | **+0Hz** |
| example（例句） | zh-CN-XiaoxiaoNeural | en-US-JennyNeural | **-15%** | **+0Hz** |
| guide（只有引导句保留可爱） | zh-CN-XiaoyiNeural | en-US-AnaNeural | -6% | +8Hz |

- 词/听音用 EDGE_STYLES referenceRate=.82，前端/预热 rate=.78 → -28%*(.82/.78) 四舍五入 **-29%**；比旧 word/listen -12% 慢很多。pitch 从 +5Hz 调为 **+0Hz**（edge-tts 要求带符号，无升调）。example 从 -8%/+6Hz 改为 **-15%/+0Hz**。guide 不变可爱。
- 默认声音：EDGE_DEFAULT_VOICES zh=zh-CN-XiaoxiaoNeural / en=en-US-JennyNeural；EDGE_GUIDE_VOICES zh=zh-CN-XiaoyiNeural / en=en-US-AnaNeural。env XIAOSHE_TTS_ZH_VOICE / EN_VOICE 可改学习声线，XIAOSHE_TTS_*_GUIDE_VOICE 可改引导声线。
- 缓存版本 **tts-cache-v3-clear-voice-slow-2026-12-25**：升级时清掉旧 v2 的 mp3+wav，key 还带 version/voice/rate/pitch/内部 ttsText，保证不命中旧声音旧速度。
- edge 超时 15s→25s（新的清晰声线 + 冷连接可能 14s；慢可以等，不能退回错误音色）。edge 仍为主引擎；服务端 say WAV 只是失败兜底；前端 speechSynthesis 最后兜底。
- 实测 扩展词表 预热：**122/122 条 edge-tts、say=0、failed=0**（54 词 + 54 例句 + 14 引导，去重后 122）；重启后 122 条全部缓存命中、recentErrors=[]。
- 失败重试：启动 prewarm 并发 1，最多再补跑 3 轮非 edge 句（本轮网络抖动时 19→2→0，最终全部 edge）。

## 2. 多音字/读音 override（内部 ttsText，不改显示）

- 表在 **server/pronunciation.mjs**：HANZI_PRONUNCIATION_AUDIT 33 条（30 seed + 扩展词 外/里/门），ENGLISH_PRONUNCIATION_AUDIT 21 条，版本 tts-pronunciation-audit-2026-12-25。
- 只有 2 条真正替换，均同音同调（不是改字义，只给 TTS 听）：
  - **长 → 常**（都读 cháng），避免多音读成 zhǎng；
  - **分 → 芬**（都读 fēn），避免多音读成 fèn。
- 其他 31 个汉字经 pinyin-pro 与词库 phonetic 逐字核对且为单读/默认常用读；英文 21 词全部常见单读，用清晰 Jenny 慢读，不替换。
- 显示 word、拼音、释义、例句、记录一律不变；响应头 x-tts-spoken-text/x-tts-pronunciation-source 供审计，健康检查 pronunciation 只列 override。老师之后新加的词不在这张 54 词表，仍按原文安全默认（未知多音字可能再需审）。

## 3. 实际逐词审计（/api/tts?text=<word>&rate=0.78&kind=word）

全部 54 词返回 **200 / edge-tts / cache HIT**，voice 分别 zh-CN-XiaoxiaoNeural（33 汉字）与 en-US-JennyNeural（21 英文），rate 全部 **-29%**、pitch **+0Hz**，时长 1392–2232ms（平均 1706ms）。命中 source：word 52、override 2。

### 33 个汉字

| 显示字 | 词库拼音 | TTS 文本 | 来源 | 实际 voice | rate / pitch | 音频时长 | 审校说明 |
|---|---|---|---|---|---|---|---|
| 豆 | dòu | 豆 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 单读 dòu（豆子） |
| 小 | xiǎo | 小 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1512ms | 单读 xiǎo（大小） |
| 点 | diǎn | 点 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 单读 diǎn（一点） |
| 勺 | sháo | 勺 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1560ms | 单读 sháo（勺子） |
| 工 | gōng | 工 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1440ms | 单读 gōng（工作） |
| 厂 | chǎng | 厂 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 单读 chǎng（工厂） |
| 问 | wèn | 问 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1440ms | 单读 wèn（问一问） |
| 高 | gāo | 高 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 单读 gāo（高低） |
| 气 | qì | 气 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1536ms | 单读 qì（空气） |
| 面 | miàn | 面 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 单读 miàn（脸面、面条） |
| 刀 | dāo | 刀 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 单读 dāo（小刀） |
| 分 | fēn | 芬 | **override** | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1488ms | 多音 fēn/fèn；换成同音同调常用字“芬”读 fēn（不是 fèn） |
| 开 | kāi | 开 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1512ms | 单读 kāi（打开） |
| 出 | chū | 出 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1488ms | 单读 chū（出来） |
| 长 | cháng | 常 | **override** | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 多音 cháng/zhǎng；词库义为长短，用同音同调常用字“常”读 cháng（不是 zhǎng） |
| 多 | duō | 多 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1416ms | 单读 duō（多少） |
| 少 | shǎo | 少 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1584ms | 多音 shǎo/shào；词库义为数量小、孤立单字最常用读 shǎo（不是 shào） |
| 半 | bàn | 半 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 单读 bàn（一半） |
| 关 | guān | 关 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 单读 guān（关门） |
| 入 | rù | 入 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 单读 rù（出入） |
| 弓 | gōng | 弓 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1440ms | 单读 gōng（弓弦） |
| 六 | liù | 六 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1488ms | 数字单读 liù（不按地名六安的 lù） |
| 七 | qī | 七 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1536ms | 单读 qī（六加一） |
| 牛 | niú | 牛 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1440ms | 单读 niú（黄牛） |
| 四 | sì | 四 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1584ms | 单读 sì（三加一） |
| 五 | wǔ | 五 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1440ms | 单读 wǔ（四加一） |
| 八 | bā | 八 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 单读 bā（七加一） |
| 果 | guǒ | 果 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 单读 guǒ（果子） |
| 山 | shān | 山 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1584ms | 单读 shān（大山） |
| 大 | dà | 大 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1464ms | 单读 dà（大小；不按“大夫”的 dài） |
| 外 | wài | 外 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1488ms | 扩展词；单读 wài（外面） |
| 里 | lǐ | 里 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1440ms | 扩展词；单读 lǐ（里面） |
| 门 | mén | 门 | word | zh-CN-XiaoxiaoNeural | -29% / +0Hz | 1392ms | 扩展词；单读 mén（门口） |

### 21 个英文词

| Word | IPA | TTS 文本 | 来源 | 实际 voice | rate / pitch | 音频时长 |
|---|---|---|---|---|---|---|
| apple | /ˈæpəl/ | apple | word | en-US-JennyNeural | -29% / +0Hz | 2064ms |
| banana | /bəˈnɑːnə/ | banana | word | en-US-JennyNeural | -29% / +0Hz | 2232ms |
| cat | /kæt/ | cat | word | en-US-JennyNeural | -29% / +0Hz | 2064ms |
| dog | /dɔːɡ/ | dog | word | en-US-JennyNeural | -29% / +0Hz | 2040ms |
| egg | /eɡ/ | egg | word | en-US-JennyNeural | -29% / +0Hz | 1944ms |
| fish | /fɪʃ/ | fish | word | en-US-JennyNeural | -29% / +0Hz | 2112ms |
| girl | /ɡɜːrl/ | girl | word | en-US-JennyNeural | -29% / +0Hz | 1992ms |
| boy | /bɔɪ/ | boy | word | en-US-JennyNeural | -29% / +0Hz | 1992ms |
| milk | /mɪlk/ | milk | word | en-US-JennyNeural | -29% / +0Hz | 2040ms |
| red | /red/ | red | word | en-US-JennyNeural | -29% / +0Hz | 2016ms |
| blue | /bluː/ | blue | word | en-US-JennyNeural | -29% / +0Hz | 2040ms |
| sun | /sʌn/ | sun | word | en-US-JennyNeural | -29% / +0Hz | 2112ms |
| moon | /muːn/ | moon | word | en-US-JennyNeural | -29% / +0Hz | 2040ms |
| star | /stɑːr/ | star | word | en-US-JennyNeural | -29% / +0Hz | 2184ms |
| tree | /triː/ | tree | word | en-US-JennyNeural | -29% / +0Hz | 2040ms |
| book | /bʊk/ | book | word | en-US-JennyNeural | -29% / +0Hz | 2040ms |
| hand | /hænd/ | hand | word | en-US-JennyNeural | -29% / +0Hz | 1992ms |
| happy | /ˈhæpi/ | happy | word | en-US-JennyNeural | -29% / +0Hz | 2112ms |
| water | /ˈwɔːtər/ | water | word | en-US-JennyNeural | -29% / +0Hz | 2112ms |
| bird | /bɜːrd/ | bird | word | en-US-JennyNeural | -29% / +0Hz | 1944ms |
| dance | /dæns/ | dance | word | en-US-JennyNeural | -29% / +0Hz | 2184ms |

## 4. 检查方式与剩余风险

- 服务端实测：
  - 单测 tests/tts-engine.test.mjs：edgeProsody -28%/+0Hz（rate .82）、-29%/-15%（rate .78）、guide -6%/+8Hz；实际 spawn args --voice=zh-CN-XiaoxiaoNeural/--rate=.../--pitch=+0Hz；
  - tests/tts-api.test.mjs：guide 仍 Xiaoyi；word/en example 的 x-tts-voice、x-tts-rate、x-tts-pitch 实测；x-tts-spoken-text=常 for 长；全量 116 条预热全 edge，voices 为 Xiaoxiao/Jenny/Xiaoyi；
  - tests/tts-pronunciation.test.mjs：33+21 全覆盖、每条 ttsText 经 pinyin-pro 必须等于词库 reading；仅 长/分 override。
- **单测确定性修复（2026-12-25）**：`tests/tts-api.test.mjs` 不再真连 edge-tts：主 test app 注入 `edgeRunCommand` stub（记录 argv、写可解析假 MP3；15ms 会合窗口保留 inflight 并发断言）；spawn 安全用例改为在临时目录生成 `python -m edge_tts` 本地 mock vendor，用真实 `/usr/bin/python3` + 真实 spawn，只验证 argv 数组（`--text=--version; touch marker; $(touch marker2)` 是单一 argv 元素）、marker/marker2 不创建、响应是 edge-tts 的合法 MP3，不联网。`tts-engine.test.mjs` 的 edge 调用本来全是 stub；真实“edge 失败→say 回退”用例是注入 throwing edgeRunCommand + 本机 say/afconvert，不联网。连续 3 次 `node --test tests/*.test.mjs` 均 **167/167**。
- **未完成/风险**：没有真人在本轮逐条试听（自动化只证明音色/语速/文本/缓存来源）；edge-TTS 在线服务有网络抖动（本轮预热见到 25 次失败，重试后 122/122 成功，最终 say 缓存=0）。若网断，say 兜底的声线/语速不同，前端 speechSynthesis 兜底更不可控，这是存在已久的降级，不是主路径。
- 字“少”“大”“面”“出”等虽非 override，但词库读音经 pinyin-pro 与通用词典一致，TTS 使用标准普通话清晰女声且不加升调；请用户在真实设备抽听 长/分/少/大/面/出 和 apple/dance/water 等。
- 本地 ASR 兜底：Chrome 159 有 SpeechRecognition.processLocally / static available/install，实测 zh-CN/en-US 返回 downloadable（未安装语言包），没有本地模型可直接用；无 whisper/vosk 可用。继续使用 Chrome Web Speech 在线识别，网络失败有中文重试提示与老师确认，不假装本地已可用。
