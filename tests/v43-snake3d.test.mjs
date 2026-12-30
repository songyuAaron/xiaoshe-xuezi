import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SNAKE_COLORS } from '../shared/growth.ts';

const snake3d = fs.readFileSync(new URL('../src/components/Snake3D.tsx', import.meta.url), 'utf8');
const hero = fs.readFileSync(new URL('../src/components/GrowthHeroSnake.tsx', import.meta.url), 'utf8');

test('v4.3 模型结构：20 控点盘卧曲线、Tube 身体、744 立体鳞片 + 40 横腹鳞 + 连续奶黄 BellyStrip', () => {
  const pointsBlock = snake3d.match(/const BODY_POINTS:[\s\S]*?\n\];/)?.[0] ?? '';
  assert.equal((pointsBlock.match(/^\s*\[/gm) ?? []).length, 20, '新盘卧曲线应是 20 个控点（旧 S 为 15）');
  assert.match(snake3d, /new THREE\.TubeGeometry\(BODY_CURVE, 190, 1, 28, false\)/, 'TubeGeometry 190 段沿弧线采样，28 边截面');
  assert.match(snake3d, /const SCALE_ROWS = 62/);
  assert.match(snake3d, /const SCALE_ANGLES = \[-2\.86[^\]]+\]/);
  assert.equal((snake3d.match(/const SCALE_ANGLES = \[[^\]]+\]/)?.[0].match(/-?\d+\.\d+/g) ?? []).length, 12, '每排 12 个方向');
  assert.equal(62 * 12, 744);
  assert.match(snake3d, /const BELLY_PLATE_COUNT = 40/);
  assert.match(snake3d, /const SCALE_GEOMETRY = makeScaleGeometry\(\)/);
  assert.match(snake3d, /const exponent = 1\.42/, '超椭圆变形，让鳞片成为水滴/菱形而不是圆片');
  assert.match(snake3d, /const BELLY_STRIP_GEOMETRY = \(\(\) => \{/, '连续腹带是独立曲面几何');
  assert.match(snake3d, /const halfAngle = 0\.34 \+ 0\.06 \* Math\.sin\(Math\.PI \* t\)/, '奶黄腹带随身体半径变宽变窄');
  assert.match(snake3d, /<DomeInstances specs=\{scaleSpecs\} glossy \/>\s*<mesh geometry=\{BELLY_STRIP_GEOMETRY\}>/s, '鳞片 + 连续腹带 + 横腹鳞的渲染顺序');
  assert.match(snake3d, /<instancedMesh ref=\{meshRef\} args=\{\[SCALE_GEOMETRY, undefined, specs\.length\]\}/, '鳞片/腹鳞共用 InstancedMesh');
  assert.equal((snake3d.match(/<DomeInstances /g) ?? []).length, 2, '只有 2 个 InstancedMesh：立体鳞片与横腹鳞');
  assert.match(snake3d, /mesh\.setMatrixAt\(index, specs\[index\]\.matrix\)/);
  assert.match(snake3d, /mesh\.setColorAt\(index, specs\[index\]\.color\)/);
});

test('v4.3 配色/比例：薄荷绿改为参考图翠绿、头更深更宽、眼收小 10%、嘴收窄、细眼睑与金琥珀虹膜', () => {
  const mint = SNAKE_COLORS.find((item) => item.id === 'mint');
  assert.deepEqual(mint?.palette, { light: '#d3f78c', body: '#7fd049', dark: '#3f8f2a', outline: '#24581d', belly: '#f4dea2', accent: '#ffca5f' });
  assert.equal(mint?.highlight, '#fffbd0');
  assert.equal(new Set(SNAKE_COLORS.map((item) => item.palette.body)).size, 14, '14 套配色仍彼此不同');
  assert.match(snake3d, /scale=\{\[1\.09, 0\.91, 0\.99\]\}/, '头比旧版更深更圆 (z .90→.99)');
  assert.match(snake3d, /<group position=\{\[x, 0\.105, 0\.545\]\}[^\n]+scale=\{\[0\.9, 0\.9, 1\]\}/, '眼睛整体缩放 90%，保留 Z 体积');
  assert.match(snake3d, /torusGeometry args=\{\[1, 0\.028, 10, 52\]\}/, '粗眼圈改为细深绿眼睑');
  assert.match(snake3d, /<torusGeometry args=\{\[1, 0\.022, 8, 44, Math\.PI \* 0\.94\]\}/, '上眼睑弧线');
  assert.match(snake3d, /getIrisTexture/, '金琥珀虹膜是本地 CanvasTexture，非参考图贴图');
  assert.match(snake3d, /gradient\.addColorStop\(0\.22, '#ffe887'\)/);
  assert.match(snake3d, /shape\.bezierCurveTo\(0\.385, -0\.095, 0\.2, -0\.235, 0, -0\.25\)/, '笑嘴高度收窄');
  assert.match(snake3d, /coneGeometry args=\{\[0\.037, 0\.105, 10\]\}/, '两颗尖牙收敛');
  assert.match(snake3d, /const HEAD_POS[^\n]+0\.48[^\n]+0\.14/, '脖子抬高（切线 .43→.48, y +.14）');
  assert.match(snake3d, /0\.13 \+ 0\.265 \* Math\.pow/, '身体半径加粗到 .395');
});

test('v4.3 配件锚点/性能/降级：Band 重新绕颈、DPR≤1.5、75 帧慢帧回退、2D 也用新盘绕画风', () => {
  assert.match(snake3d, /<Band t=\{0\.953\} tube=\{0\.09\}[^\n]+/, '围巾两圈改绕新颈部');
  assert.match(snake3d, /<Band t=\{0\.974\} tube=\{0\.055\}[^\n]+/);
  assert.match(snake3d, /<Band t=\{0\.895\} tube=\{0\.035\}[^\n]+/, '小背带改绕新躯干');
  assert.match(snake3d, /<Band t=\{0\.945\} tube=\{0\.035\}[^\n]+/);
  assert.match(snake3d, /bodyFrame\(t\)[^\n]*radiusAt\(t\) \+ 0\.05/, 'crystal plates 用曲线 frame 动态锚定');
  assert.match(snake3d, /dpr=\{\[1, 1\.5\]\}/);
  assert.match(snake3d, /current\.frames >= 75/);
  assert.match(snake3d, /current\.elapsed \/ current\.frames > 0\.085/);
  assert.match(snake3d, /host\.__SNAKE3D_STATS__ = \{/);
  assert.match(snake3d, /model: 'v43-coiled-scales'/);
  assert.match(hero, /const v43BodyPath = 'M427 408C434 407/);
  assert.match(hero, /<g className="hero-snake hero-snake--v43"/);
  assert.match(hero, /pattern id=\{scaleId\}/);
  assert.match(hero, /radialGradient id=\{irisId\}/);
  assert.match(hero, /data-snake-model=\{useV3 \? 'v43-fallback-2d' : undefined\}/);
  assert.match(hero, /style=\{useV3 \? \{ display: 'none' \} : undefined\}/, 'useV3 时旧 2D 蛇隐藏，显示新画风');
  assert.match(hero, /v43BodyPath[\s\S]*stroke=\{palette\.belly\}/, '2D fallback 同样有奶黄腹带');
});
