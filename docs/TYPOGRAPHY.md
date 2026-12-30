# 字形规范（v4.2 · 正经简体汉字）

> 学习卡应显示规范简体字形。系统回退到日文字形时可能导致「门」的字形不符合预期。

## 1. 全站字体栈（孩子端 + 后台）

```css
--font-round: "PingFang SC", "Hiragino Sans GB", "Heiti SC", "Microsoft YaHei", "Noto Sans CJK SC", -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
--font-body:  "PingFang SC", "Hiragino Sans GB", "Heiti SC", "Microsoft YaHei", "Noto Sans CJK SC", -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
```

- **PingFang SC 在最前**（macOS 标准简体黑体），不再含 `Arial Rounded MT Bold`、`Hiragino Maru Gothic ProN`、`Yuanti SC`；这两个变量是同一个标准栈，旧 `var(--font-round)` / `var(--font-body)` 调用点自动统一。
- `src/components/Illustrations.tsx`、`SnakeBoard.tsx` 里两个 SVG `<text fontFamily>` 也从 Arial Rounded 改成 `PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif`。
- `src/styles.css` 全站 font-weight 900→700、800→600（不再用合成 900 粗体）；无需改 JSX，字重来自 CSS。
- 学字/读音/选项/后台词条额外覆盖（`!important` 以防旧规则命中）：`.learn-big-word*`、`.speak-big-word`、`.quiz-word*`、`.quiz-phonetic`、`.learn-phonetic b`、`.quiz-option__text`、`.challenge-option`、`.challenge-question-card h2`、`.word-cell strong`、`.phonetic-cell`、`.meaning-cell span/small`：
  - `font-family: var(--font-round)`（PingFang SC 第一）；
  - `font-weight: 700`；
  - `letter-spacing: normal`、`text-shadow: none`、`text-transform: none`、`font-style: normal`、`font-synthesis: none`；
  - `.learn-big-word / .speak-big-word / .quiz-option__text / .challenge-option` 强制 `transform: none`（不旋转、不斜切）。
- 装饰（小蛇、花环、贴纸、emoji、容器边框/投影）保留，不影响字形本身。

## 2. 覆盖的界面

- 学习卡：`[data-testid="learn-word"]`（`.learn-big-word`）大号汉字/英文；拼音 `.learn-phonetic b`；学习卡上的所有文字与按钮。
- 听音四选一 & 看词读音大字：`.quiz-option__text`、`[data-testid="speak-word"]`（`.speak-big-word`）。
- 闯关：`.challenge-option`、`.challenge-question-card h2`。
- 小蛇衣橱：全部标题/装饰名/按钮。
- 后台：`.word-cell strong` 词条、`.phonetic-cell` 拼音、含义/例句等整页文字与按钮。
- 首页/后台有大量按钮文案，`button { font: inherit; }` + body 栈，所以自动统一；e2e 扫描了每页所有有直接文字的 `body *` 和 `<button>` 的 computed fontFamily。

## 3. 测试证据（`tools/e2e-fonts.mjs`，16 项）

- computed style 断言：门学习卡 `fontFamily` 以 `PingFang SC` 开头、不含 Yuanti/Hiragino Maru/Arial Rounded；`fontWeight` 在 600–700；`letterSpacing=normal`；`textShadow=none`；`fontStyle=normal`；`transform=none`。
- 同样断言 `.learn-phonetic b`、`.speak-big-word`、4 个 `.quiz-option__text`；首页 / 衣橱 / 后台（含「门」词条和读音列）/ 闯关地图所有直接文字与按钮；并扫描 styleSheets 确认禁用字体名已彻底不存在。
- `tools/e2e-v3.mjs` 新增：闯关 listen 的 4 个 `.challenge-option` computed `PingFang SC`、weight 600–700、无字距/阴影/变形（v3 e2e 由28→29项）。
- 既有 layout 229 仍全过（字体替换没有横向溢出/按钮<44px）。

## 4. 约束给后续开发者

1. **不要重新引入圆体/日文字体**：不要把 `Yuanti SC / Arial Rounded MT Bold / Hiragino Maru Gothic ProN` 写回任何 CSS/内联 style。
2. 学习文字不要加 `letter-spacing`、`text-shadow`、旋转/斜切；装饰放在字的外围容器/贴纸上。
3. 新增大字/文字选项时，沿用 `var(--font-round)` 或 body 继承，并保持 font-weight 600–700。
4. 改字体必须跑 `pnpm test:fonts`（e2e-fonts 16 项）和 layout；改共享文字尺寸后跑全套 verify。测试报告：`docs/e2e-fonts-report.json`。

## 5. 本机验证备注

`document.fonts.check` 不能证明实际字形（它只问可不可用，不区分哪种 fallback 被绘制）。本任务使用 **computed style 第一字体名 + 截图肉眼核对门字形**；已人工查看 `shots/v42-font-door-learn.png`，显示标准 PingFang SC 简体「门」。若真实设备无 PingFang SC（Windows/Linux），栈里会落到 Hiragino Sans GB/Heiti SC/Microsoft YaHei/Noto Sans CJK SC 等标准简体黑体；仍不会落到 Maru Gothic。
