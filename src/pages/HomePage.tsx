import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { claimDailyLogin, getOverview } from '../api';
import type { Overview, Student } from '../types';
import { Brand } from '../components/Brand';
import { SoundToggle } from '../components/SoundToggle';
import { VoiceToggle } from '../components/VoiceToggle';
import { GuideBanner } from '../components/GuideBanner';
import { GrowthHeroSnake } from '../components/GrowthHeroSnake';
import {
  DailyGoalMeter,
  HomeNestScene,
  SevenDayStickerCalendar,
} from '../components/GrowthWidgets';
import { ErrorScene, LoadingScene } from '../components/PageStates';
import { AvatarFace } from '../components/StudentAvatar';
import { Link, useNavigate } from '../lib/router';
import { playSound } from '../lib/audio';
import { LOGIN_SURPRISES, STAGES, getGrowthView, getSnakeColor, getSnakeLevelView } from '../../shared/growth';

function ArrowDoodle() {
  return (
    <svg viewBox="0 0 48 24" width="48" height="24" aria-hidden="true" className="arrow-doodle">
      <path d="M3 12c11-7 24-8 39-1M34 4c3 3 6 5 9 8-4 2-7 4-9 8" fill="none" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function KidCard({
  student,
  selected,
  onSelect,
}: {
  student: Student;
  selected: boolean;
  onSelect: () => void;
}) {
  const summary = student.summary;
  const allDone = (summary?.total ?? 0) === 0 && student.mastery.learned > 0;
  return (
    <button
      type="button"
      className={`kid-card ${selected ? 'is-selected' : ''}`}
      style={{ '--kid-color': student.color } as CSSProperties}
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`选择${student.name}${selected ? '，已选择' : ''}`}
      data-testid={`student-${student.id}`}
    >
      <span className="kid-card__tick" aria-hidden="true">✓</span>
      <span className="kid-card__avatar" aria-hidden="true">
        <AvatarFace student={student} />
        <i className="kid-card__spark kid-card__spark--one">✦</i>
        <i className="kid-card__spark kid-card__spark--two">·</i>
      </span>
      <span className="kid-card__body">
        <span className="kid-card__top">
          <strong>{student.name}</strong>
          <small>{student.tagline || '今天也要开心识字呀'}</small>
        </span>
        <span className="kid-card__chips">
          {allDone ? (
            <span className="mini-chip mini-chip--done">今天已吃饱 🎉</span>
          ) : (
            <>
              <span className="mini-chip mini-chip--new">新学 {summary?.new ?? 0}</span>
              <span className="mini-chip mini-chip--review">复习 {summary?.review ?? 0}</span>
            </>
          )}
          <span className="mini-chip mini-chip--strawberries">🍓 {student.rewards?.strawberries ?? 0}</span>
        </span>
        <span className="kid-card__mastery">
          <span className="kid-card__mastery-label">
            已认识 <b>{student.mastery.learned}</b> / {student.mastery.total} 个词
          </span>
          <span className="kid-card__bar" aria-hidden="true">
            <i style={{ width: `${Math.max(student.mastery.percent, student.mastery.learned ? 4 : 0)}%` }} />
          </span>
        </span>
      </span>
    </button>
  );
}

export function HomePage() {
  const navigate = useNavigate();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [patTick, setPatTick] = useState(0);
  const [patting, setPatting] = useState(false);
  const [interacted, setInteracted] = useState(false);
  const patTimer = useRef<number | null>(null);
  const loginAttempted = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await getOverview();
      setOverview(data);
      setSelectedId((current) => {
        if (current && data.students.some((student) => student.id === current)) return current;
        return data.students[0]?.id ?? null;
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '首页加载失败了');
    }
  }, []);

  useEffect(() => {
    document.title = '小蛇学字 · 每天吃几个知识果';
    void load();
  }, [load]);

  useEffect(
    () => () => {
      if (patTimer.current !== null) window.clearTimeout(patTimer.current);
      mountedRef.current = false;
    },
    [],
  );

  // 每日登录小惊喜：选中孩子后自动领取一次，固定轮转、当天幂等。
  useEffect(() => {
    if (!overview || !selectedId) return;
    const key = `${overview.dayKey}:${selectedId}`;
    if (loginAttempted.current.has(key)) return;
    loginAttempted.current.add(key);
    claimDailyLogin(selectedId)
      .then((result) => {
        if (!mountedRef.current) return;
        setOverview((current) => {
          if (!current) return current;
          return {
            ...current,
            students: current.students.map((student) =>
              student.id === selectedId ? { ...student, rewards: result.rewards } : student,
            ),
          };
        });
      })
      .catch(() => {
        loginAttempted.current.delete(key);
        // 小惊喜是锦上添花，领取失败不打断首页。
      });
  }, [overview?.dayKey, selectedId]);

  if (error) return <ErrorScene message={error} onRetry={() => void load()} />;
  if (!overview) return <LoadingScene label="小蛇正在把知识果摆上草地…" />;

  const selected = overview.students.find((student) => student.id === selectedId) ?? null;
  const summary = selected?.summary;
  const rewardSettings = overview.settings.rewards;
  const growth = selected
    ? getGrowthView(selected.rewards, selected.mastery.learned, rewardSettings)
    : null;
  const snakeLevel = selected
    ? getSnakeLevelView(selected.rewards.strawberries ?? 0, rewardSettings.snakeLevels)
    : null;
  const snakeColor = selected ? getSnakeColor(selected.rewards.snakeWardrobe?.equipped?.color) : undefined;
  const snakeLookNames = selected
    ? Object.values(selected.rewards.snakeWardrobe?.equipped ?? {}).filter(Boolean).join(',')
    : '';
  const surprise = selected?.rewards?.daily?.loginSurpriseId
    ? LOGIN_SURPRISES.find((item) => item.id === selected.rewards.daily.loginSurpriseId) ?? null
    : null;
  const selectedSurpriseReady = Boolean(selected?.rewards?.daily?.loginSeen && surprise);

  const start = () => {
    if (!selected) return;
    playSound('click');
    navigate(`/play?student=${encodeURIComponent(selected.id)}`);
  };

  const openGame = (path: '/memory' | '/listen') => {
    if (!selected) return;
    playSound('click');
    navigate(`${path}?student=${encodeURIComponent(selected.id)}`);
  };

  const pat = () => {
    if (!selected) return;
    playSound('pop');
    setPatTick((tick) => tick + 1);
    setPatting(true);
    if (patTimer.current !== null) window.clearTimeout(patTimer.current);
    patTimer.current = window.setTimeout(() => setPatting(false), 1000);
  };

  const unlockedHomeItems = growth
    ? STAGES.slice(1, growth.stageIndex + 1).flatMap((stage) => stage.homeUnlocks)
    : [];

  return (
    <div
      className="home-page"
      onPointerDownCapture={() => setInteracted(true)}
      onClickCapture={() => setInteracted(true)}
    >
      <div className="home-sky" aria-hidden="true">
        <span className="sky-blob sky-blob--one" />
        <span className="sky-blob sky-blob--two" />
        <span className="sky-dot sky-dot--one" />
        <span className="sky-dot sky-dot--two" />
        <span className="sky-dot sky-dot--three" />
      </div>

      <header className="home-header">
        <Brand />
        <div className="home-header__right">
          <span className="day-chip">
            <span aria-hidden="true">🌤️</span> 今天的草地暖洋洋
          </span>
          <SoundToggle />
          <VoiceToggle />
        </div>
      </header>

      <main className="home-main">
        <GuideBanner
          guideKey={interacted && selected ? 'home:start' : 'home:pick'}
          text={
            !selected
              ? '请老师先到后台添加一位小朋友吧'
              : interacted
                ? '点开始今天的学习，小蛇要去吃知识果啦'
                : '点一点小朋友的头像，选一选今天和谁一起学吧'
          }
          className="guide-banner--home"
        />
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero__copy">
            <p className="eyebrow hero__eyebrow">
              <span className="eyebrow__sprout" aria-hidden="true">🌱</span>
              给幼儿园小朋友的识字小游戏
            </p>
            <h1 id="hero-title" className="hero__title">
              <span>小蛇</span>
              <span className="hero__title-accent">学字</span>
              <i aria-hidden="true">·</i>
            </h1>
            <p className="hero__lead">
              每天认几个新字、学几个单词，
              <br />
              小蛇就吃得饱饱的！
            </p>

            {selected && snakeLevel && (
              <div className="strawberry-hero" data-testid="strawberry-hero">
                <span className="strawberry-hero__berry" aria-hidden="true">🍓</span>
                <div className="strawberry-hero__count">
                  <small>草莓积分</small>
                  <strong data-testid="home-strawberries">{selected.rewards.strawberries ?? 0}</strong>
                  <span data-testid="home-daily-strawberries">今日 +{selected.rewards.dailyStrawberries ?? 0}</span>
                </div>
                <div className="strawberry-hero__level">
                  <div className="strawberry-hero__level-head">
                    <b data-testid="snake-level">小蛇 Lv.{snakeLevel.level}</b>
                    <span data-testid="snake-progress">
                      {snakeLevel.maxed
                        ? `草莓 ${selected.rewards.strawberries ?? 0} · 已经满级啦`
                        : `草莓 ${selected.rewards.strawberries ?? 0}/${snakeLevel.nextThreshold} · 再吃 ${snakeLevel.remaining} 颗升级`}
                    </span>
                  </div>
                  <div className="snake-level-track" aria-hidden="true">
                    <i style={{ width: `${Math.max(3, snakeLevel.progressPercent)}%` }} />
                  </div>
                </div>
                <Link to={`/dressup?student=${encodeURIComponent(selected.id)}`} className="strawberry-hero__link" data-testid="open-wardrobe">
                  <span aria-hidden="true">👗</span> 小蛇衣橱
                </Link>
              </div>
            )}
            <div className="hero__features" aria-label="学习方式">
              <span><i aria-hidden="true">👂</i> 听一听</span>
              <span><i aria-hidden="true">🗣️</i> 读一读</span>
              <span><i aria-hidden="true">👉</i> 选一选</span>
            </div>

            <div className="launch-card">
              {selected ? (
                <>
                  <div className="launch-card__who">
                    <span
                      className="launch-card__avatar"
                      style={{ background: selected.color }}
                      aria-hidden="true"
                    >
                      <AvatarFace student={selected} />
                    </span>
                    <span>
                      <span className="launch-card__hello">准备好啦，和 <strong>{selected.name}</strong> 一起</span>
                      <span className="launch-card__task">
                        今日任务
                        <b className="task-dot task-dot--new">新学 {summary?.new ?? 0}</b>
                        <b className="task-dot task-dot--review">复习 {summary?.review ?? 0}</b>
                        {growth && (
                          <b className="task-dot task-dot--stage">
                            {growth.stage.emoji} {growth.stage.name}
                          </b>
                        )}
                      </span>
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn--primary btn--hero"
                    onClick={start}
                    data-testid="start-learning"
                  >
                    <span>开始今天的学习</span>
                    <ArrowDoodle />
                  </button>
                  <p className="launch-card__note">
                    {summary?.total === 0
                      ? '今天已经吃饱啦，点进去看看可以复习什么吧。'
                      : '慢慢来，没有倒计时，也没有排名。'}
                  </p>
                </>
              ) : (
                <div className="launch-card__empty">
                  <strong>还没有小朋友的档案</strong>
                  <p>请老师先到后台添加一位小朋友。</p>
                  <Link to="/admin" className="btn btn--soft">去老师后台</Link>
                </div>
              )}
            </div>
          </div>

          <div className="hero__art" aria-label="小蛇插画">
            <div className="hero__art-blob" aria-hidden="true" />
            <div className="hero__art-sticker hero__art-sticker--top" aria-hidden="true">
              <span>🍓</span>
              <span>今天也要<br /><b>吃饱饱</b></span>
            </div>
            <div className="hero__art-sticker hero__art-sticker--bottom" aria-hidden="true">
              <span className="hero__art-sticker-emoji">💛</span>
              <span>一天一点点<br />就很棒</span>
            </div>
            <div className="hero__art-doodle hero__art-doodle--one" aria-hidden="true">✿</div>
            <div className="hero__art-doodle hero__art-doodle--two" aria-hidden="true">✦</div>
            <button
              type="button"
              className={`hero__snake-button ${patting ? 'is-petted' : ''}`}
              onClick={pat}
              aria-label="摸摸小蛇的头"
              data-testid="pat-snake"
              data-stage={growth?.stageIndex ?? 0}
              data-snake-level={snakeLevel?.level ?? 1}
              data-look-color={snakeColor?.id ?? ''}
              data-equipped={snakeLookNames}
            >
              <GrowthHeroSnake
                stageIndex={growth?.stageIndex ?? 0}
                equipped={selected?.rewards?.equipped}
                look={selected?.rewards.snakeWardrobe?.equipped}
                level={snakeLevel?.level ?? 1}
              />
              {patting && (
                <span className="snake-pat-hearts" key={patTick} aria-hidden="true">
                  <i>💚</i><i>💛</i><i>💗</i>
                </span>
              )}
            </button>
            <span className="hero__pat-hint" aria-hidden="true">👆 摸摸小蛇的头</span>
          </div>
        </section>

        <section className="kids-section" aria-labelledby="kids-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">今天和谁一起？</p>
              <h2 id="kids-title">选一位小朋友</h2>
            </div>
            <p className="section-heading__hint">
              <span aria-hidden="true">☝️</span> 点一点头像，任务和成长都会跟着变哦
            </p>
          </div>
          {overview.students.length > 0 ? (
            <div className="kid-grid">
              {overview.students.map((student) => (
                <KidCard
                  key={student.id}
                  student={student}
                  selected={student.id === selectedId}
                  onSelect={() => {
                    if (student.id !== selectedId) playSound('pop');
                    setSelectedId(student.id);
                  }}
                />
              ))}
            </div>
          ) : (
            <div className="no-kids">
              <span aria-hidden="true">🪹</span>
              <p>草地上的小窝还空着呢，请老师去后台添加小朋友。</p>
              <Link to="/admin" className="btn btn--soft">去老师后台</Link>
            </div>
          )}
        </section>

        {selected && growth && (
          <section className="pet-section" aria-label="小蛇成长与今天的小目标">
            <article
              className="journey-card"
              data-testid="growth-card"
              data-stage={growth.stageIndex}
            >
              <div className="journey-card__top">
                <div>
                  <p className="eyebrow">小蛇成长记</p>
                  <span className="stage-pill">
                    <span aria-hidden="true">{growth.stage.emoji}</span>
                    <span data-testid="home-stage-name">{growth.stage.name}</span>
                  </span>
                </div>
                <button type="button" className="journey-card__pat" onClick={pat} aria-label="摸摸小蛇的头">
                  <span aria-hidden="true">🤚</span> 摸摸头
                </button>
              </div>
              <p className="journey-card__tagline">{growth.stage.tagline}</p>
              <div className="growth-meter" data-testid="growth-meter">
                <div className="growth-meter__head">
                  <span>
                    {growth.maxed
                      ? '已经是最高阶段的知识小龙啦！'
                      : `再认识 ${growth.remaining} 个新朋友就长大`}
                  </span>
                  <b>
                    {growth.maxed ? 'MAX' : `${growth.masteredCount} / ${growth.nextThreshold}`}
                  </b>
                </div>
                <div className="growth-meter__track" aria-hidden="true">
                  <i
                    style={{
                      width: `${growth.maxed ? 100 : Math.max(4, Math.min(100, growth.progressPercent))}%`,
                    }}
                  />
                </div>
              </div>
              <div className="journey-stats">
                <span className="journey-stat journey-stat--berry"><small>🍓 草莓积分</small><b>{selected.rewards.strawberries}<i> 颗</i></b></span>
                <span className="journey-stat"><small>⭐ 旧星星</small><b data-testid="home-stars">{selected.rewards.stars}</b></span>
                <span className="journey-stat"><small>🔥 连续</small><b data-testid="home-streak">{selected.rewards.daily.streakDays}<i>天</i></b></span>
                <span className="journey-stat"><small>📒 贴纸</small><b>{selected.rewards.stickers.length}<i> 张</i></b></span>
              </div>
              <div className="journey-links">
                <Link to={`/collection?student=${encodeURIComponent(selected.id)}`} className="journey-link" data-testid="open-collection">
                  <span aria-hidden="true">📒</span> 知识果图鉴
                </Link>
                <Link to={`/dressup?student=${encodeURIComponent(selected.id)}`} className="journey-link" data-testid="open-dressup">
                  <span aria-hidden="true">👗</span> 小蛇衣橱
                </Link>
              </div>
            </article>

            <article className="nest-card" data-stage={growth.stageIndex}>
              <div className="nest-card__head">
                <div>
                  <p className="eyebrow">小窝也在慢慢长大</p>
                  <h2>小蛇的小窝</h2>
                </div>
                <span className="nest-card__count">
                  {unlockedHomeItems.length} 件新东西
                </span>
              </div>
              <HomeNestScene stageIndex={growth.stageIndex} />
              <p className="nest-card__note">
                {unlockedHomeItems.length > 0
                  ? `你们一起长出了：${unlockedHomeItems.map((item) => `${item.emoji}${item.name}`).join('、')}`
                  : '现在是软软的小窝，等你认识更多新朋友就会长出新东西。'}
              </p>
            </article>

            <article className="daily-card">
              <div className="daily-card__head">
                <p className="eyebrow">今天的小足迹</p>
                <span className="daily-card__today">{overview.dayKey}</span>
              </div>
              <DailyGoalMeter daily={selected.rewards.daily} goal={rewardSettings.dailyGoal} />
              <div className="seven-head">
                <h3>7 天贴纸历</h3>
                <small>不用连续，攒满 7 颗就会有一份小礼物</small>
              </div>
              <SevenDayStickerCalendar daily={selected.rewards.daily} />
              <div
                className={`daily-surprise ${selectedSurpriseReady ? 'is-ready' : ''}`}
                data-testid="daily-surprise"
                data-claimed={selectedSurpriseReady ? 'true' : 'false'}
              >
                <span className="daily-surprise__emoji" aria-hidden="true">
                  {surprise?.emoji ?? '🎁'}
                </span>
                <span className="daily-surprise__copy">
                  <strong>
                    {surprise ? `今日小惊喜 · ${surprise.name}` : '今日小惊喜正在赶来…'}
                  </strong>
                  <small>
                    {surprise
                      ? `${surprise.note} · 固定轮转 +${rewardSettings.starRules.login}⭐`
                      : '每天都是固定的小惊喜，不是抽奖哦'}
                  </small>
                </span>
              </div>
            </article>
          </section>
        )}

        <section className="play-modes-section" aria-labelledby="play-modes-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">今天玩什么？</p>
              <h2 id="play-modes-title">四种玩法，吃同一份今日菜单</h2>
            </div>
            <p className="section-heading__hint">
              <span aria-hidden="true">🍽️</span> 新学、复习都会记进小蛇的成长
            </p>
          </div>
          <div className="mode-grid">
            <button
              type="button"
              className="mode-card mode-card--snake"
              onClick={start}
              disabled={!selected}
              data-testid="open-snake"
            >
              <span className="mode-card__sticker" aria-hidden="true">🐍</span>
              <span className="mode-card__copy">
                <small>经典</small>
                <strong>小蛇吃知识果</strong>
                <span>彩虹果、小蜜蜂提示、连对彩带，还有一路长大的小蛇。</span>
              </span>
              <span className="mode-card__go" aria-hidden="true">出发 <i>→</i></span>
            </button>
            <button
              type="button"
              className="mode-card mode-card--memory"
              onClick={() => openGame('/memory')}
              disabled={!selected}
              data-testid="open-memory"
            >
              <span className="mode-card__sticker" aria-hidden="true">🃏</span>
              <span className="mode-card__copy">
                <small>3–4 对</small>
                <strong>记忆翻翻乐</strong>
                <span>翻开卡片，把词语和它的意思 / 图片配成一对，配错也没关系。</span>
              </span>
              <span className="mode-card__go" aria-hidden="true">翻一翻 <i>→</i></span>
            </button>
            <button
              type="button"
              className="mode-card mode-card--listen"
              onClick={() => openGame('/listen')}
              disabled={!selected}
              data-testid="open-listen"
            >
              <span className="mode-card__sticker" aria-hidden="true">🍓</span>
              <span className="mode-card__copy">
                <small>听一听</small>
                <strong>听音摘果</strong>
                <span>听小蛇读一读，从四颗果子里摘走读对的那一颗。</span>
              </span>
              <span className="mode-card__go" aria-hidden="true">听一听 <i>→</i></span>
            </button>
            <button
              type="button"
              className="mode-card mode-card--challenge"
              onClick={() => {
                if (!selected) return;
                playSound('click');
                navigate(`/challenge?student=${encodeURIComponent(selected.id)}`);
              }}
              disabled={!selected}
              data-testid="open-challenge"
            >
              <span className="mode-card__sticker" aria-hidden="true">🏔️</span>
              <span className="mode-card__copy">
                <small>新冒险</small>
                <strong>小蛇闯关</strong>
                <span>带着自己搭配的小蛇出发，六关主题冒险，把学过的知识果变成草莓能量。</span>
              </span>
              <span className="mode-card__go" aria-hidden="true">去探险 <i>→</i></span>
            </button>
          </div>
        </section>

        <section className="how-section" aria-label="怎么玩">
          <div className="how-card">
            <span className="how-card__step">1</span>
            <span className="how-card__emoji" aria-hidden="true">🍓</span>
            <span><strong>找知识果</strong><small>听一听，读一读</small></span>
          </div>
          <span className="how-link" aria-hidden="true">···</span>
          <div className="how-card">
            <span className="how-card__step">2</span>
            <span className="how-card__emoji" aria-hidden="true">👉</span>
            <span><strong>四选一</strong><small>选对了，啊呜吃掉</small></span>
          </div>
          <span className="how-link" aria-hidden="true">···</span>
          <div className="how-card">
            <span className="how-card__step">3</span>
            <span className="how-card__emoji" aria-hidden="true">🌙</span>
            <span><strong>回窝睡大觉</strong><small>每天长大一点点</small></span>
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <p>
          <span aria-hidden="true">🌿</span> 小蛇说：不着急，慢慢来，就是最棒的节奏。
        </p>
        <Link to="/admin" className="teacher-link" aria-label="进入老师后台">
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
            <path d="M4 5.5h16v11H4zM8 20h8M12 16.5V20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          老师后台
        </Link>
      </footer>
    </div>
  );
}
