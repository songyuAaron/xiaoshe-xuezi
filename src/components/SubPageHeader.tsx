import { Brand } from './Brand';
import { SoundToggle } from './SoundToggle';
import { VoiceToggle } from './VoiceToggle';
import { Link } from '../lib/router';
import { AvatarFace } from './StudentAvatar';

export function SubPageHeader({
  title,
  subtitle,
  studentName,
  studentAvatar,
  studentAvatarImage,
  studentColor,
  stars,
  strawberries,
  backTo = '/',
  backLabel = '回首页',
}: {
  title: string;
  subtitle?: string;
  studentName?: string;
  studentAvatar?: string;
  studentAvatarImage?: string | null;
  studentColor?: string;
  stars?: number;
  strawberries?: number;
  backTo?: string;
  backLabel?: string;
}) {
  return (
    <header className="sub-header">
      <Brand compact />
      <div className="sub-header__title">
        <span className="sub-header__eyebrow">
          {studentName ? (
            <>
              <span
                className="sub-header__avatar"
                style={{ background: studentColor ?? '#ffd98a' }}
                aria-hidden="true"
              >
                <AvatarFace
                  student={{
                    avatar: studentAvatar ?? '🐍',
                    avatarImage: studentAvatarImage ?? null,
                    name: studentName,
                  }}
                />
              </span>
              {studentName} 的小天地
            </>
          ) : (
            '小蛇学字'
          )}
        </span>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="sub-header__right">
        {typeof strawberries === 'number' && (
          <span
            className="game-strawberries"
            data-testid="sub-header-strawberries"
            aria-label={`现在有 ${strawberries} 颗草莓积分`}
          >
            <span aria-hidden="true">🍓</span> {strawberries}
          </span>
        )}
        {typeof stars === 'number' && (
          <span className="game-stars" data-testid="sub-header-stars" aria-label={`现在有 ${stars} 颗星星`}>
            <span aria-hidden="true">⭐</span> {stars}
          </span>
        )}
        <VoiceToggle compact />
        <SoundToggle compact />
        <Link to={backTo} className="game-exit">{backLabel}</Link>
      </div>
    </header>
  );
}
