import { Component, useId, useEffect, useRef, useState, type CSSProperties, type ComponentType, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { Snake3DProps } from './Snake3D';
import {
  STAGES,
  getCostume,
  getSnakeAccessory,
  getSnakeColor,
  getSnakePalette,
  type CostumeSlot,
  type SnakeWardrobeEquipped,
} from '../../shared/growth';

interface GrowthHeroSnakeProps {
  stageIndex?: number;
  equipped?: Partial<Record<CostumeSlot, string | null>>;
  /** v3 草莓等级 + 衣橱外观；传了它就以它为主视觉。 */
  look?: SnakeWardrobeEquipped | null;
  level?: number;
  /** 只用于很小的 14 级缩略图：强制 2D SVG，避免同时创建太多 WebGL context。 */
  forceSvg?: boolean;
}

function Flower({
  x,
  y,
  radius,
  petal,
  center = '#ffd56c',
}: {
  x: number;
  y: number;
  radius: number;
  petal: string;
  center?: string;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {[0, 72, 144, 216, 288].map((angle) => (
        <circle
          key={angle}
          cx={Math.cos((angle * Math.PI) / 180) * radius * 0.6}
          cy={Math.sin((angle * Math.PI) / 180) * radius * 0.6}
          r={radius * 0.48}
          fill={petal}
        />
      ))}
      <circle r={radius * 0.38} fill={center} />
    </g>
  );
}

let cachedWebGLSupport: boolean | null = null;
function supportsWebGL() {
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  if (typeof document === 'undefined') return (cachedWebGLSupport = false);
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return (cachedWebGLSupport = false);
    const lose = gl.getExtension('WEBGL_lose_context');
    lose?.loseContext();
    return (cachedWebGLSupport = true);
  } catch {
    return (cachedWebGLSupport = false);
  }
}

/** 2D SVG 旧版插画：作为 3D 加载/不支持/上下文丢失时的无白屏降级。 */
function GrowthHeroSnakeSvg({ stageIndex = 0, equipped = {}, look = null, level = 1 }: GrowthHeroSnakeProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const bodyId = `hero-snake-body-${uid}`;
  const headId = `hero-snake-head-${uid}`;
  const patternId = `hero-snake-pattern-${uid}`;
  const glowId = `hero-snake-glow-${uid}`;
  const scaleId = `hero-snake-scales-${uid}`;
  const irisId = `hero-snake-iris-${uid}`;
  const stage = STAGES[Math.max(0, Math.min(STAGES.length - 1, stageIndex))];
  const useV3 = Boolean(look);
  const snakeColor = useV3 ? getSnakeColor(look?.color) : undefined;
  const palette = snakeColor ? snakeColor.palette : getSnakePalette(stageIndex, equipped.color ?? null);
  const hat = !useV3 && equipped.hat ? getCostume(equipped.hat) : undefined;
  const faceCostume = !useV3 && equipped.face ? getCostume(equipped.face) : undefined;
  const neck = !useV3 && equipped.neck ? getCostume(equipped.neck) : undefined;
  const back = !useV3 && equipped.back ? getCostume(equipped.back) : undefined;
  const v3Head = useV3 && look?.head ? getSnakeAccessory(look.head) : undefined;
  const v3Body = useV3 && look?.body ? getSnakeAccessory(look.body) : undefined;
  const v3Tail = useV3 && look?.tail ? getSnakeAccessory(look.tail) : undefined;
  const growthIndex = useV3 ? Math.max(0, Math.min(7, Math.floor(Number(level) || 1) - 1)) : stageIndex;
  const headScale = 1 + Math.max(0, Math.min(useV3 ? 7 : 4, growthIndex)) * 0.014;
  const outerWidth = 56 + Math.max(0, Math.min(useV3 ? 7 : 4, growthIndex)) * 1.5;
  const innerWidth = outerWidth - 12;
  const flowerCrown = !useV3 && stageIndex >= 1 && !hat;
  const roundGlasses = !useV3 && stageIndex >= 2 && !faceCostume;
  const starCape = !useV3 && stageIndex === 3 && !back;
  const dragonHorns = !useV3 && stageIndex >= 4 && !hat;
  const whiskers = !useV3 && stageIndex >= 4;
  const bodyPath = 'M329 215c-53-13-76 32-110 55-31 21-71 14-92 43-20 28-5 65 32 76 36 11 70-2 97-18 25-15 48-26 75-20 22 5 45 15 74 10';
  const v43BodyPath = 'M427 408C434 407 459 409 468 402C478 395 487 377 484 368C480 359 461 349 445 347C429 346 405 352 387 359C370 366 358 382 340 390C322 399 303 407 279 410C255 413 222 413 196 408C171 403 138 392 126 382C115 372 117 355 126 347C135 339 161 332 179 334C197 336 217 351 234 360C251 369 263 380 281 386C299 392 323 399 340 397C356 396 377 385 382 377C386 369 377 355 366 348C355 342 328 345 315 338C303 331 294 319 292 308C289 297 299 283 301 272C303 261 305 247 305 242';

  return (
    <svg
      className={`hero-art growth-hero growth-hero--stage-${stageIndex} ${useV3 ? 'growth-hero--v3' : ''}`}
      viewBox="0 0 520 460"
      role="img"
      aria-label={`${snakeColor ? snakeColor.name : stage.name}小蛇${useV3 ? ` Lv.${level}` : ''}${useV3 ? '在暖金色光点里' : '在开满小花的草地上'}`}
      data-stage={stageIndex}
      data-level={useV3 ? level : undefined}
      data-snake-model={useV3 ? 'v43-fallback-2d' : undefined}
      data-look-color={look?.color ?? ''}
      data-look-head={look?.head ?? ''}
      data-look-body={look?.body ?? ''}
      data-look-tail={look?.tail ?? ''}
      style={{ '--snake-glow': snakeColor?.glow ?? palette.accent } as CSSProperties}
    >
      <defs>
        <linearGradient id="hero-sky" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor={useV3 ? '#f0db9d' : '#e3f8ee'} />
          <stop offset="55%" stopColor={useV3 ? '#fff0b5' : '#fff4d9'} />
          <stop offset="100%" stopColor={useV3 ? '#e9c379' : '#ffe8d7'} />
        </linearGradient>
        <linearGradient id={bodyId} x1="0" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor={palette.light} />
          <stop offset="58%" stopColor={palette.body} />
          <stop offset="100%" stopColor={palette.dark} />
        </linearGradient>
        <linearGradient id={headId} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor={palette.light} />
          <stop offset="75%" stopColor={palette.body} />
          <stop offset="100%" stopColor={palette.dark} />
        </linearGradient>
        <radialGradient id="hero-sun" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#ffe39a" />
          <stop offset="80%" stopColor="#ffd978" />
          <stop offset="100%" stopColor="#ffd36e" stopOpacity="0" />
        </radialGradient>
        <pattern id={patternId} width="30" height="30" patternUnits="userSpaceOnUse" patternTransform="rotate(18)">
          {snakeColor?.pattern === 'dots' && <><circle cx="8" cy="8" r="3.2" fill={palette.light} /><circle cx="22" cy="22" r="2.3" fill={snakeColor?.highlight ?? palette.light} /></>}
          {snakeColor?.pattern === 'stripes' && <path d="M-5 27 27-5M14 37 46 5" stroke={palette.light} strokeWidth="5" opacity=".75" />}
          {snakeColor?.pattern === 'hearts' && <><text x="7" y="20" fontSize="16" fill={snakeColor?.highlight ?? palette.light}>♥</text><text x="20" y="29" fontSize="12" fill={palette.light}>♥</text></>}
          {snakeColor?.pattern === 'scales' && <><circle cx="10" cy="10" r="8" fill="none" stroke={palette.light} strokeWidth="2" /><circle cx="25" cy="25" r="8" fill="none" stroke={snakeColor?.highlight ?? palette.light} strokeWidth="2" /></>}
          {snakeColor?.pattern === 'stars' && <><text x="4" y="21" fontSize="18" fill={snakeColor?.highlight ?? palette.light}>✦</text><text x="20" y="30" fontSize="11" fill={palette.light}>✧</text></>}
          {snakeColor?.pattern === 'clouds' && <><ellipse cx="9" cy="19" rx="8" ry="4" fill={palette.light} /><ellipse cx="23" cy="9" rx="6" ry="3" fill={snakeColor?.highlight ?? palette.light} /></>}
          {snakeColor?.pattern === 'leaves' && <><path d="M8 24C6 15 11 9 20 8c0 8-4 13-12 16Z" fill={palette.light} /><path d="M20 13 10 22" stroke={palette.outline} strokeWidth="1.2" opacity=".4" /></>}
          {snakeColor?.pattern === 'rainbow' && <><path d="M-2 20h34" stroke={snakeColor?.highlight ?? palette.light} strokeWidth="4" /><path d="M-2 25h34" stroke={palette.light} strokeWidth="4" /><path d="M-2 30h34" stroke={palette.accent} strokeWidth="4" /></>}
        </pattern>
        <pattern id={scaleId} width="18" height="15" patternUnits="userSpaceOnUse" patternTransform="rotate(14)">
          <path d="M0 11Q9 1 18 11" fill="none" stroke={palette.dark} strokeWidth="2.2" opacity=".5" />
          <path d="M9 15Q18 5 27 15" fill="none" stroke={palette.light} strokeWidth="2.2" opacity=".55" />
        </pattern>
        <radialGradient id={irisId} cx="0.42" cy="0.36" r="0.68">
          <stop offset="0%" stopColor="#fff9c9" />
          <stop offset="32%" stopColor="#ffd85d" />
          <stop offset="66%" stopColor="#e9a629" />
          <stop offset="100%" stopColor="#8f5920" />
        </radialGradient>
        <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <clipPath id="hero-frame">
          <path d="M89 63C150 21 264 12 365 39c80 22 138 87 137 171-1 94-41 171-146 208-96 34-208 16-266-45C27 311 8 226 31 150 43 111 56 87 89 63Z" />
        </clipPath>
      </defs>

      <path
        d="M89 63C150 21 264 12 365 39c80 22 138 87 137 171-1 94-41 171-146 208-96 34-208 16-266-45C27 311 8 226 31 150 43 111 56 87 89 63Z"
        fill="url(#hero-sky)"
      />
      <circle cx="409" cy="104" r="62" fill="url(#hero-sun)" className="hero-sun" />
      <g className="cloud hero-cloud hero-cloud--one" fill="#ffffff" opacity="0.94" style={useV3 ? { display: 'none' } : undefined}>
        <ellipse cx="115" cy="105" rx="43" ry="20" />
        <circle cx="95" cy="95" r="24" />
        <circle cx="127" cy="86" r="29" />
        <circle cx="156" cy="101" r="21" />
      </g>
      <g className="cloud hero-cloud hero-cloud--two" fill="#ffffff" opacity="0.8" style={useV3 ? { display: 'none' } : undefined}>
        <ellipse cx="421" cy="181" rx="31" ry="15" />
        <circle cx="408" cy="170" r="18" />
        <circle cx="433" cy="167" r="20" />
      </g>

      <g clipPath="url(#hero-frame)" style={useV3 ? { display: 'none' } : undefined}>
        <path d="M0 364c93-38 173-21 263-3 103 21 169-17 257-13v112H0Z" fill="#c5eacf" />
        <path d="M0 402c94-29 203-18 286-2 92 18 163 4 234-12v72H0Z" fill="#a9dfba" />
        <g className="hero-grass">
          <path d="M67 407c3-25 6-34 12-41M78 406c-2-19 2-30 10-38M55 404c5-14 14-20 20-24" fill="none" stroke="#79bf8f" strokeWidth="5" strokeLinecap="round" />
          <path d="M443 422c3-22 6-32 12-39M455 422c0-17 4-27 12-33" fill="none" stroke="#79bf8f" strokeWidth="5" strokeLinecap="round" />
          <circle cx="68" cy="365" r="5" fill="#fff1b6" />
          <circle cx="470" cy="392" r="4.5" fill="#ffc7cc" />
          <circle cx="22" cy="330" r="4" fill="#ffd1d7" />
        </g>
      </g>

      <g className="hero-sparkles" fill={palette.accent}>
        <path className="sparkle sparkle--one" d="m143 186 4.5 11.5 11.5 4.5-11.5 4.5-4.5 11.5-4.5-11.5-11.5-4.5 11.5-4.5Z" />
        <path className="sparkle sparkle--two" d="m389 302 3.6 8.8 8.8 3.6-8.8 3.6-3.6 8.8-3.6-8.8-8.8-3.6 8.8-3.6Z" fill="#ffabc0" />
        <circle className="sparkle sparkle--three" cx="420" cy="245" r="5" fill={palette.accent} />
      </g>

      <g className="hero-nest" style={useV3 ? { display: 'none' } : undefined}>
        <ellipse cx="421" cy="389" rx="65" ry="25" fill="#c9976c" />
        <ellipse cx="421" cy="378" rx="55" ry="25" fill="#edc695" />
        <path d="M369 372c17 9 34 11 52 11s35-2 52-11M376 388c13 8 29 11 45 11s34-4 46-12" fill="none" stroke="#b98358" strokeWidth="4" strokeLinecap="round" opacity=".65" />
        <ellipse cx="410" cy="369" rx="9" ry="6" fill="#fff9e8" opacity=".75" />
        <ellipse cx="432" cy="362" rx="8" ry="6" fill="#fff9e8" opacity=".6" />
      </g>

      {starCape && (
        <g className="hero-cape">
          <path
            d="M332 150c73 7 108 66 100 146-7 42-39 72-87 70-42-1-77-24-88-52 41-33 52-91 45-142 9-12 19-19 30-22Z"
            fill="#7766c8"
            stroke="#6252b3"
            strokeWidth="5"
            strokeLinejoin="round"
          />
          <text x="367" y="264" fontSize="28" fill="#ffe28d">✦</text>
          <text x="327" y="312" fontSize="22" fill="#ffe28d">✧</text>
          <text x="403" y="214" fontSize="20" fill="#ffe28d">✦</text>
        </g>
      )}

      <g className={`hero-snake hero-snake--stage-${stageIndex}`} style={useV3 ? { display: 'none' } : undefined}>
        {useV3 && snakeColor && (
          <path d={bodyPath} fill="none" stroke={snakeColor.glow} strokeWidth={outerWidth + 12} strokeLinecap="round" opacity=".22" filter={`url(#${glowId})`} />
        )}
        <path
          d={bodyPath}
          fill="none"
          stroke={palette.outline}
          strokeWidth={outerWidth}
          strokeLinecap="round"
        />
        <path
          d={bodyPath}
          fill="none"
          stroke={`url(#${bodyId})`}
          strokeWidth={innerWidth}
          strokeLinecap="round"
        />
        {useV3 && snakeColor && (
          <>
            <path d={bodyPath} fill="none" stroke={`url(#${patternId})`} strokeWidth={innerWidth - 2} strokeLinecap="round" opacity=".82" />
            <path d={bodyPath} fill="none" stroke="#ffffff" strokeWidth="7" strokeLinecap="round" opacity=".28" transform="translate(-3 -4)" />
          </>
        )}
        <path
          d="M315 199c-42-4-65 36-98 59-30 21-68 15-93 42-13 14-20 31-20 49M251 283c23 5 45 20 69 22"
          fill="none"
          stroke={palette.belly}
          strokeWidth="7"
          strokeLinecap="round"
          opacity=".55"
        />
        <g fill={palette.belly} opacity=".82">
          <ellipse cx="174" cy="299" rx="8" ry="12" transform="rotate(40 174 299)" />
          <ellipse cx="137" cy="330" rx="7" ry="11" transform="rotate(15 137 330)" />
          <ellipse cx="160" cy="359" rx="9" ry="12" transform="rotate(-25 160 359)" />
          <ellipse cx="207" cy="350" rx="8" ry="11" transform="rotate(-34 207 350)" />
          <ellipse cx="252" cy="317" rx="6.5" ry="10" transform="rotate(-32 252 317)" />
        </g>
        {!useV3 && stageIndex >= 3 && (
          <g fill="#fff1a8" className="hero-star-marks">
            <text x="168" y="307" fontSize="18">✦</text>
            <text x="137" y="341" fontSize="15">✧</text>
            <text x="253" y="322" fontSize="16">✦</text>
          </g>
        )}
        <path d="M378 351c15 6 27 7 42 5" fill="none" stroke={palette.outline} strokeWidth="7" strokeLinecap="round" opacity=".75" />

        <g transform={`translate(307 161) scale(${headScale}) translate(-307 -161)`}>
          <g className="hero-snake__head">
            {!useV3 && stageIndex === 0 && (
              <path d="M332 91c10-25 12-34 4-48 23 7 31 25 28 42 15-8 27-8 39-2-14 7-21 17-25 29" fill={palette.accent} stroke={palette.outline} strokeWidth="6" strokeLinejoin="round" />
            )}
            {dragonHorns && (
              <g className="hero-dragon-horns">
                <path d="M264 108C238 96 230 70 242 52c22 9 35 27 38 48Z" fill={palette.accent} stroke={palette.outline} strokeWidth="5" strokeLinejoin="round" />
                <path d="M346 97c15-22 29-38 49-47 4 19-8 44-30 62Z" fill={palette.accent} stroke={palette.outline} strokeWidth="5" strokeLinejoin="round" />
                <circle cx="247" cy="59" r="3" fill={palette.outline} opacity=".45" />
                <circle cx="377" cy="61" r="3" fill={palette.outline} opacity=".45" />
              </g>
            )}
            {flowerCrown && (
              <g className="hero-flower-crown">
                <Flower x={256} y={107} radius={15} petal="#ffc2d0" />
                <Flower x={292} y={95} radius={16} petal="#fff5d7" />
                <Flower x={331} y={91} radius={16} petal="#ffb8c8" />
                <Flower x={366} y={103} radius={14} petal="#ffe69c" />
                <Flower x={386} y={123} radius={12} petal="#e0d8ff" />
              </g>
            )}
            <ellipse cx="307" cy="161" rx="79" ry="70" transform="rotate(-8 307 161)" fill={`url(#${headId})`} stroke={palette.outline} strokeWidth="7" />
            <ellipse cx="280" cy="150" rx="18" ry="21" fill="#fffdf5" />
            <ellipse cx="335" cy="147" rx="18" ry="21" fill="#fffdf5" />
            <g className="snake-eyes">
              <circle cx="284" cy="153" r="9" fill="#433830" />
              <circle cx="339" cy="150" r="9" fill="#433830" />
              <circle cx="287" cy="150" r="3.2" fill="#ffffff" />
              <circle cx="342" cy="147" r="3.2" fill="#ffffff" />
            </g>
            <ellipse cx="259" cy="185" rx="17" ry="10" fill="#ffb6b4" opacity=".68" />
            <ellipse cx="353" cy="181" rx="15" ry="9" fill="#ffb6b4" opacity=".68" />
            <path d="M296 181c9 16 25 16 36-2" fill="none" stroke="#4b604c" strokeWidth="4.5" strokeLinecap="round" />
            <path d="M317 195c1 12 9 16 10 22 0 5-6 9-11 10-5-1-11-5-10-10 1-6 8-10 11-22Z" fill="#ff8b9b" />
            <circle cx="311" cy="202" r="2.2" fill="#5c5148" />
            <circle cx="329" cy="200" r="2.2" fill="#5c5148" />
            <path d="M262 123c11-6 21-6 30 0M330 119c12-5 22-4 31 3" fill="none" stroke={palette.outline} strokeWidth="3.6" strokeLinecap="round" />
            {whiskers && (
              <g fill="none" stroke={palette.outline} strokeWidth="4" strokeLinecap="round" opacity=".8">
                <path d="M381 169c21-8 39-8 53-3" />
                <path d="M383 184c21 4 38 9 50 18" />
              </g>
            )}
            {roundGlasses && (
              <g className="hero-round-glasses" fill="rgba(255,255,255,.10)" stroke={palette.outline} strokeWidth="4.5">
                <circle cx="281" cy="150" r="25" />
                <circle cx="334" cy="147" r="25" />
                <path d="M305 148c1-8 6-8 5 0M256 148l-11-6M359 146l10-6" fill="none" />
              </g>
            )}
            {faceCostume?.id === 'heart-glasses' && (
              <g className="hero-heart-glasses" fill="rgba(255,255,255,.09)" stroke="#e98da7" strokeWidth="5">
                <circle cx="281" cy="150" r="25" />
                <circle cx="334" cy="147" r="25" />
                <path d="M305 147c3-8 7-8 6 0M256 148l-11-6M359 146l10-6" fill="none" />
              </g>
            )}
          </g>
        </g>
      </g>

      <g transform="translate(61 259) rotate(-8)" style={useV3 ? { display: 'none' } : undefined}>
        <rect x="0" y="0" width="80" height="72" rx="15" fill="#ffb8bf" stroke="#fff7e9" strokeWidth="6" className="hero-book" />
        <path d="M40 8v56M7 17c11-3 22-1 28 4M73 17c-11-3-22-1-28 4M7 44c11-3 22-1 28 4M73 44c-11-3-22-1-28 4" fill="none" stroke="#fff5e4" strokeWidth="3.6" strokeLinecap="round" />
        <path d="m35 53 5-11 5 11-5 12Z" fill="#ffdb7a" />
      </g>

      <g className="hero-apple" transform="translate(192 128)" style={useV3 ? { display: 'none' } : undefined}>
        <path d="M19 15c-9-11-27-3-25 14 2 18 17 32 27 33 9 0 23-12 28-28 5-17-9-30-23-20-2 2-5 2-7 1Z" fill="#ff8e8e" stroke="#e77f7f" strokeWidth="3" />
        <path d="M24 13c0-9 6-15 13-19-1 9-4 15-13 19Z" fill="#7fc78e" />
        <path d="M12 27c2-8 8-11 14-9" fill="none" stroke="#ffd3c8" strokeWidth="4" strokeLinecap="round" opacity=".8" />
      </g>

      {back && (
        <text x="194" y="326" textAnchor="middle" fontSize="46" className="hero-equipment hero-equipment--back">
          {back.emoji}
        </text>
      )}
      {neck && (
        <text x="285" y="249" textAnchor="middle" fontSize="31" className="hero-equipment hero-equipment--neck">
          {neck.emoji}
        </text>
      )}
      {hat && (
        <text x="307" y="93" textAnchor="middle" fontSize="51" className="hero-equipment hero-equipment--hat">
          {hat.emoji}
        </text>
      )}
      {useV3 && (
        <g className="hero-snake hero-snake--v43" style={{ filter: 'drop-shadow(0 0 12px var(--snake-glow))' }}>
          <g opacity="0.45">
            {[[64, 108, 25], [460, 100, 34], [120, 326, 38], [450, 310, 25], [405, 58, 14], [170, 68, 13], [492, 232, 15], [38, 248, 20]].map(([cx, cy, r], i) => (
              <circle key={`bokeh-${i}`} cx={cx} cy={cy} r={r} fill="#fffbd5" opacity="0.24" />
            ))}
          </g>
          <ellipse cx="288" cy="425" rx="206" ry="25" fill="#826128" opacity="0.16" />
          {[0, 1, 2, 3].map((index) => <path key={index} d={v43BodyPath} fill="none" stroke={palette.outline} strokeWidth="54" strokeLinecap="round" strokeLinejoin="round" />)}
          <path d={v43BodyPath} fill="none" stroke={`url(#${bodyId})`} strokeWidth="42" strokeLinecap="round" strokeLinejoin="round" />
          <path d={v43BodyPath} fill="none" stroke={`url(#${scaleId})`} strokeWidth="40" strokeLinecap="round" strokeLinejoin="round" />
          <path d={v43BodyPath} fill="none" stroke={palette.belly} strokeWidth="14" strokeLinecap="round" transform="translate(0 9)" />
          <path d={v43BodyPath} fill="none" stroke={palette.outline} strokeWidth="1.6" strokeDasharray="13 4" strokeLinecap="butt" opacity=".24" transform="translate(0 9)" />
          <path d={v43BodyPath} fill="none" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" opacity=".18" transform="translate(-6 -8)" />
          <g>
            <path d="M291 112C273 96 262 72 271 48C279 61 289 72 301 78" fill="none" stroke={palette.body} strokeWidth="7" strokeLinecap="round" />
            <path d="M320 112C335 94 343 71 338 46C330 59 319 70 309 79" fill="none" stroke={palette.body} strokeWidth="6" strokeLinecap="round" />
            <path d="M291 112C273 96 262 72 271 48" fill="none" stroke={palette.dark} strokeWidth="2" strokeLinecap="round" opacity=".55" />
            <path d="M271 49C263 38 275 29 286 41C283 50 277 53 271 49Z" fill={palette.light} stroke={palette.outline} strokeWidth="2" />
            <path d="M337 47C340 34 353 37 348 50C343 55 339 52 337 47Z" fill={palette.light} stroke={palette.outline} strokeWidth="2" />
            <path d="M303 79C308 69 320 68 323 79C316 86 308 85 303 79Z" fill={palette.light} stroke={palette.outline} strokeWidth="2" />
            <path d="M232 174C218 176 212 195 221 206C228 197 236 191 247 188" fill="none" stroke={palette.body} strokeWidth="4" strokeLinecap="round" />
            <path d="M383 169C396 174 404 190 398 204C391 195 383 190 373 187" fill="none" stroke={palette.body} strokeWidth="4" strokeLinecap="round" />
            <path d="M230 175C224 165 235 161 243 168C240 174 235 177 230 175Z" fill={palette.light} stroke={palette.outline} strokeWidth="1.5" />
            <path d="M385 169C392 160 403 163 402 172C395 174 389 173 385 169Z" fill={palette.light} stroke={palette.outline} strokeWidth="1.5" />
          </g>
          <path d="M254 207C239 214 221 220 207 216C204 211 205 204 208 199" fill="none" stroke={palette.dark} strokeWidth="5" strokeLinecap="round" />
          <g>
            <circle cx="203" cy="216" r="15" fill="#e53444" stroke="#a32631" strokeWidth="2.5" />
            <ellipse cx="198" cy="210" rx="4" ry="3" fill="#fff7d9" opacity=".9" />
            <path d="M196 202C189 191 201 187 211 192C208 199 202 202 196 202Z" fill={palette.light} stroke={palette.outline} strokeWidth="2" />
          </g>
          <g>
            <ellipse cx="307" cy="159" rx="82" ry="69" fill={`url(#${headId})`} stroke={palette.outline} strokeWidth="7" />
            <ellipse cx="307" cy="202" rx="57" ry="31" fill={palette.belly} opacity=".96" />
            <ellipse cx="257" cy="195" rx="20" ry="23" fill={palette.belly} opacity=".9" />
            <ellipse cx="357" cy="195" rx="20" ry="23" fill={palette.belly} opacity=".9" />
            <ellipse cx="307" cy="185" rx="43" ry="24" fill={palette.light} opacity=".6" />
            {[-1, 1].map((side) => (
              <g key={`svg-eye-${side}`}>
                <ellipse cx={307 + side * 32} cy="150" rx="27" ry="32" fill="#fff9e4" stroke={palette.outline} strokeWidth="4" />
                <ellipse cx={307 + side * 32} cy="152" rx="22" ry="27" fill={`url(#${irisId})`} />
                <ellipse cx={307 + side * 32} cy="154" rx="11" ry="19" fill="#201308" />
                <ellipse cx={307 + side * 32 - 7} cy="140" rx="7" ry="8" fill="#fffdf0" />
                <ellipse cx={307 + side * 32 + 7} cy="164" rx="3" ry="4" fill="#ffe8a2" opacity=".85" />
                <path d={`M${307 + side * 32 - 28} 138 Q${307 + side * 32} 111 ${307 + side * 32 + 28} 137`} fill="none" stroke={palette.dark} strokeWidth="6" strokeLinecap="round" />
              </g>
            ))}
            <ellipse cx="297" cy="178" rx="2.3" ry="1.4" fill="#213a1e" />
            <ellipse cx="317" cy="178" rx="2.3" ry="1.4" fill="#213a1e" />
            <path d="M265 194 Q286 186 307 190 Q329 186 350 194 Q344 215 323 225 Q307 232 291 225 Q270 215 265 194Z" fill={palette.belly} />
            <path d="M271 195 Q288 190 307 193 Q326 190 344 195 Q338 211 321 220 Q307 226 293 220 Q277 211 271 195Z" fill="#52142b" />
            <path d="M279 197 Q291 194 307 196 Q323 194 337 197 Q331 209 318 216 Q307 221 296 216 Q283 209 279 197Z" fill="#b93560" />
            <ellipse cx="307" cy="216" rx="12" ry="8" fill="#ff749f" />
            <path d="M292 195 L298 210 L287 207Z" fill="#fff8dd" />
            <path d="M322 195 L316 210 L327 207Z" fill="#fff8dd" />
            <ellipse cx="257" cy="180" rx="9" ry="5" fill={palette.accent} opacity=".28" />
            <ellipse cx="357" cy="180" rx="9" ry="5" fill={palette.accent} opacity=".28" />
          </g>
        </g>
      )}
      {v3Body && (
        <g className="snake-v3-accessory snake-v3-accessory--body" data-accessory-id={v3Body.id}>
          <circle cx="290" cy="340" r="57" fill="#ffffff" opacity=".34" />
          <text x="290" y="366" textAnchor="middle" fontSize="62" className="snake-v3-accessory__emoji">{v3Body.emoji}</text>
        </g>
      )}
      {v3Tail && (
        <g className="snake-v3-accessory snake-v3-accessory--tail" data-accessory-id={v3Tail.id}>
          <text x="449" y="422" textAnchor="middle" fontSize="46" className="snake-v3-accessory__emoji">{v3Tail.emoji}</text>
        </g>
      )}
      {v3Head && (
        <g className="snake-v3-accessory snake-v3-accessory--head" data-accessory-id={v3Head.id}>
          <text x="307" y="80" textAnchor="middle" fontSize="66" className="snake-v3-accessory__emoji">{v3Head.emoji}</text>
        </g>
      )}
    </svg>
  );
}


class Snake3DErrorBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

/**
 * 儿童端主视觉：首帧先显示 2D SVG（不阻塞主线程），Three.js/R3F 的 3D 代码块按需加载。
 * WebGL 不支持、加载失败、context lost 或平均帧率过低都会留在 2D SVG 降级，绝不白屏。
 * DOM 的 data-look-* 与旧组件保持一致；真实 3D 画布上的头/身/尾装饰随 look 实时变化。
 */
export function GrowthHeroSnake({ stageIndex = 0, equipped = {}, look = null, level = 1, forceSvg = false }: GrowthHeroSnakeProps) {
  const [Scene, setScene] = useState<ComponentType<Snake3DProps> | null>(null);
  const [failed, setFailed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [spinDegrees, setSpinDegrees] = useState(0);
  const spin = useRef({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let alive = true;
    if (forceSvg) return () => { alive = false; };
    if (!supportsWebGL()) {
      setFailed(true);
      return () => { alive = false; };
    }
    import('./Snake3D')
      .then((module) => {
        if (alive) setScene(() => module.Snake3DScene);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => { alive = false; };
  }, [forceSvg]);

  if (forceSvg || !Scene || failed) {
    return <GrowthHeroSnakeSvg stageIndex={stageIndex} equipped={equipped} look={look} level={level} />;
  }

  const stage = STAGES[Math.max(0, Math.min(STAGES.length - 1, stageIndex))];
  const useV3 = Boolean(look);
  const snakeColor = useV3 ? getSnakeColor(look?.color) : undefined;
  const palette = snakeColor ? snakeColor.palette : getSnakePalette(stageIndex, equipped.color ?? null);
  const pattern = snakeColor?.pattern ?? 'dots';
  const highlight = snakeColor?.highlight ?? palette.light;
  const glow = snakeColor?.glow ?? palette.accent;
  const named = look
    ? [getSnakeColor(look.color)?.name, getSnakeAccessory(look.head)?.name, getSnakeAccessory(look.body)?.name, getSnakeAccessory(look.tail)?.name].filter(Boolean)
    : [];
  const label = `${snakeColor ? snakeColor.name : stage.name}小蛇${useV3 ? ` Lv.${level}` : ''}的 3D 模型${named.length ? `，穿着${named.join('、')}` : ''}。可以拖动转圈。`;

  const beginDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    drag.current = { x: event.clientX, y: event.clientY };
    setDragging(true);
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic pointers */ }
  };
  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const dx = event.clientX - drag.current.x;
    const dy = event.clientY - drag.current.y;
    spin.current.y += dx * 0.012;
    spin.current.x = Math.max(-0.22, Math.min(0.32, spin.current.x + dy * 0.0035));
    drag.current = { x: event.clientX, y: event.clientY };
    setSpinDegrees(Math.round((spin.current.y * 180) / Math.PI));
  };
  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
  };

  return (
    <div
      className={`hero-art growth-hero growth-hero--stage-${stageIndex} growth-hero--v3 hero-art--3d ${dragging ? 'is-dragging' : ''}`}
      role="img"
      aria-label={label}
      data-stage={stageIndex}
      data-level={useV3 ? level : undefined}
      data-look-color={look?.color ?? ''}
      data-look-head={look?.head ?? ''}
      data-look-body={look?.body ?? ''}
      data-look-tail={look?.tail ?? ''}
      data-snake-3d="three-r3f"
      data-snake-model="v43"
      data-snake-scales="744"
      data-snake-belly="40"
      data-spin={spinDegrees}
      onPointerDown={beginDrag}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={() => { drag.current = null; setDragging(false); }}
      style={{ '--snake-glow': glow } as CSSProperties}
    >
      <Snake3DErrorBoundary onError={() => setFailed(true)}>
        <Scene
          palette={{ ...palette, highlight, glow }}
          pattern={pattern}
          level={level}
          head={look?.head ?? null}
          body={look?.body ?? null}
          tail={look?.tail ?? null}
          spin={spin}
          onContextLost={() => setFailed(true)}
          onSlow={() => setFailed(true)}
        />
      </Snake3DErrorBoundary>
      <span className="snake-3d-badge" aria-hidden="true">3D</span>
      <span className="snake-3d-hint" aria-hidden="true">{dragging ? '正在转圈…' : '拖一拖，转个圈'}</span>
    </div>
  );
}
