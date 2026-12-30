import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import type { SnakePattern, SnakePalette } from '../../shared/growth';

/**
 * 小蛇 3D 模型（Three.js + React Three Fiber）。
 * - 不使用任何外部模型/贴图：身体、鳞片花纹、眼睛和各等级装饰全部是真实 3D 几何；
 * - 头饰戴在头上、身体装饰绕在躯干上、尾巴装饰挂在尾尖；头饰跟随头部转动；
 * - 拖一拖转圈、指针靠近眼睛会看向它，头会轻轻晃，身体会呼吸，尾巴会摆。
 */
type Snake3DPalette = SnakePalette & { highlight: string; glow: string };

export interface Snake3DProps {
  palette: Snake3DPalette;
  pattern: SnakePattern;
  level: number;
  head: string | null;
  body: string | null;
  tail: string | null;
  spin: MutableRefObject<{ x: number; y: number }>;
  onContextLost?: () => void;
  onSlow?: () => void;
}

const BODY_POINTS: [number, number, number][] = [
  [1.42, 0.32, 0.32],   // 尾尖：在右边卷起收尖
  [1.88, 0.38, 0.18],
  [2.05, 0.72, 0.0],
  [1.62, 0.93, -0.25],  // 右后大圈
  [0.98, 0.81, -0.38],
  [0.46, 0.5, -0.28],
  [-0.22, 0.3, -0.02],
  [-1.14, 0.32, 0.25],
  [-1.92, 0.58, 0.34],  // 左后大圈
  [-1.92, 0.93, 0.2],
  [-1.33, 1.06, 0.02],
  [-0.72, 0.8, 0.1],
  [-0.2, 0.54, 0.4],
  [0.45, 0.43, 0.55],   // 前景卧着的一圈
  [0.92, 0.63, 0.48],
  [0.74, 0.92, 0.25],
  [0.18, 1.02, 0.18],   // 靠近旧版 torso：配饰锚点沿用这一带
  [-0.08, 1.32, 0.18],  // 脖子从盘身里立起来
  [0.02, 1.68, 0.22],
  [0.07, 1.98, 0.28],
];
const BODY_CURVE = new THREE.CatmullRomCurve3(
  BODY_POINTS.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  false,
  'catmullrom',
  0.5,
);
const BODY_LENGTH = BODY_CURVE.getLength();
const BODY_END = BODY_CURVE.getPointAt(1);
const HEAD_POS = BODY_END.clone().add(BODY_CURVE.getTangentAt(1).multiplyScalar(0.48)).add(new THREE.Vector3(0, 0.14, 0.05));
const TAIL_POS = BODY_CURVE.getPointAt(0);
const TORSO = BODY_CURVE.getPointAt(0.907);
const NECK = BODY_CURVE.getPointAt(0.967);

/** 肥嘟嘟的圆柱身：尾尖收，中段圆润，脖子又稍收一点。 */
function radiusAt(t: number) {
  return 0.13 + 0.265 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, t)))), 0.5);
}

const FRONT_VIEW = new THREE.Vector3(0, -0.42, 1).normalize();
type BodyFrame = { tangent: THREE.Vector3; front: THREE.Vector3; side: THREE.Vector3 };
/** 以相机方向为“肚皮/正面”的稳定局部坐标：front→肚皮，side→身体侧边。 */
function bodyFrame(t: number): BodyFrame {
  const tangent = BODY_CURVE.getTangentAt(t).normalize();
  const front = FRONT_VIEW.clone().addScaledVector(tangent, -FRONT_VIEW.dot(tangent));
  if (front.lengthSq() < 0.0001) front.set(0, 1, 0).addScaledVector(tangent, -tangent.y);
  front.normalize();
  const side = new THREE.Vector3().crossVectors(tangent, front).normalize();
  return { tangent, front, side };
}

/** TubeGeometry 的 UV.x 就是弧长参数 t；把单位管子每个顶点按半径函数缩放成肥瘦变化的蛇身。 */
function buildBodyGeometry() {
  const geometry = new THREE.TubeGeometry(BODY_CURVE, 190, 1, 28, false);
  const position = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let index = 0; index < position.count; index += 1) {
    const t = uv.getX(index);
    const center = BODY_CURVE.getPointAt(t);
    let dx = position.getX(index) - center.x;
    let dy = position.getY(index) - center.y;
    let dz = position.getZ(index) - center.z;
    const length = Math.hypot(dx, dy, dz) || 1;
    const radius = radiusAt(t);
    dx = center.x + (dx / length) * radius;
    dy = center.y + (dy / length) * radius;
    dz = center.z + (dz / length) * radius;
    position.setXYZ(index, dx, dy, dz);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
const BODY_GEOMETRY = buildBodyGeometry();

function quatForTangent(t: number) {
  const q = new THREE.Quaternion();
  q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), BODY_CURVE.getTangentAt(t).normalize());
  return q;
}

function mixColor(a: string, b: string, amount: number) {
  return new THREE.Color(a).lerp(new THREE.Color(b), amount);
}

function starShape(points = 5, outer = 1, inner = 0.46) {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const r = i % 2 === 0 ? outer : inner;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function leafShape() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.55);
  shape.bezierCurveTo(0.38, 0.26, 0.38, -0.18, 0, -0.48);
  shape.bezierCurveTo(-0.38, -0.18, -0.38, 0.26, 0, 0.55);
  return shape;
}

function heartShape() {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.46);
  shape.bezierCurveTo(-0.65, -0.05, -0.54, 0.42, -0.22, 0.42);
  shape.bezierCurveTo(-0.06, 0.42, 0, 0.3, 0, 0.25);
  shape.bezierCurveTo(0, 0.3, 0.06, 0.42, 0.22, 0.42);
  shape.bezierCurveTo(0.54, 0.42, 0.65, -0.05, 0, -0.46);
  return shape;
}

const STAR = starShape();
const HEART = heartShape();
const LEAF = leafShape();

function Rod({
  from,
  to,
  radius = 0.04,
  color,
  metal = 0.05,
}: {
  from: [number, number, number];
  to: [number, number, number];
  radius?: number;
  color: string;
  metal?: number;
}) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const length = a.distanceTo(b);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return (
    <mesh position={mid} quaternion={q}>
      <cylinderGeometry args={[radius, radius, length, 10]} />
      <meshStandardMaterial color={color} roughness={0.42} metalness={metal} />
    </mesh>
  );
}

function Star({
  position = [0, 0, 0],
  scale = 1,
  color,
  rotation = [0, 0, 0],
  glow = false,
}: {
  position?: [number, number, number];
  scale?: number;
  color: string;
  rotation?: [number, number, number];
  glow?: boolean;
}) {
  return (
    <mesh position={position} scale={scale} rotation={rotation}>
      <shapeGeometry args={[STAR]} />
      <meshStandardMaterial color={color} emissive={glow ? color : '#000000'} emissiveIntensity={glow ? 0.35 : 0} roughness={0.32} metalness={0.1} side={THREE.DoubleSide} />
    </mesh>
  );
}

function Diamond({ position, radius = 0.12, color }: { position: [number, number, number]; radius?: number; color: string }) {
  return (
    <mesh position={position} rotation={[0, 0, 0.2]}>
      <octahedronGeometry args={[radius, 0]} />
      <meshStandardMaterial color={color} roughness={0.18} metalness={0.45} emissive={color} emissiveIntensity={0.1} />
    </mesh>
  );
}

function Petal({ position = [0, 0, 0], scale, color, rotation = [0, 0, 0] }: { position?: [number, number, number]; scale: number | [number, number, number]; color: string; rotation?: [number, number, number] }) {
  return (
    <mesh position={position} scale={scale} rotation={rotation}>
      <sphereGeometry args={[1, 14, 10]} />
      <meshStandardMaterial color={color} roughness={0.48} />
    </mesh>
  );
}

function Flower({ position = [0, 0, 0], size = 0.1, petal = '#ffd7e8', center = '#ffe16b' }: { position?: [number, number, number]; size?: number; petal?: string; center?: string }) {
  return (
    <group position={position}>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i * Math.PI * 2) / 5;
        return (
          <Petal
            key={i}
            position={[Math.cos(a) * size * 0.64, Math.sin(a) * size * 0.64, 0]}
            scale={[size * 0.54, size * 0.54, size * 0.3]}
            color={petal}
          />
        );
      })}
      <Petal position={[0, 0, size * 0.28]} scale={size * 0.42} color={center} />
    </group>
  );
}

function Band({
  t,
  tube = 0.055,
  extra = 0.05,
  color,
  opacity = 1,
}: {
  t: number;
  tube?: number;
  extra?: number;
  color: string;
  opacity?: number;
}) {
  const position = BODY_CURVE.getPointAt(t);
  const quaternion = useMemo(() => quatForTangent(t), [t]);
  return (
    <mesh position={position} quaternion={quaternion}>
      <torusGeometry args={[radiusAt(t) + extra, tube, 10, 32]} />
      <meshStandardMaterial color={color} roughness={0.4} metalness={0.06} transparent={opacity < 1} opacity={opacity} />
    </mesh>
  );
}

function PatternDecor({ pattern, palette }: { pattern: SnakePattern; palette: Snake3DPalette }) {
  const marks = useMemo(() => {
    const rows: { t: number; x: number; y: number }[] = [];
    for (let i = 0; i < 9; i += 1) {
      const t = 0.18 + i * 0.079;
      const p = BODY_CURVE.getPointAt(t);
      const r = radiusAt(t);
      rows.push({ t, x: p.x + (i % 2 === 0 ? -0.055 : 0.065), y: p.y + (i % 3 === 0 ? 0.05 : -0.035) });
      // The z coordinate is derived in the loop below from BODY_CURVE and radiusAt.
      void r;
    }
    return rows;
  }, []);

  const point = (row: { t: number; x: number; y: number }, zBias = 0) =>
    [row.x, row.y, BODY_CURVE.getPointAt(row.t).z + radiusAt(row.t) * 0.82 + zBias] as [number, number, number];

  if (pattern === 'dots' || pattern === 'sunburst' || pattern === 'glitter') {
    const color = pattern === 'sunburst' ? palette.accent : pattern === 'glitter' ? palette.highlight : palette.light;
    return (
      <group>
        {marks.map((mark, i) => (
          <Petal key={i} position={point(mark)} scale={pattern === 'glitter' ? 0.058 : 0.08 - (i % 3) * 0.012} color={i % 3 === 0 ? palette.highlight : color} />
        ))}
        {pattern === 'sunburst' && marks.slice(1, 6).map((mark, i) => (
          <Petal key={`ray-${i}`} position={point(mark, 0.015)} scale={[0.035, 0.035, 0.025]} color={palette.highlight} />
        ))}
        {pattern === 'glitter' && (
          <>
            <Star position={[-0.58, 1.02, 0.42]} scale={0.14} color={palette.highlight} glow />
            <Star position={[0.46, 1.42, 0.3]} scale={0.11} color={palette.highlight} glow rotation={[0, 0, 0.4]} />
          </>
        )}
      </group>
    );
  }
  if (pattern === 'stripes') {
    return <group>{[0.2, 0.33, 0.46, 0.59, 0.72, 0.84].map((t) => <Band key={t} t={t} tube={0.052} extra={0.018} color={palette.light} opacity={0.88} />)}</group>;
  }
  if (pattern === 'hearts') {
    return (
      <group>
        {[0.27, 0.43, 0.58, 0.74].map((t, i) => {
          const p = BODY_CURVE.getPointAt(t);
          return (
            <mesh key={t} position={[p.x, p.y + 0.02, p.z + radiusAt(t) * 0.84]} rotation={[0, 0, i % 2 ? -0.22 : 0.2]} scale={0.15}>
              <shapeGeometry args={[HEART]} />
              <meshStandardMaterial color={palette.highlight} roughness={0.35} side={THREE.DoubleSide} />
            </mesh>
          );
        })}
      </group>
    );
  }
  if (pattern === 'stars') {
    return <group>{[0.25, 0.41, 0.57, 0.73, 0.84].map((t, i) => { const p = BODY_CURVE.getPointAt(t); return <Star key={t} position={[p.x, p.y, p.z + radiusAt(t) * 0.86]} scale={0.16 - i * 0.007} color={palette.highlight} rotation={[0, 0, (i % 3) * 0.3]} glow />; })}</group>;
  }
  if (pattern === 'scales') {
    return (
      <group>
        {[0.22, 0.34, 0.46, 0.58, 0.7, 0.82].map((t, i) => {
          const p = BODY_CURVE.getPointAt(t);
          return (
            <mesh key={t} position={[p.x - 0.07 + (i % 2) * 0.15, p.y + (i % 2 ? 0.05 : -0.03), p.z + radiusAt(t) * 0.8]}>
              <torusGeometry args={[0.082, 0.018, 6, 18, Math.PI * 1.45]} />
              <meshStandardMaterial color={i % 2 ? palette.highlight : palette.light} roughness={0.4} />
            </mesh>
          );
        })}
      </group>
    );
  }
  if (pattern === 'clouds') {
    return (
      <group>
        {[0.28, 0.5, 0.72].map((t, i) => {
          const p = BODY_CURVE.getPointAt(t);
          const z = p.z + radiusAt(t) * 0.8;
          return (
            <group key={t} position={[p.x, p.y, z]}>
              <Petal position={[0, 0, 0]} scale={[0.13, 0.075, 0.045]} color={palette.highlight} />
              <Petal position={[-0.09, 0.035, 0]} scale={[0.075, 0.065, 0.04]} color={palette.light} />
              <Petal position={[0.09, 0.04, 0]} scale={[0.08, 0.06, 0.04]} color={palette.light} />
            </group>
          );
        })}
      </group>
    );
  }
  if (pattern === 'leaves') {
    return (
      <group>
        {[0.24, 0.4, 0.56, 0.72].map((t, i) => {
          const p = BODY_CURVE.getPointAt(t);
          return (
            <mesh key={t} position={[p.x, p.y + 0.02, p.z + radiusAt(t) * 0.82]} rotation={[0, 0, i % 2 ? -0.7 : 0.5]} scale={0.18}>
              <shapeGeometry args={[LEAF]} />
              <meshStandardMaterial color={i % 2 ? palette.highlight : palette.light} roughness={0.42} side={THREE.DoubleSide} />
            </mesh>
          );
        })}
      </group>
    );
  }
  if (pattern === 'rainbow' || pattern === 'aurora') {
    const colors = pattern === 'rainbow'
      ? ['#ff8f9f', '#ffd36b', '#8cdd9d', '#80cfff', '#b5a4ff']
      : [palette.accent, palette.light, palette.highlight, palette.accent, palette.light];
    return (
      <group>
        {[0.25, 0.38, 0.51, 0.64, 0.77].map((t, i) => (
          <Band key={t} t={t} tube={0.05} extra={0.026} color={colors[i % colors.length]} opacity={0.9} />
        ))}
        {pattern === 'aurora' && <Band t={0.88} tube={0.04} extra={0.035} color={palette.accent} opacity={0.75} />}
      </group>
    );
  }
  if (pattern === 'bubbles') {
    return (
      <group>
        {marks.concat(marks.slice(0, 3)).map((mark, i) => (
          <Petal key={i} position={point(mark, i % 2 ? 0.01 : -0.01)} scale={0.055 + (i % 3) * 0.022} color={i % 2 ? palette.light : palette.highlight} />
        ))}
      </group>
    );
  }
  if (pattern === 'confetti') {
    const colors = [palette.accent, palette.highlight, palette.light, '#ffffff'];
    return (
      <group>
        {marks.map((mark, i) => (
          <mesh key={i} position={point(mark)} rotation={[0.25, 0.4, i * 0.57]} scale={[0.075, 0.075, 0.035]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={colors[i % colors.length]} roughness={0.35} />
          </mesh>
        ))}
      </group>
    );
  }
  if (pattern === 'crystals') {
    return <group>{[0.25, 0.39, 0.52, 0.65, 0.79].map((t, i) => { const p = BODY_CURVE.getPointAt(t); return <Diamond key={t} position={[p.x, p.y, p.z + radiusAt(t) * 0.84]} radius={0.095 - (i % 2) * 0.02} color={i % 2 ? palette.highlight : palette.light} />; })}</group>;
  }
  return null;
}

function BodyGlow({ palette }: { palette: Snake3DPalette }) {
  return (
    <mesh position={[-0.06, 0.74, -0.27]} scale={[2.4, 1.36, 0.3]}>
      <sphereGeometry args={[1, 32, 20]} />
      <meshBasicMaterial color={palette.glow} transparent opacity={0.11} depthWrite={false} />
    </mesh>
  );
}

// ---------------------------------------------------------------------------
// v4.3 参考图重制：盘身 + 立体鳞片 + 奶黄腹鳞 + 大眼张嘴笑的小蛇手办
// ---------------------------------------------------------------------------

/** 一个水滴/菱形的立体鳞片：球冠 + 超椭圆轮廓（不是圆片）。本地 +Y 向外，X 沿身，Z 跨身。 */
function makeScaleGeometry() {
  const geometry = new THREE.SphereGeometry(1, 18, 7, 0, Math.PI * 2, 0, Math.PI * 0.53);
  const position = geometry.attributes.position;
  const exponent = 1.42;
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const z = position.getZ(index);
    const angle = Math.atan2(z, x);
    const c = Math.abs(Math.cos(angle));
    const s = Math.abs(Math.sin(angle));
    const outline = Math.pow(Math.pow(c, exponent) + Math.pow(s, exponent), -1 / exponent);
    position.setX(index, x * outline);
    position.setZ(index, z * outline);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(position.count * 3).fill(1), 3));
  return geometry;
}
const SCALE_GEOMETRY = makeScaleGeometry();
const SCALE_ROWS = 62;
const SCALE_ANGLES = [-2.86, -2.36, -1.86, -1.36, -0.87, -0.37, 0.37, 0.87, 1.36, 1.86, 2.36, 2.86];
const SCALE_INSTANCE_COUNT = SCALE_ROWS * SCALE_ANGLES.length;
const BELLY_PLATE_COUNT = 40;
const BODY_VERTEX_COUNT = BODY_GEOMETRY.attributes.position.count;

type DomeSpec = { matrix: THREE.Matrix4; color: THREE.Color };

function fract(value: number) {
  return value - Math.floor(value);
}

function buildScaleSpecs(palette: Snake3DPalette, pattern: SnakePattern): DomeSpec[] {
  const specs: DomeSpec[] = [];
  const rows = SCALE_ROWS;
  const angles = SCALE_ANGLES;
  const basisMatrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const rainbow = ['#ff8fa8', '#ffd16a', '#82dfa0', '#75ccff', '#b6a4ff'];
  for (let row = 0; row < rows; row += 1) {
    const t = 0.008 + (row / (rows - 1)) * 0.948;
    const point = BODY_CURVE.getPointAt(t);
    const frame = bodyFrame(t);
    const radius = radiusAt(t);
    const k = Math.max(0.58, radius / 0.37);
    const shift = row % 2 === 0 ? 0.09 : -0.09;
    for (let column = 0; column < angles.length; column += 1) {
      const theta = angles[column] + shift;
      const dir = new THREE.Vector3().copy(frame.front).multiplyScalar(Math.cos(theta)).addScaledVector(frame.side, Math.sin(theta)).normalize();
      const position = point.clone().addScaledVector(dir, radius - 0.003);
      const zAxis = new THREE.Vector3().crossVectors(frame.tangent, dir).normalize();
      basisMatrix.makeBasis(frame.tangent, dir, zAxis);
      quaternion.setFromRotationMatrix(basisMatrix);
      const scale = new THREE.Vector3(0.108 * k, 0.05 * k, 0.096 * k);
      const matrix = new THREE.Matrix4().compose(position, quaternion, scale);
      const n = fract(Math.sin((row + 1) * 12.9898 + (column + 1) * 4.1414) * 43758.5453);
      let color = new THREE.Color(palette.dark)
        .lerp(new THREE.Color(palette.body), 0.5 + n * 0.38)
        .lerp(new THREE.Color(palette.light), 0.025 + n * 0.11);
      if (pattern === 'rainbow') {
        color = new THREE.Color(rainbow[(row + column * 2) % rainbow.length]).lerp(new THREE.Color(palette.light), 0.16);
      } else if (pattern === 'glitter' || pattern === 'stars') {
        if ((row * 7 + column * 3) % 17 === 0) color = new THREE.Color(palette.highlight);
      } else if ((row * 3 + column * 5) % 19 === 0) {
        color.lerp(new THREE.Color(palette.highlight), 0.34);
      }
      specs.push({ matrix, color });
    }
  }
  return specs;
}

const BELLY_STRIP_GEOMETRY = (() => {
  const along = 128;
  const across = 12;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= along; i += 1) {
    const t = 0.004 + (i / along) * 0.978;
    const point = BODY_CURVE.getPointAt(t);
    const frame = bodyFrame(t);
    const radius = radiusAt(t);
    const halfAngle = 0.34 + 0.06 * Math.sin(Math.PI * t);
    for (let j = 0; j <= across; j += 1) {
      const theta = -halfAngle + (j / across) * halfAngle * 2;
      const dir = new THREE.Vector3().copy(frame.front).multiplyScalar(Math.cos(theta)).addScaledVector(frame.side, Math.sin(theta)).normalize();
      positions.push(point.x + dir.x * (radius + 0.007), point.y + dir.y * (radius + 0.007), point.z + dir.z * (radius + 0.007));
      normals.push(dir.x, dir.y, dir.z);
      uvs.push(j / across, i / along);
    }
  }
  for (let i = 0; i < along; i += 1) {
    for (let j = 0; j < across; j += 1) {
      const a = i * (across + 1) + j;
      const b = a + across + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
})();

function buildBellySpecs(palette: Snake3DPalette): DomeSpec[] {
  const specs: DomeSpec[] = [];
  const rows = BELLY_PLATE_COUNT;
  const basisMatrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  for (let index = 0; index < rows; index += 1) {
    const t = 0.008 + (index / (rows - 1)) * 0.962;
    const point = BODY_CURVE.getPointAt(t);
    const frame = bodyFrame(t);
    const radius = radiusAt(t);
    const k = Math.max(0.55, radius / 0.37);
    const position = point.clone().addScaledVector(frame.front, radius + 0.003);
    const zAxis = new THREE.Vector3().crossVectors(frame.tangent, frame.front).normalize();
    basisMatrix.makeBasis(frame.tangent, frame.front, zAxis);
    quaternion.setFromRotationMatrix(basisMatrix);
    const halfAngle = 0.34 + 0.06 * Math.sin(Math.PI * t);
    const scale = new THREE.Vector3(0.142 * k, 0.045 * k, (radius + 0.02) * Math.sin(halfAngle) + 0.01);
    const matrix = new THREE.Matrix4().compose(position, quaternion, scale);
    const color = new THREE.Color(palette.belly)
      .lerp(new THREE.Color('#eed18d'), 0.21 + (index % 2) * 0.05)
      .lerp(new THREE.Color(palette.light), 0.05);
    specs.push({ matrix, color });
  }
  return specs;
}

function DomeInstances({ specs, glossy }: { specs: DomeSpec[]; glossy: boolean }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    for (let index = 0; index < specs.length; index += 1) {
      mesh.setMatrixAt(index, specs[index].matrix);
      mesh.setColorAt(index, specs[index].color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [specs]);
  return (
    <instancedMesh ref={meshRef} args={[SCALE_GEOMETRY, undefined, specs.length]} frustumCulled={false}>
      <meshPhysicalMaterial
        vertexColors
        roughness={glossy ? 0.26 : 0.5}
        metalness={glossy ? 0.035 : 0.01}
        clearcoat={glossy ? 0.72 : 0.26}
        clearcoatRoughness={glossy ? 0.22 : 0.38}
      />
    </instancedMesh>
  );
}

function SnakeBody({ palette, pattern }: { palette: Snake3DPalette; pattern: SnakePattern }) {
  const scaleSpecs = useMemo(
    () => buildScaleSpecs(palette, pattern),
    [palette.dark, palette.body, palette.light, palette.highlight, palette.outline, palette.accent, pattern],
  );
  const bellySpecs = useMemo(
    () => buildBellySpecs(palette),
    [palette.belly, palette.light],
  );
  return (
    <group>
      <mesh geometry={BODY_GEOMETRY}>
        <meshPhysicalMaterial
          color={mixColor(palette.dark, palette.outline, 0.18).getStyle()}
          roughness={0.44}
          metalness={0.01}
          clearcoat={0.16}
          clearcoatRoughness={0.42}
        />
      </mesh>
      <DomeInstances specs={scaleSpecs} glossy />
      <mesh geometry={BELLY_STRIP_GEOMETRY}>
        <meshPhysicalMaterial
          color={mixColor(palette.belly, '#e8c983', 0.24).getStyle()}
          roughness={0.42}
          clearcoat={0.24}
          clearcoatRoughness={0.36}
          side={THREE.DoubleSide}
        />
      </mesh>
      <DomeInstances specs={bellySpecs} glossy={false} />
    </group>
  );
}

let cachedIrisTexture: THREE.Texture | null = null;
function getIrisTexture(): THREE.Texture | null {
  if (cachedIrisTexture) return cachedIrisTexture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 256, 256);
  ctx.save();
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.clip();
  const gradient = ctx.createRadialGradient(111, 106, 8, 128, 128, 126);
  gradient.addColorStop(0, '#fffbd6');
  gradient.addColorStop(0.22, '#ffe887');
  gradient.addColorStop(0.5, '#f4c247');
  gradient.addColorStop(0.73, '#cf902f');
  gradient.addColorStop(0.9, '#9a6528');
  gradient.addColorStop(1, '#6e4a22');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 42; i += 1) {
    const angle = (i / 42) * Math.PI * 2;
    const inner = 46 + (i % 3) * 4;
    const outer = 118;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,244,172,0.24)' : 'rgba(112,64,15,0.16)';
    ctx.lineWidth = i % 4 === 0 ? 2.5 : 1.4;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(angle) * inner, 128 + Math.sin(angle) * inner);
    ctx.lineTo(128 + Math.cos(angle) * outer, 128 + Math.sin(angle) * outer);
    ctx.stroke();
  }
  ctx.fillStyle = '#190d04';
  ctx.beginPath();
  ctx.ellipse(128, 132, 45, 71, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,249,219,0.55)';
  ctx.beginPath();
  ctx.ellipse(116, 111, 18, 23, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  cachedIrisTexture = texture;
  return texture;
}

function Eye({ x, side, lookRef, palette, lid }: { x: number; side: number; lookRef: MutableRefObject<{ x: number; y: number }>; palette: Snake3DPalette; lid: string }) {
  const eyeRef = useRef<THREE.Group>(null);
  const irisRef = useRef<THREE.Group>(null);
  const irisTexture = useMemo(() => getIrisTexture(), []);
  useFrame((state, delta) => {
    if (!eyeRef.current || !irisRef.current) return;
    const t = state.clock.elapsedTime;
    const blink = t % 4.7 > 4.5 || t % 9.3 > 9.13;
    eyeRef.current.scale.y = THREE.MathUtils.damp(eyeRef.current.scale.y, blink ? 0.12 : 1, 30, delta);
    // 虹膜只轻微跟随指针，保留“看着小朋友”的大眼温柔感。
    irisRef.current.position.x = THREE.MathUtils.damp(irisRef.current.position.x, state.pointer.x * 0.045, 12, delta);
    irisRef.current.position.y = THREE.MathUtils.damp(irisRef.current.position.y, state.pointer.y * 0.032, 12, delta);
    lookRef.current.x = state.pointer.x;
    lookRef.current.y = state.pointer.y;
  });
  return (
    <group position={[x, 0.105, 0.545]} rotation={[0, side * 0.11, 0]} scale={[0.9, 0.9, 1]}>
      <group ref={eyeRef}>
        {/* 软眼窝：奶白眼球 + 深绿边 + 上眼睑 */}
        <mesh position={[0, 0, 0.03]} scale={[0.285, 0.33, 0.13]}>
          <sphereGeometry args={[1, 28, 22]} />
          <meshPhysicalMaterial color="#fff6da" roughness={0.24} clearcoat={0.42} clearcoatRoughness={0.3} />
        </mesh>
        <mesh position={[0, 0, 0.058]} scale={[0.285, 0.331, 0.085]}>
          <torusGeometry args={[1, 0.028, 10, 52]} />
          <meshStandardMaterial color={palette.outline} roughness={0.42} />
        </mesh>
        <group ref={irisRef}>
          <mesh position={[0, 0, 0.168]} scale={[0.247, 0.289, 1]}>
            <circleGeometry args={[1, 52]} />
            <meshBasicMaterial map={irisTexture ?? undefined} transparent side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[-0.078, 0.082, 0.19]} scale={[0.06, 0.07, 0.022]}>
            <sphereGeometry args={[1, 16, 12]} />
            <meshBasicMaterial color="#fffdf1" />
          </mesh>
          <mesh position={[0.07, -0.047, 0.19]} scale={[0.026, 0.028, 0.012]}>
            <sphereGeometry args={[1, 12, 10]} />
            <meshBasicMaterial color="#fff3bf" transparent opacity={0.86} />
          </mesh>
        </group>
        <mesh position={[0, 0.015, 0.085]} scale={[0.292, 0.34, 0.125]} rotation={[0, 0, side * -0.08]}>
          <sphereGeometry args={[1, 26, 12, 0, Math.PI * 2, 0, Math.PI * 0.255]} />
          <meshStandardMaterial color={lid} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.012, 0.188]} rotation={[0, 0, side * -0.045]} scale={[0.25, 0.3, 0.022]}>
          <torusGeometry args={[1, 0.022, 8, 44, Math.PI * 0.94]} />
          <meshStandardMaterial color={palette.outline} roughness={0.42} />
        </mesh>
      </group>
    </group>
  );
}

function mouthShape() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.42, 0.06);
  shape.bezierCurveTo(-0.28, 0.098, -0.12, 0.09, 0, 0.082);
  shape.bezierCurveTo(0.12, 0.09, 0.28, 0.098, 0.42, 0.06);
  shape.bezierCurveTo(0.385, -0.095, 0.2, -0.235, 0, -0.25);
  shape.bezierCurveTo(-0.2, -0.235, -0.385, -0.095, -0.42, 0.06);
  return shape;
}
const MOUTH_SHAPE = mouthShape();
const MOUTH_GEOMETRY = new THREE.ShapeGeometry(MOUTH_SHAPE, 26);

function Mouth({ palette }: { palette: Snake3DPalette }) {
  return (
    <group position={[0, -0.25, 0.655]}>
      <mesh geometry={MOUTH_GEOMETRY} scale={[1.13, 1.13, 1]} position={[0, 0, -0.008]}>
        <meshPhysicalMaterial color={palette.belly} roughness={0.35} clearcoat={0.28} clearcoatRoughness={0.32} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={MOUTH_GEOMETRY} scale={[1, 1, 1]}>
        <meshStandardMaterial color="#4c1128" roughness={0.42} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={MOUTH_GEOMETRY} scale={[0.87, 0.86, 1]} position={[0, -0.016, 0.012]}>
        <meshStandardMaterial color="#b6335d" roughness={0.32} side={THREE.DoubleSide} />
      </mesh>
      {/* 小舌头 */}
      <mesh position={[0, -0.185, 0.065]} scale={[0.13, 0.088, 0.048]}>
        <sphereGeometry args={[1, 22, 16]} />
        <meshPhysicalMaterial color="#ff729c" roughness={0.22} clearcoat={0.5} clearcoatRoughness={0.22} />
      </mesh>
      <mesh position={[0, -0.175, 0.101]} scale={[0.014, 0.056, 0.01]}>
        <sphereGeometry args={[1, 10, 10]} />
        <meshBasicMaterial color="#cf426b" />
      </mesh>
      {/* 两颗小尖牙 */}
      {[-0.245, 0.245].map((toothX) => (
        <mesh key={toothX} position={[toothX, 0.026, 0.064]} rotation={[0, 0, Math.PI]} scale={[1, 1, 0.8]}>
          <coneGeometry args={[0.037, 0.105, 10]} />
          <meshPhysicalMaterial color="#fff9e0" roughness={0.24} clearcoat={0.4} />
        </mesh>
      ))}
    </group>
  );
}

function HeadDecor({ id }: { id: string | null }) {
  if (!id) return null;
  switch (id) {
    case 'flower-crown':
      return (
        <group position={[0, 0.47, 0]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.47, 0.035, 8, 40]} /><meshStandardMaterial color="#78c78a" roughness={0.48} /></mesh>
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i * Math.PI * 2) / 8;
            return <Flower key={i} position={[Math.cos(a) * 0.47, 0.05, Math.sin(a) * 0.35]} size={0.115} petal={i % 2 ? '#fff0f4' : '#ffd7e8'} center="#ffe16b" />;
          })}
        </group>
      );
    case 'peach-bow':
      return (
        <group position={[0.36, 0.57, 0.19]} rotation={[0, 0, -0.28]}>
          <Petal position={[-0.22, 0, 0]} scale={[0.25, 0.18, 0.08]} color="#ffc2a8" rotation={[0, 0, 0.35]} />
          <Petal position={[0.22, 0, 0]} scale={[0.25, 0.18, 0.08]} color="#ffc2a8" rotation={[0, 0, -0.35]} />
          <Petal position={[0, 0.02, 0.045]} scale={0.105} color="#ffab91" />
          <Rod from={[0, -0.05, 0]} to={[-0.2, -0.33, 0]} radius={0.045} color="#ffc2a8" />
          <Rod from={[0, -0.05, 0]} to={[0.18, -0.3, 0]} radius={0.045} color="#ffc2a8" />
        </group>
      );
    case 'mini-crown':
    case 'star-crown':
      return (
        <group position={[0, 0.57, 0.02]}>
          <mesh position={[0, 0.06, 0]}><cylinderGeometry args={[0.28, 0.31, 0.1, 28]} /><meshStandardMaterial color={id === 'star-crown' ? '#ffd86e' : '#ffe38b'} metalness={0.45} roughness={0.27} /></mesh>
          {Array.from({ length: 5 }, (_, i) => {
            const a = (i * Math.PI * 2) / 5;
            return <mesh key={i} position={[Math.cos(a) * 0.255, 0.15, Math.sin(a) * 0.255]} rotation={[0, 0, -Math.cos(a) * 0.1]}><coneGeometry args={[0.072, 0.22, 4]} /><meshStandardMaterial color="#ffe48a" metalness={0.35} roughness={0.28} /></mesh>;
          })}
          <Petal position={[0, 0.13, 0.3]} scale={0.07} color={id === 'star-crown' ? '#ff7c93' : '#ff9ca4'} />
          {id === 'star-crown' && <Star position={[0, 0.18, 0.31]} scale={0.1} color="#fff5b0" glow />}
        </group>
      );
    case 'star-clip':
      return <Star position={[0.42, 0.31, 0.39]} scale={0.20} color="#ffe16b" rotation={[0, 0, -0.35]} glow />;
    case 'aviator-goggles':
      return (
        <group>
          <mesh position={[0, 0.1, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.47, 0.032, 8, 36]} /><meshStandardMaterial color="#a97847" roughness={0.55} /></mesh>
          {[-0.24, 0.245].map((x) => (
            <group key={x} position={[x, 0.085, 0.535]}>
              <mesh><torusGeometry args={[0.145, 0.032, 8, 24]} /><meshStandardMaterial color="#b28151" roughness={0.48} /></mesh>
              <mesh><circleGeometry args={[0.135, 24]} /><meshStandardMaterial color="#a3e1ff" transparent opacity={0.35} roughness={0.15} /></mesh>
            </group>
          ))}
        </group>
      );
    case 'scholar-cap':
      return (
        <group position={[0, 0.6, 0]}>
          <mesh position={[0, -0.08, 0]}><cylinderGeometry args={[0.34, 0.36, 0.14, 26]} /><meshStandardMaterial color="#384b67" roughness={0.55} /></mesh>
          <mesh position={[0, 0.03, 0]} rotation={[0, Math.PI / 4, 0]}><boxGeometry args={[0.84, 0.055, 0.84]} /><meshStandardMaterial color="#30435d" roughness={0.5} /></mesh>
          <Rod from={[0.33, 0.02, 0.15]} to={[0.48, -0.26, 0.18]} radius={0.02} color="#ffd36a" />
          <Petal position={[0.48, -0.3, 0.18]} scale={0.07} color="#ffd36a" />
        </group>
      );
    case 'deer-antlers':
      return (
        <group>
          {[-1, 1].map((side) => (
            <group key={side} position={[side * 0.28, 0.43, 0]}>
              <Rod from={[0, 0, 0]} to={[side * 0.12, 0.30, 0]} radius={0.052} color="#ae7b4b" />
              <Rod from={[side * 0.02, 0.12, 0]} to={[side * 0.27, 0.24, 0.02]} radius={0.04} color="#ae7b4b" />
              <Rod from={[side * 0.1, 0.24, 0]} to={[side * 0.07, 0.48, 0.02]} radius={0.04} color="#ae7b4b" />
              <Rod from={[side * 0.04, 0.32, 0]} to={[-side * 0.12, 0.39, 0]} radius={0.03} color="#ae7b4b" />
              <Petal position={[side * 0.07, 0.5, 0.02]} scale={0.048} color="#ffd4a1" />
            </group>
          ))}
        </group>
      );
    case 'headphones':
      return (
        <group>
          <mesh position={[0, 0.17, 0]}><torusGeometry args={[0.51, 0.06, 10, 36, Math.PI]} /><meshStandardMaterial color="#4d6f80" roughness={0.38} metalness={0.16} /></mesh>
          {[-0.53, 0.53].map((x) => (
            <mesh key={x} position={[x, 0.08, 0.02]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.16, 0.16, 0.15, 20]} /><meshStandardMaterial color="#74bfd0" roughness={0.3} metalness={0.22} /></mesh>
          ))}
        </group>
      );
    case 'star-antenna':
      return (
        <group>
          <Rod from={[0, 0.55, 0]} to={[0, 1.03, 0]} radius={0.028} color="#8b729f" />
          <Petal position={[0, 1.09, 0]} scale={0.11} color="#ffd95f" />
          <Star position={[0, 1.28, 0]} scale={0.12} color="#ffe999" glow />
        </group>
      );
    case 'adventure-hat':
      return (
        <group position={[0, 0.57, -0.02]} rotation={[0.05, 0, -0.05]}>
          <mesh><cylinderGeometry args={[0.6, 0.62, 0.055, 36]} /><meshStandardMaterial color="#f1d393" roughness={0.66} /></mesh>
          <mesh position={[0, 0.2, 0]}><cylinderGeometry args={[0.2, 0.38, 0.32, 32]} /><meshStandardMaterial color="#f7dda5" roughness={0.6} /></mesh>
          <mesh position={[0, 0.055, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.36, 0.043, 8, 32]} /><meshStandardMaterial color="#63c2b2" roughness={0.4} /></mesh>
        </group>
      );
    case 'shell-clip':
      return (
        <group position={[0.42, 0.27, 0.4]} rotation={[0, 0, -0.32]}>
          <Petal position={[0, 0, 0]} scale={[0.19, 0.26, 0.055]} color="#ffd2de" />
          <Petal position={[-0.11, 0.01, 0.04]} scale={[0.11, 0.19, 0.035]} color="#ffedf3" rotation={[0, 0, -0.4]} />
          <Petal position={[0.1, 0.02, 0.04]} scale={[0.105, 0.18, 0.035]} color="#ffc4d4" rotation={[0, 0, 0.35]} />
          <Petal position={[0, 0.15, 0.055]} scale={0.055} color="#fff7ef" />
        </group>
      );
    case 'party-hat':
      return (
        <group position={[0, 0.55, 0]}>
          <mesh position={[0, 0.28, 0]}><coneGeometry args={[0.35, 0.57, 24, 1, true]} /><meshStandardMaterial color="#ff88b3" roughness={0.45} side={THREE.DoubleSide} /></mesh>
          <mesh position={[0, 0.13, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.27, 0.035, 8, 26]} /><meshStandardMaterial color="#ffe278" roughness={0.4} /></mesh>
          <Petal position={[0, 0.62, 0]} scale={0.075} color="#7ee4d0" />
        </group>
      );
    case 'crystal-halo':
      return (
        <group position={[0, 0.85, -0.02]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.35, 0.04, 12, 48]} /><meshStandardMaterial color="#a9e8ff" emissive="#8fd6ff" emissiveIntensity={0.35} roughness={0.2} metalness={0.3} /></mesh>
          {[0, 1, 2, 3, 4].map((i) => { const a = (i * Math.PI * 2) / 5; return <Diamond key={i} position={[Math.cos(a) * 0.35, 0.04, Math.sin(a) * 0.35]} radius={0.052} color={i % 2 ? '#ffffff' : '#d5c4ff'} />; })}
        </group>
      );
    case 'moon-clip':
      return (
        <group position={[0.43, 0.38, 0.39]} rotation={[0, 0, -0.35]}>
          <mesh rotation={[0, 0, -0.4]}><torusGeometry args={[0.22, 0.075, 10, 26, Math.PI * 1.55]} /><meshStandardMaterial color="#ffe37d" emissive="#ffd65c" emissiveIntensity={0.28} roughness={0.3} metalness={0.2} /></mesh>
          <Star position={[0.19, 0.09, 0.01]} scale={0.085} color="#fff1a9" glow />
        </group>
      );
    default:
      return null;
  }
}

function BodyDecor({ id }: { id: string | null }) {
  if (!id) return null;
  switch (id) {
    case 'mint-scarf':
      return (
        <group>
          <Band t={0.953} tube={0.09} extra={0.06} color="#8ddabb" />
          <Band t={0.974} tube={0.055} extra={0.06} color="#d2f7e9" />
          <Rod from={[NECK.x + 0.18, NECK.y - 0.12, NECK.z + 0.24]} to={[NECK.x + 0.35, NECK.y - 0.5, NECK.z + 0.25]} radius={0.055} color="#8ddabb" />
        </group>
      );
    case 'little-harness':
      return (
        <group>
          <Band t={0.895} tube={0.035} extra={0.035} color="#b58a60" />
          <Band t={0.945} tube={0.035} extra={0.035} color="#b58a60" />
          <mesh position={[TORSO.x + 0.2, TORSO.y + 0.03, TORSO.z + 0.35]} rotation={[0, 0, -0.35]}><boxGeometry args={[0.18, 0.13, 0.06]} /><meshStandardMaterial color="#f1cf7a" roughness={0.35} metalness={0.2} /></mesh>
        </group>
      );
    case 'star-spots':
      return (
        <group>
          {[0.36, 0.5, 0.64, 0.78].map((t, i) => { const p = BODY_CURVE.getPointAt(t); return <Star key={t} position={[p.x + (i % 2 ? 0.04 : -0.06), p.y + 0.06, p.z + radiusAt(t) * 0.86]} scale={0.13} color="#fff1a9" rotation={[0, 0, i * 0.25]} glow />; })}
        </group>
      );
    case 'moon-cape':
      return (
        <group position={[0.28, 1.0, -0.36]} rotation={[0.08, -0.1, -0.18]}>
          <mesh scale={[0.52, 0.76, 1]}><circleGeometry args={[1, 36]} /><meshStandardMaterial color="#7263c6" roughness={0.56} side={THREE.DoubleSide} /></mesh>
          <Star position={[0.12, 0.27, 0.09]} scale={0.13} color="#ffe28c" glow />
          <Star position={[-0.17, -0.22, 0.09]} scale={0.08} color="#ffe28c" glow />
        </group>
      );
    case 'fairy-wings':
    case 'aurora-wings':
      return (
        <group position={[0.22, 1.14, -0.35]} rotation={[0, 0.1, 0]}>
          {[-1, 1].map((side) => (
            <group key={side} rotation={[0.15, 0, side * 0.55]}>
              <mesh position={[side * 0.3, 0.18, -0.03]} scale={[0.36, 0.29, 0.045]}><sphereGeometry args={[1, 20, 14]} /><meshStandardMaterial color={id === 'aurora-wings' ? '#7bebda' : '#b8b8ff'} transparent opacity={0.65} roughness={0.2} depthWrite={false} /></mesh>
              <mesh position={[side * 0.25, -0.12, -0.05]} scale={[0.26, 0.2, 0.04]}><sphereGeometry args={[1, 20, 14]} /><meshStandardMaterial color={id === 'aurora-wings' ? '#ffb1e7' : '#eed4ff'} transparent opacity={0.56} roughness={0.2} depthWrite={false} /></mesh>
              {id === 'aurora-wings' && <mesh position={[side * 0.28, 0.08, 0.02]} scale={[0.31, 0.34, 0.035]}><sphereGeometry args={[1, 20, 14]} /><meshStandardMaterial color="#b7ffdf" transparent opacity={0.32} roughness={0.2} depthWrite={false} /></mesh>}
            </group>
          ))}
        </group>
      );
    case 'cloud-saddle':
      return (
        <group position={[0.28, 1.2, -0.27]}>
          <Petal position={[0, 0, 0]} scale={[0.3, 0.18, 0.24]} color="#ffffff" />
          <Petal position={[-0.19, 0.08, 0.03]} scale={[0.2, 0.17, 0.18]} color="#eef4ff" />
          <Petal position={[0.2, 0.08, 0.02]} scale={[0.21, 0.16, 0.18]} color="#e9f1ff" />
          <Petal position={[0.02, 0.14, 0.02]} scale={[0.19, 0.16, 0.17]} color="#ffffff" />
        </group>
      );
    case 'berry-backpack':
      return (
        <group position={[0.18, 1.02, -0.38]}>
          <Petal position={[0, 0, 0]} scale={[0.27, 0.32, 0.19]} color="#ec6e83" />
          <Petal position={[0, 0.25, 0.02]} scale={[0.18, 0.1, 0.15]} color="#7fbf70" />
          <Rod from={[-0.2, 0.58, 0]} to={[-0.04, 0.22, 0.1]} radius={0.025} color="#bd6a4f" />
          <Rod from={[0.2, 0.58, 0]} to={[0.04, 0.22, 0.1]} radius={0.025} color="#bd6a4f" />
        </group>
      );
    case 'rainbow-vest':
      return (
        <group>
          {['#ff8c9d', '#ffbe69', '#ffe773', '#83d997', '#75c7f5', '#b59bff'].map((color, i) => <Band key={color} t={0.88 + i * 0.015} tube={0.055} extra={0.052} color={color} opacity={0.95} />)}
        </group>
      );
    case 'sun-cape':
      return (
        <group position={[0.22, 1.05, -0.38]} rotation={[0.08, -0.1, -0.22]}>
          <mesh scale={[0.56, 0.78, 1]}><circleGeometry args={[1, 36]} /><meshStandardMaterial color="#ffb764" roughness={0.54} side={THREE.DoubleSide} /></mesh>
          <mesh position={[0, 0, 0.025]} scale={[0.49, 0.72, 1]}><circleGeometry args={[1, 36]} /><meshStandardMaterial color="#ffe295" roughness={0.52} side={THREE.DoubleSide} /></mesh>
          <Star position={[0.1, 0.22, 0.08]} scale={0.14} color="#fff7c5" glow />
        </group>
      );
    case 'bubble-backpack':
      return (
        <group position={[0.18, 1.02, -0.37]}>
          <mesh scale={[0.27, 0.34, 0.2]}><sphereGeometry args={[1, 20, 16]} /><meshStandardMaterial color="#b2efff" transparent opacity={0.38} roughness={0.1} metalness={0.05} /></mesh>
          {[[0.05, 0.12, 0.16], [-0.08, -0.02, 0.2], [0.11, -0.17, 0.14], [-0.03, 0.14, 0.08], [0.04, -0.02, 0.22]].map((p, i) => (
            <mesh key={i} position={p as [number, number, number]}><sphereGeometry args={[0.055 + (i % 3) * 0.012, 12, 10]} /><meshStandardMaterial color="#ffffff" transparent opacity={0.6} roughness={0.08} /></mesh>
          ))}
        </group>
      );
    case 'festival-sash':
      return (
        <group>
          <Band t={0.915} tube={0.06} extra={0.06} color="#ffd465" />
          {[0.86, 0.885, 0.91, 0.935, 0.96].map((t, i) => <Band key={t} t={t} tube={0.038} extra={0.066} color={['#ff8dac', '#8cd9c4', '#ffd76c', '#b9a3ff', '#7fd0f2'][i]} />)}
          {[0.86, 0.915, 0.96].map((t, i) => { const p = BODY_CURVE.getPointAt(t); return <Petal key={t} position={[p.x + (i % 2 ? 0.16 : -0.16), p.y + 0.04, p.z + radiusAt(t) * 0.9]} scale={0.085} color={['#ff8dac', '#ffe16b', '#86ddc9'][i]} />; })}
        </group>
      );
    case 'crystal-plates':
      return (
        <group>
          {[0.16, 0.3, 0.46, 0.61, 0.77, 0.88].map((t, i) => { const point = BODY_CURVE.getPointAt(t); const frame = bodyFrame(t); const p = point.clone().addScaledVector(frame.front, radiusAt(t) + 0.05); return <Diamond key={i} position={[p.x, p.y, p.z]} radius={0.12 + (i % 2) * 0.025} color={i % 2 ? '#e7d8ff' : '#b9f1ff'} />; })}
        </group>
      );
    case 'star-medal':
      return (
        <group position={[0.58, 1.27, 0.47]} rotation={[0, 0.3, 0]}>
          <Rod from={[-0.08, 0.2, 0]} to={[0, 0.05, 0]} radius={0.022} color="#ef7a8c" />
          <Rod from={[0.14, 0.17, 0]} to={[0, 0.05, 0]} radius={0.022} color="#ef7a8c" />
          <mesh rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.15, 0.15, 0.055, 24]} /><meshStandardMaterial color="#ffd86b" roughness={0.25} metalness={0.5} /></mesh>
          <Star position={[0, 0, 0.045]} scale={0.105} color="#fff2a4" glow />
        </group>
      );
    default:
      return null;
  }
}

function TailDecor({ id }: { id: string | null }) {
  if (!id) return null;
  switch (id) {
    case 'petal-tail':
      return <Flower size={0.18} petal="#ffd2e2" center="#ffd76d" position={[-0.12, 0.07, 0.06]} />;
    case 'bell-tail':
      return (
        <group position={[-0.12, 0.06, 0.02]}>
          <Petal scale={0.19} color="#ffd564" />
          <mesh position={[0, 0.16, 0]}><torusGeometry args={[0.075, 0.025, 8, 24]} /><meshStandardMaterial color="#ffe992" roughness={0.3} metalness={0.25} /></mesh>
          <Petal position={[0, -0.17, 0]} scale={0.06} color="#c99542" />
        </group>
      );
    case 'star-tail':
      return <Star position={[-0.16, 0.08, 0.08]} scale={0.31} color="#ffe276" glow rotation={[0, 0, -0.3]} />;
    case 'rainbow-tail':
      return (
        <group position={[-0.14, 0.08, 0.02]}>
          {['#ff8f9f', '#ffd36b', '#86d99a', '#7bc9f4', '#bba4ff'].map((color, i) => (
            <Petal key={color} position={[-i * 0.075, i * 0.025, 0]} scale={[0.145 - i * 0.015, 0.135 - i * 0.012, 0.12]} color={color} />
          ))}
        </group>
      );
    case 'cloud-tail':
      return (
        <group position={[-0.18, 0.08, 0.01]}>
          <Petal scale={[0.22, 0.18, 0.17]} color="#ffffff" />
          <Petal position={[-0.16, 0.04, 0]} scale={[0.16, 0.15, 0.14]} color="#eef4ff" />
          <Petal position={[0.1, 0.09, 0]} scale={[0.16, 0.16, 0.14]} color="#ffffff" />
        </group>
      );
    case 'leaf-tail':
      return (
        <group position={[-0.17, 0.08, 0.04]} rotation={[0, 0, 0.2]}>
          <mesh scale={0.33}><shapeGeometry args={[LEAF]} /><meshStandardMaterial color="#8ecf82" roughness={0.5} side={THREE.DoubleSide} /></mesh>
          <Star position={[0.02, 0.06, 0.05]} scale={0.09} color="#ffe389" glow />
        </group>
      );
    case 'candy-tail':
      return (
        <group position={[-0.14, 0.07, 0.02]} rotation={[0, 0, -0.2]}>
          <Petal scale={[0.16, 0.14, 0.14]} color="#ffb5c4" />
          <mesh position={[-0.2, 0, 0]} rotation={[0, 0, Math.PI / 2]}><coneGeometry args={[0.13, 0.18, 18]} /><meshStandardMaterial color="#fff0c8" roughness={0.42} /></mesh>
          <mesh position={[0.2, 0, 0]} rotation={[0, 0, -Math.PI / 2]}><coneGeometry args={[0.13, 0.18, 18]} /><meshStandardMaterial color="#fff0c8" roughness={0.42} /></mesh>
        </group>
      );
    case 'galaxy-tail':
      return (
        <group position={[-0.17, 0.09, 0.02]} rotation={[0.35, 0.2, 0.1]}>
          <Petal scale={0.23} color="#5a52a6" />
          <mesh rotation={[1.02, 0.25, 0.3]}><torusGeometry args={[0.26, 0.032, 8, 32]} /><meshStandardMaterial color="#ffe28b" roughness={0.3} metalness={0.35} /></mesh>
          <Star position={[0.07, 0.14, 0.18]} scale={0.07} color="#fff0a5" glow />
        </group>
      );
    case 'sunrise-tail':
      return (
        <group position={[-0.16, 0.11, 0.03]}>
          <Petal scale={0.24} color="#ffcf60" />
          {Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI * 2) / 10; return <mesh key={i} position={[Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0]} rotation={[0, 0, a - Math.PI / 2]}><coneGeometry args={[0.04, 0.13, 6]} /><meshStandardMaterial color="#ffe283" roughness={0.4} /></mesh>; })}
        </group>
      );
    case 'wave-tail':
      return (
        <group position={[-0.16, 0.07, 0.02]}>
          <mesh rotation={[0, 0, 0.55]}> <torusGeometry args={[0.2, 0.075, 10, 26, Math.PI * 1.55]} /> <meshStandardMaterial color="#74d6ef" roughness={0.36} /> </mesh>
          <Petal position={[0.11, 0.14, 0.05]} scale={[0.1, 0.075, 0.075]} color="#f4ffff" />
          <Petal position={[-0.12, 0.05, 0.06]} scale={[0.09, 0.065, 0.06]} color="#d9fcff" />
        </group>
      );
    case 'confetti-tail':
      return (
        <group position={[-0.18, 0.1, 0.02]}>
          {Array.from({ length: 10 }, (_, i) => { const a = i * 2.2; return <mesh key={i} position={[Math.cos(a) * (0.18 + (i % 3) * 0.07), Math.sin(a) * 0.2, (i % 4) * 0.025]} rotation={[i * 0.2, i * 0.4, i * 0.5]} scale={[0.055, 0.055, 0.025]}><boxGeometry args={[1, 1, 1]} /><meshStandardMaterial color={['#ff8eab', '#ffe06a', '#8fe0cd', '#93cbff', '#c4a6ff'][i % 5]} roughness={0.35} /></mesh>; })}
        </group>
      );
    case 'crystal-tail':
      return (
        <group position={[-0.18, 0.09, 0.02]}>
          <Diamond position={[0, 0, 0]} radius={0.22} color="#c7c9ff" />
          <Diamond position={[-0.18, 0.1, 0.03]} radius={0.13} color="#a9f0ff" />
          <Diamond position={[0.14, -0.1, 0.06]} radius={0.12} color="#ffd6f0" />
          <Diamond position={[0.04, 0.2, 0.02]} radius={0.09} color="#e1ffe5" />
        </group>
      );
    case 'comet-tail':
      return (
        <group position={[-0.2, 0.09, 0.02]}>
          <Petal position={[0, 0, 0]} scale={0.19} color="#c3fff1" />
          <Petal position={[-0.26, 0.035, -0.02]} scale={[0.34, 0.105, 0.105]} color="#7de6cf" />
          <Petal position={[-0.45, 0.07, -0.03]} scale={[0.23, 0.07, 0.07]} color="#c5a8ff" />
          <Star position={[0.03, 0.07, 0.16]} scale={0.075} color="#fff2a0" glow />
        </group>
      );
    case 'starburst-tail':
      return (
        <group position={[-0.18, 0.1, 0.02]}>
          <Star scale={0.28} color="#ffe16a" glow rotation={[0, 0, -0.3]} />
          {Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI * 2) / 8; return <Star key={i} position={[Math.cos(a) * 0.35, Math.sin(a) * 0.35, 0]} scale={0.07} color={i % 2 ? '#fff6bb' : '#ffc88a'} glow rotation={[0, 0, a]} />; })}
        </group>
      );
    default:
      return null;
  }
}

const TOP_LEFT_SPROUT: [number, number, number][] = [
  [-0.06, 0.5, 0.04], [-0.16, 0.76, 0.04], [-0.32, 0.95, 0.02], [-0.49, 1.01, 0.01], [-0.56, 0.94, 0.02], [-0.51, 0.87, 0.03], [-0.44, 0.88, 0.04],
];
const TOP_RIGHT_SPROUT: [number, number, number][] = [
  [0.05, 0.5, 0.04], [0.12, 0.75, 0.04], [0.26, 0.93, 0.02], [0.4, 1.0, 0.01], [0.46, 0.94, 0.02], [0.4, 0.87, 0.03], [0.33, 0.89, 0.04],
];
const LEFT_SIDE_CURL: [number, number, number][] = [
  [-0.59, 0.04, 0.26], [-0.73, 0.15, 0.25], [-0.82, 0.29, 0.22], [-0.79, 0.38, 0.21], [-0.72, 0.35, 0.22], [-0.71, 0.28, 0.23],
];
const RIGHT_SIDE_CURL: [number, number, number][] = [
  [0.59, 0.11, 0.25], [0.73, 0.21, 0.23], [0.84, 0.34, 0.21], [0.82, 0.43, 0.2], [0.75, 0.41, 0.21], [0.73, 0.33, 0.22],
];
const BERRY_VINE: [number, number, number][] = [
  [-0.53, -0.15, 0.47], [-0.69, -0.29, 0.49], [-0.85, -0.37, 0.52], [-1.01, -0.3, 0.55], [-1.13, -0.18, 0.58], [-1.23, -0.18, 0.61],
];

function Twig({ points, radius = 0.025, color }: { points: [number, number, number][]; radius?: number; color: string }) {
  const curve = useMemo(() => new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z))), [points]);
  return (
    <mesh>
      <tubeGeometry args={[curve, 42, radius, 8, false]} />
      <meshPhysicalMaterial color={color} roughness={0.34} clearcoat={0.35} clearcoatRoughness={0.35} />
    </mesh>
  );
}

function LeafBlade({ position, scale = 1, rotation = [0, 0, 0], color }: {
  position: [number, number, number]; scale?: number | [number, number, number]; rotation?: [number, number, number]; color: string;
}) {
  return (
    <mesh position={position} rotation={rotation} scale={scale}>
      <shapeGeometry args={[LEAF]} />
      <meshPhysicalMaterial color={color} roughness={0.42} clearcoat={0.22} clearcoatRoughness={0.3} side={THREE.DoubleSide} />
    </mesh>
  );
}

function HeadGarden({ palette }: { palette: Snake3DPalette }) {
  const sproutRef = useRef<THREE.Group>(null);
  const berryRef = useRef<THREE.Group>(null);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (sproutRef.current) sproutRef.current.rotation.z = Math.sin(t * 1.27) * 0.055;
    if (berryRef.current) berryRef.current.rotation.z = Math.sin(t * 1.72 + 0.8) * 0.07;
  });
  const leaf = palette.light;
  const vine = palette.dark;
  return (
    <>
      <group ref={sproutRef}>
        <Twig points={TOP_LEFT_SPROUT} radius={0.026} color={palette.body} />
        <Twig points={TOP_RIGHT_SPROUT} radius={0.023} color={palette.body} />
        <LeafBlade position={[-0.48, 0.98, 0.025]} scale={0.23} rotation={[0, 0.1, 0.7]} color={leaf} />
        <LeafBlade position={[0.42, 0.96, 0.02]} scale={0.18} rotation={[0, -0.1, -0.85]} color={leaf} />
        <LeafBlade position={[-0.2, 0.71, 0.06]} scale={0.15} rotation={[0.1, 0.25, -0.5]} color={palette.body} />
      </group>
      <group>
        <Twig points={LEFT_SIDE_CURL} radius={0.019} color={palette.body} />
        <Twig points={RIGHT_SIDE_CURL} radius={0.018} color={palette.body} />
        <LeafBlade position={[-0.75, 0.29, 0.24]} scale={0.18} rotation={[0.1, 0.1, -0.8]} color={leaf} />
        <LeafBlade position={[0.83, 0.35, 0.21]} scale={0.15} rotation={[0.05, -0.1, 0.65]} color={leaf} />
      </group>
      <group ref={berryRef}>
        <Twig points={BERRY_VINE} radius={0.022} color={vine} />
        <LeafBlade position={[-0.93, -0.33, 0.56]} scale={0.22} rotation={[0.1, 0.2, -0.7]} color={leaf} />
        <LeafBlade position={[-1.01, -0.14, 0.59]} scale={0.16} rotation={[0.1, 0.1, 0.55]} color={palette.body} />
        <group position={[-1.26, -0.35, 0.61]}>
          <mesh scale={[0.145, 0.15, 0.145]}>
            <sphereGeometry args={[1, 26, 20]} />
            <meshPhysicalMaterial color="#ea3345" roughness={0.16} clearcoat={0.95} clearcoatRoughness={0.12} emissive="#6d0d17" emissiveIntensity={0.12} />
          </mesh>
          <mesh position={[-0.05, 0.055, 0.12]} scale={[0.035, 0.045, 0.02]}>
            <sphereGeometry args={[1, 12, 10]} />
            <meshBasicMaterial color="#fff6d4" />
          </mesh>
          <mesh position={[0.04, -0.06, 0.125]} scale={[0.014, 0.017, 0.01]}>
            <sphereGeometry args={[1, 10, 8]} />
            <meshBasicMaterial color="#ffa7a9" transparent opacity={0.8} />
          </mesh>
          <mesh position={[0.005, 0.135, 0.0]} rotation={[0, 0, 0.45]} scale={[0.09, 0.025, 0.05]}>
            <sphereGeometry args={[1, 12, 8]} />
            <meshStandardMaterial color="#4c9136" roughness={0.5} />
          </mesh>
        </group>
      </group>
    </>
  );
}

function Head({ head, body, tail, palette }: { head: string | null; body: string | null; tail: string | null; palette: Snake3DPalette }) {
  const headRef = useRef<THREE.Group>(null);
  const look = useRef({ x: 0, y: 0 });
  const tailRef = useRef<THREE.Group>(null);
  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    if (headRef.current) {
      headRef.current.position.y = HEAD_POS.y + Math.sin(t * 1.8) * 0.026;
      headRef.current.rotation.y = Math.sin(t * 0.8) * 0.055 + state.pointer.x * 0.11;
      headRef.current.rotation.z = Math.sin(t * 1.2) * 0.022;
    }
    if (tailRef.current) {
      tailRef.current.rotation.z = Math.sin(t * 2.2) * 0.12;
      tailRef.current.rotation.y = Math.sin(t * 1.6 + 0.8) * 0.08;
    }
    void delta;
  });
  const lid = mixColor(palette.dark, palette.outline, 0.35);
  const snout = mixColor(palette.body, palette.light, 0.3);
  const cream = mixColor(palette.belly, '#f3d796', 0.28);
  return (
    <>
      <group ref={headRef} position={HEAD_POS}>
        {/* 圆润偏宽的大脑袋 */}
        <mesh position={[0, 0.025, -0.015]} scale={[1.09, 0.91, 0.99]}>
          <sphereGeometry args={[0.66, 48, 36]} />
          <meshPhysicalMaterial color={palette.body} roughness={0.29} metalness={0.015} clearcoat={0.62} clearcoatRoughness={0.22} />
        </mesh>
        {/* 奶黄色下颚/脸颊、鼻梁和两颊 */}
        <mesh position={[0, -0.27, 0.305]} scale={[0.56, 0.31, 0.335]}>
          <sphereGeometry args={[1, 36, 24]} />
          <meshPhysicalMaterial color={cream} roughness={0.36} clearcoat={0.25} clearcoatRoughness={0.32} />
        </mesh>
        <mesh position={[0, 0.025, 0.375]} scale={[0.51, 0.255, 0.305]}>
          <sphereGeometry args={[1, 32, 22]} />
          <meshPhysicalMaterial color={snout.getStyle()} roughness={0.3} clearcoat={0.52} clearcoatRoughness={0.26} />
        </mesh>
        <mesh position={[-0.54, -0.14, 0.33]} scale={[0.25, 0.29, 0.28]}>
          <sphereGeometry args={[1, 28, 20]} />
          <meshPhysicalMaterial color={cream} roughness={0.38} clearcoat={0.2} />
        </mesh>
        <mesh position={[0.54, -0.14, 0.33]} scale={[0.25, 0.29, 0.28]}>
          <sphereGeometry args={[1, 28, 20]} />
          <meshPhysicalMaterial color={cream} roughness={0.38} clearcoat={0.2} />
        </mesh>
        <Eye x={-0.32} side={-1} lookRef={look} palette={palette} lid={lid.getStyle()} />
        <Eye x={0.32} side={1} lookRef={look} palette={palette} lid={lid.getStyle()} />
        <Mouth palette={palette} />
        {/* 小鼻孔 */}
        {[-0.072, 0.072].map((noseX) => (
          <mesh key={noseX} position={[noseX, 0.075, 0.675]} scale={[0.024, 0.013, 0.012]} rotation={[0, 0, noseX < 0 ? -0.15 : 0.15]}>
            <sphereGeometry args={[1, 12, 8]} />
            <meshBasicMaterial color="#233b1d" />
          </mesh>
        ))}
        {/* 金棕/绿的柔和腮红，保持颜料通透 */}
        {[-0.52, 0.52].map((cheekX) => (
          <mesh key={cheekX} position={[cheekX, -0.095, 0.535]} scale={[0.105, 0.052, 0.018]}>
            <sphereGeometry args={[1, 16, 10]} />
            <meshBasicMaterial color={palette.accent} transparent opacity={0.28} depthWrite={false} />
          </mesh>
        ))}
        <HeadGarden palette={palette} />
        <HeadDecor id={head} />
      </group>
      <group ref={tailRef} position={TAIL_POS} scale={1.36}>
        <TailDecor id={tail} />
      </group>
      <group>
        <BodyDecor id={body} />
      </group>
    </>
  );
}

let cachedBokehTexture: THREE.Texture | null = null;
function getBokehTexture(): THREE.Texture | null {
  if (cachedBokehTexture) return cachedBokehTexture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const base = ctx.createLinearGradient(0, 0, 768, 640);
  base.addColorStop(0, '#efd596');
  base.addColorStop(0.42, '#fff0b5');
  base.addColorStop(1, '#eabf72');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 768, 640);
  const glow = ctx.createRadialGradient(592, 80, 16, 592, 80, 500);
  glow.addColorStop(0, 'rgba(255,253,225,1)');
  glow.addColorStop(0.32, 'rgba(255,239,156,0.62)');
  glow.addColorStop(1, 'rgba(255,240,180,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 768, 640);
  const spots = [
    [62, 96, 34, 0.4], [145, 218, 22, 0.46], [238, 78, 54, 0.34], [40, 334, 62, 0.36], [270, 328, 30, 0.33],
    [356, 456, 42, 0.26], [662, 170, 66, 0.39], [706, 300, 30, 0.35], [718, 430, 44, 0.3], [522, 522, 54, 0.26],
    [610, 380, 16, 0.4], [312, 44, 27, 0.34], [490, 78, 19, 0.4], [96, 480, 30, 0.32], [432, 602, 42, 0.27],
    [196, 156, 10, 0.25], [620, 218, 12, 0.22], [358, 162, 14, 0.23], [680, 544, 18, 0.2],
  ];
  for (const [x, y, radius, alpha] of spots) {
    const halo = ctx.createRadialGradient(x, y, 0, x, y, radius);
    halo.addColorStop(0, `rgba(255,252,220,${alpha + 0.08})`);
    halo.addColorStop(0.5, `rgba(255,246,181,${alpha * 0.75})`);
    halo.addColorStop(1, 'rgba(255,242,168,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const [x, y, radius] of [[197, 160, 4], [430, 116, 3], [614, 282, 4], [104, 286, 3], [500, 218, 2], [378, 322, 3], [720, 140, 3], [260, 180, 2]]) {
    ctx.fillStyle = 'rgba(255,255,235,0.75)';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  cachedBokehTexture = texture;
  return texture;
}

let cachedShadowTexture: THREE.Texture | null = null;
function getShadowTexture(): THREE.Texture | null {
  if (cachedShadowTexture) return cachedShadowTexture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const gradient = ctx.createRadialGradient(128, 128, 8, 128, 128, 126);
  gradient.addColorStop(0, 'rgba(102,67,25,0.44)');
  gradient.addColorStop(0.52, 'rgba(108,75,30,0.22)');
  gradient.addColorStop(1, 'rgba(115,80,35,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  cachedShadowTexture = texture;
  return texture;
}

function Backdrop({ palette }: { palette: Snake3DPalette }) {
  const bokeh = useMemo(() => getBokehTexture(), []);
  const shadow = useMemo(() => getShadowTexture(), []);
  return (
    <group>
      <mesh position={[0, 1.5, -2.45]}>
        <planeGeometry args={[7.7, 6.4]} />
        <meshBasicMaterial map={bokeh ?? undefined} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh position={[0.5, 2.42, -1.9]} scale={[2.0, 1.55, 0.06]}>
        <sphereGeometry args={[1, 32, 20]} />
        <meshBasicMaterial color="#fff7b0" transparent opacity={0.19} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh position={[0.05, -0.085, 0.16]} rotation={[-Math.PI / 2, 0, 0]} scale={[3.15, 1.75, 1]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={shadow ?? undefined} transparent opacity={0.88} depthWrite={false} />
      </mesh>
      {[[-2.15, 2.55, -1.2, 0.06], [2.0, 2.75, -1.1, 0.055], [-2.35, 1.8, -1.0, 0.04], [2.42, 1.95, -0.9, 0.045], [-1.7, 2.9, -1.4, 0.03], [1.05, 3.05, -1.3, 0.032]].map(([x, y, z, scale], index) => (
        <Star key={`glint-${index}`} position={[x, y, z]} scale={scale} color="#fff6be" glow rotation={[0, 0, index * 0.6]} />
      ))}
      {palette.glow && (
        <mesh position={[0.05, -0.06, -0.1]} rotation={[-Math.PI / 2, 0, 0]} scale={[2.45, 1.36, 1]}>
          <circleGeometry args={[1, 48]} />
          <meshBasicMaterial color={palette.glow} transparent opacity={0.11} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

function SnakeRig({ palette, pattern, level, head, body, tail, spin }: Snake3DProps) {
  const rig = useRef<THREE.Group>(null);
  useFrame((state, delta) => {
    if (!rig.current) return;
    const t = state.clock.elapsedTime;
    const targetY = spin.current.y + Math.sin(t * 0.55) * 0.045;
    const targetX = spin.current.x + Math.sin(t * 0.9) * 0.01;
    rig.current.rotation.y = THREE.MathUtils.damp(rig.current.rotation.y, targetY, 5.5, delta);
    rig.current.rotation.x = THREE.MathUtils.damp(rig.current.rotation.x, targetX, 5.5, delta);
    rig.current.position.y = Math.sin(t * 1.5) * 0.035;
  });
  const scale = 0.93 + Math.min(14, Math.max(1, level)) * 0.006;
  return (
    <group ref={rig} scale={scale}>
      <SnakeBody palette={palette} pattern={pattern} />
      <Head head={head} body={body} tail={tail} palette={palette} />
    </group>
  );
}

function CameraSetup() {
  const camera = useThree((state) => state.camera);
  useLayoutEffect(() => {
    camera.lookAt(0, 1.45, 0);
    camera.updateProjectionMatrix();
  }, [camera]);
  return null;
}

function PerfGuard({ onSlow }: { onSlow?: () => void }) {
  const gl = useThree((state) => state.gl);
  const stats = useRef({ elapsed: 0, frames: 0, settled: false });
  useFrame((_state, delta) => {
    const current = stats.current;
    current.elapsed += delta;
    current.frames += 1;
    if (!current.settled && onSlow && current.frames >= 75) {
      current.settled = true;
      // 约 12fps 以下才回退：少数很慢的设备不让孩子盯着一张卡住的 3D 画面。
      if (current.elapsed / current.frames > 0.085) onSlow();
    }
    if (current.frames === 1 || current.frames % 30 === 0) {
      const host = window as unknown as { __SNAKE3D_STATS__?: Record<string, number | string> };
      host.__SNAKE3D_STATS__ = {
        model: 'v43-coiled-scales',
        frames: current.frames,
        averageFrameMs: Number(((current.elapsed / current.frames) * 1000).toFixed(2)),
        fps: Number((current.frames / current.elapsed).toFixed(1)),
        drawCalls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        geometries: gl.info.memory.geometries,
        textures: gl.info.memory.textures,
        scaleInstances: SCALE_INSTANCE_COUNT,
        scaleRows: SCALE_ROWS,
        scaleAngles: SCALE_ANGLES.length,
        bellyPlates: BELLY_PLATE_COUNT,
        bodyVertices: BODY_VERTEX_COUNT,
        dpr: gl.getPixelRatio(),
      };
    }
  });
  return null;
}

export function Snake3DScene({ palette, pattern, level, head, body, tail, spin, onContextLost, onSlow }: Snake3DProps) {
  return (
    <Canvas
      className="snake-3d-canvas"
      dpr={[1, 1.5]}
      camera={{ position: [0, 2.15, 8.7], fov: 31, near: 0.1, far: 40 }}
      gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true }}
      style={{ position: 'absolute', inset: 0 }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener('webglcontextlost', (event) => {
          event.preventDefault();
          onContextLost?.();
        }, { once: true });
      }}
      aria-label="3D 小蛇模型"
      role="img"
    >
      <PerfGuard onSlow={onSlow} />
      <CameraSetup />
      <ambientLight intensity={0.95} />
      <hemisphereLight args={['#fff9df', '#a98b55', 0.7]} />
      <directionalLight position={[3.2, 6.5, 5.5]} intensity={2.05} color="#fff7dc" />
      <directionalLight position={[-4, 2, 3]} intensity={0.65} color="#ffd5a0" />
      <directionalLight position={[3.6, 4.6, -3.2]} intensity={1.25} color="#ffcb70" />
      <pointLight position={[0, 3.6, 3.6]} intensity={5.5} distance={9} color="#fff0bd" />
      <Backdrop palette={palette} />
      <SnakeRig palette={palette} pattern={pattern} level={level} head={head} body={body} tail={tail} spin={spin} />
    </Canvas>
  );
}

export default Snake3DScene;
