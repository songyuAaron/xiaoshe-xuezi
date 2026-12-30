import { useRef, type CSSProperties, type PointerEvent } from 'react';
import {
  BOARD_COLS,
  BOARD_ROWS,
  type Cell,
  type GameState,
} from '../lib/game';
import type { Direction, PlanItem } from '../types';
import {
  getCostume,
  getSnakeAccessory,
  getSnakeColor,
  getSnakePalette,
  type CostumeSlot,
  type GrowthView,
  type SnakeWardrobeEquipped,
} from '../../shared/growth';

const HEAD_ROTATION: Record<Direction, number> = { right: 0, down: 90, left: 180, up: -90 };

function SnakeHeadArt({
  direction,
  stageIndex,
  palette,
  equipped,
}: {
  direction: Direction;
  stageIndex: number;
  palette: ReturnType<typeof getSnakePalette>;
  equipped: Partial<Record<CostumeSlot, string | null>>;
}) {
  const hatEquipped = Boolean(equipped.hat);
  const faceEquipped = Boolean(equipped.face);
  return (
    <svg
      viewBox="0 0 112 108"
      className="snake-head-art"
      style={{ transform: `rotate(${HEAD_ROTATION[direction]}deg)` }}
      aria-hidden="true"
    >
      <path
        className="snake-tongue"
        d="M89 59c9 0 10 1 19 1m-7 0-4 5m4-5 4 5"
        fill="none"
        stroke="#f07d90"
        strokeWidth="4"
        strokeLinecap="round"
      />
      {stageIndex >= 4 && (
        <g className="snake-dragon-horns">
          <path d="M19 36C6 28 4 14 12 6c9 6 15 14 18 24Z" fill={palette.accent} stroke={palette.outline} strokeWidth="4" strokeLinejoin="round" />
          <path d="M84 34c12-9 18-21 15-30-10 4-18 12-23 23Z" fill={palette.accent} stroke={palette.outline} strokeWidth="4" strokeLinejoin="round" />
        </g>
      )}
      {stageIndex >= 1 && !hatEquipped && (
        <g className="snake-stage-flowers" aria-hidden="true">
          <text x="20" y="26" fontSize="19">🌸</text>
          <text x="45" y="15" fontSize="20">🌼</text>
          <text x="72" y="24" fontSize="18">🌸</text>
        </g>
      )}
      <path d="M16 27c7-9 16-7 17-1 5-8 17-8 20 2" fill="none" stroke={palette.outline} strokeWidth="5" strokeLinecap="round" />
      <ellipse cx="50" cy="55" rx="44" ry="39" fill={palette.body} stroke={palette.outline} strokeWidth="6" />
      <ellipse cx="42" cy="32" rx="21" ry="13" fill={palette.light} opacity=".78" />
      <circle cx="36" cy="50" r="12" fill="#fffdf5" />
      <circle cx="64" cy="49" r="12" fill="#fffdf5" />
      <g className="snake-head-eyes">
        <circle cx="39" cy="52" r="5.4" fill="#443a32" />
        <circle cx="67" cy="51" r="5.4" fill="#443a32" />
        <circle cx="40.7" cy="50" r="1.9" fill="#fff" />
        <circle cx="68.7" cy="49" r="1.9" fill="#fff" />
      </g>
      <ellipse cx="24" cy="66" rx="10" ry="6" fill="#ffb5b3" opacity=".72" />
      <ellipse cx="78" cy="65" rx="10" ry="6" fill="#ffb5b3" opacity=".72" />
      <path d="M44 66c4 6 11 6 15 0" fill="none" stroke="#4a5f4a" strokeWidth="3.1" strokeLinecap="round" />
      {stageIndex >= 2 && !faceEquipped && (
        <g className="snake-round-glasses" fill="rgba(255,255,255,.12)" stroke={palette.outline} strokeWidth="3.4">
          <circle cx="36" cy="50" r="15" />
          <circle cx="64" cy="49" r="15" />
          <path d="M51 50c1-5 5-5 4 0M21 49l-8-4M79 48l7-4" fill="none" />
        </g>
      )}
      {equipped.face === 'heart-glasses' && (
        <g className="snake-heart-glasses" fill="rgba(255,255,255,.1)" stroke="#e986a0" strokeWidth="3.6">
          <circle cx="36" cy="50" r="15" />
          <circle cx="64" cy="49" r="15" />
          <path d="M51 50c1-5 5-5 4 0M21 49l-8-4M79 48l7-4" fill="none" />
        </g>
      )}
      {stageIndex >= 4 && (
        <g fill="none" stroke={palette.outline} strokeWidth="3" strokeLinecap="round" opacity=".8">
          <path d="M88 64c8-3 14-2 19 2M88 71c8 1 13 4 17 8" />
        </g>
      )}
      {stageIndex >= 3 && (
        <g fill={palette.accent}>
          <text x="80" y="20" fontSize="14">✦</text>
          <text x="6" y="46" fontSize="11">✧</text>
        </g>
      )}
    </svg>
  );
}

function SmallNest() {
  return (
    <div className="scene-nest" title="小蛇的小窝" aria-label="小蛇的小窝">
      <svg viewBox="0 0 112 90" aria-hidden="true">
        <ellipse cx="56" cy="66" rx="49" ry="17" fill="#b78055" />
        <ellipse cx="56" cy="57" rx="43" ry="18" fill="#edc594" />
        <path d="M17 55c12 9 25 12 39 12 15 0 29-4 40-12M24 70c10 6 21 8 32 8 13 0 25-3 35-9" fill="none" stroke="#b98358" strokeWidth="3" strokeLinecap="round" opacity=".6" />
        <path d="M46 50c-6-14 8-24 20-19 11 5 16 17 8 25-5 5-14 2-13-5 1-6 9-7 13-2" fill="none" stroke="#79c88e" strokeWidth="10" strokeLinecap="round" />
        <circle cx="71" cy="37" r="2.1" fill="#443a32" />
        <circle cx="79" cy="37" r="2.1" fill="#443a32" />
        <ellipse cx="68" cy="43" rx="4" ry="2.4" fill="#ffb5b3" opacity=".8" />
        <text x="89" y="25" fontFamily="PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif" fontSize="17" fontWeight="600" fill="#6ba884">z</text>
      </svg>
      <span>小窝</span>
    </div>
  );
}

interface SnakeBoardProps {
  state: GameState;
  activeItem: PlanItem | null;
  growth: GrowthView;
  equipped: Partial<Record<CostumeSlot, string | null>>;
  appearance?: SnakeWardrobeEquipped | null;
  level?: number;
  isRainbow: boolean;
  burstKey: number;
  onStart: () => void;
  onSteer: (direction: Direction) => void;
}

export function SnakeBoard({
  state,
  activeItem,
  growth,
  equipped,
  appearance = null,
  level = 1,
  isRainbow,
  burstKey,
  onStart,
  onSteer,
}: SnakeBoardProps) {
  const dragRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const stageIndex = growth.stageIndex;
  const useV3 = Boolean(appearance);
  const snakeColor = appearance ? getSnakeColor(appearance.color) : undefined;
  const palette = snakeColor ? snakeColor.palette : getSnakePalette(stageIndex, equipped.color ?? null);
  const hat = !useV3 && equipped.hat ? getCostume(equipped.hat) : undefined;
  const neck = !useV3 && equipped.neck ? getCostume(equipped.neck) : undefined;
  const back = !useV3 && equipped.back ? getCostume(equipped.back) : undefined;
  const head = useV3 && appearance?.head ? getSnakeAccessory(appearance.head) : undefined;
  const bodyDecor = useV3 && appearance?.body ? getSnakeAccessory(appearance.body) : undefined;
  const tailDecor = useV3 && appearance?.tail ? getSnakeAccessory(appearance.tail) : undefined;
  const equippedNames = [...Object.values(appearance ?? {}), ...Object.values(equipped)].filter(Boolean).join(',');
  const cells: Cell[] = [];
  for (let y = 0; y < BOARD_ROWS; y += 1) {
    for (let x = 0; x < BOARD_COLS; x += 1) cells.push({ x, y });
  }
  const itemsVisible = !state.modalItem && (state.phase === 'ready' || state.phase === 'moving');

  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    dragRef.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
  };

  const pointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    dragRef.current = null;
    if (!start || start.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
    if (Math.abs(dx) >= Math.abs(dy)) onSteer(dx > 0 ? 'right' : 'left');
    else onSteer(dy > 0 ? 'down' : 'up');
  };

  return (
    <div className="board-scene">
      <span className="scene-flower scene-flower--one" aria-hidden="true">🌼</span>
      <span className="scene-flower scene-flower--two" aria-hidden="true">🌷</span>
      <span className="scene-flower scene-flower--three" aria-hidden="true">🍀</span>
      <div
        className={`board board--stage-${stageIndex} ${isRainbow ? 'board--rainbow' : ''}`}
        role="application"
        aria-label="小蛇的草地棋盘。用方向键、WASD、方向按钮或滑动来控制小蛇。"
        data-testid="snake-board"
        data-stage={stageIndex}
        data-level={level}
        data-equipped={equippedNames}
        data-look-color={appearance?.color ?? ''}
        data-look-head={appearance?.head ?? ''}
        data-look-body={appearance?.body ?? ''}
        data-look-tail={appearance?.tail ?? ''}
        style={
          {
            '--snake-light': palette.light,
            '--snake-body': palette.body,
            '--snake-dark': palette.dark,
            '--snake-outline': palette.outline,
            '--snake-belly': palette.belly,
            '--snake-accent': palette.accent,
          } as CSSProperties
        }
        onPointerDown={pointerDown}
        onPointerUp={pointerUp}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
      >
        <div className="board__cells" aria-hidden="true">
          {cells.map((cell) => (
            <span
              key={`${cell.x},${cell.y}`}
              className={`board__cell ${(cell.x + cell.y) % 2 === 0 ? '' : 'board__cell--alt'}`}
            />
          ))}
        </div>
        <div className="board__items">
          {state.snake.map((segment, index) => {
            const showBack = index === 1 && back;
            return (
              <div
                key={`${segment.x},${segment.y},${index}`}
                className={`snake-part ${index === 0 ? 'snake-part--head' : 'snake-part--body'} ${
                  index === state.snake.length - 1 ? 'snake-part--tail' : ''
                }`}
                style={{ gridColumn: segment.x + 1, gridRow: segment.y + 1 }}
                data-testid={index === 0 ? 'snake-head' : undefined}
                data-cell={`${segment.x},${segment.y}`}
                data-head={index === 0 ? `${segment.x},${segment.y}` : undefined}
              >
                {index === 0 ? (
                  <>
                    <SnakeHeadArt
                      direction={state.direction}
                      stageIndex={stageIndex}
                      palette={palette}
                      equipped={equipped}
                    />
                    {hat && (
                      <span className="snake-costume snake-costume--hat" aria-hidden="true">
                        {hat.emoji}
                      </span>
                    )}
                    {neck && (
                      <span className="snake-costume snake-costume--neck" aria-hidden="true">
                        {neck.emoji}
                      </span>
                    )}
                    {head && (
                      <span className="snake-v3-costume snake-v3-costume--head" data-accessory-id={head.id} aria-hidden="true">
                        {head.emoji}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="snake-part__spot" aria-hidden="true" />
                    {showBack && (
                      <span className="snake-costume snake-costume--back" aria-hidden="true">
                        {back.emoji}
                      </span>
                    )}
                    {bodyDecor && index === 1 && (
                      <span className="snake-v3-costume snake-v3-costume--body" data-accessory-id={bodyDecor.id} aria-hidden="true">
                        {bodyDecor.emoji}
                      </span>
                    )}
                    {tailDecor && index === state.snake.length - 1 && (
                      <span className="snake-v3-costume snake-v3-costume--tail" data-accessory-id={tailDecor.id} aria-hidden="true">
                        {tailDecor.emoji}
                      </span>
                    )}
                  </>
                )}
              </div>
            );
          })}
          {itemsVisible && state.fruit && (
            <div
              key={`fruit-${state.fruit.x},${state.fruit.y}-${activeItem?.knowledgeId ?? ''}`}
              className={`board__fruit ${activeItem?.mode === 'review' ? 'board__fruit--review' : ''} ${
                isRainbow ? 'board__fruit--rainbow' : ''
              }`}
              style={{ gridColumn: state.fruit.x + 1, gridRow: state.fruit.y + 1 }}
              data-testid="fruit"
              data-cell={`${state.fruit.x},${state.fruit.y}`}
              data-kind={activeItem?.mode ?? 'new'}
              data-rainbow={isRainbow ? 'true' : 'false'}
            >
              <span className="fruit-glow" aria-hidden="true" />
              <span className="fruit-sparkle fruit-sparkle--one" aria-hidden="true">✦</span>
              <span className="fruit-sparkle fruit-sparkle--two" aria-hidden="true">✧</span>
              <span className="fruit-emoji" aria-hidden="true">
                {activeItem?.knowledge.emoji ?? '🍓'}
              </span>
              {isRainbow && (
                <span className="fruit-rainbow-badge" aria-hidden="true">🌈</span>
              )}
            </div>
          )}
        </div>
        {burstKey > 0 && (
          <div className="board-burst" key={`burst-${burstKey}`} aria-hidden="true">
            {Array.from({ length: 11 }, (_, index) => (
              <i key={index} style={{ '--i': index } as CSSProperties} />
            ))}
          </div>
        )}

        {!state.started && state.phase === 'ready' && (
          <div className="board-ready" data-testid="board-ready">
            <div className="board-ready__snake" aria-hidden="true">🐍</div>
            <div>
              <strong>小蛇在等你带它出发</strong>
              <p>按方向键、点方向按钮，或滑动屏幕</p>
            </div>
            <button
              type="button"
              className="btn btn--primary btn--start"
              onClick={(event) => {
                event.stopPropagation();
                onStart();
              }}
              data-testid="start-snake"
            >
              带小蛇出发
              <span aria-hidden="true">→</span>
            </button>
          </div>
        )}
        {state.started && state.phase === 'moving' && !state.auto && !state.modalItem && (
          <div className="board-paused" role="status" data-testid="board-paused">
            <span aria-hidden="true">🌿</span> 小蛇停下来啦，点方向按钮换个方向继续走
          </div>
        )}
      </div>
      <SmallNest />
    </div>
  );
}
