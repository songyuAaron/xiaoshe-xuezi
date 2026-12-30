import { useEffect } from 'react';
import { Brand } from './components/Brand';
import { GrowthCelebrationHost } from './components/GrowthCelebration';
import { Link, RouterProvider, useRouter } from './lib/router';
import { AdminPage } from './pages/AdminPage';
import { CollectionPage } from './pages/CollectionPage';
import { ChallengePage } from './pages/ChallengePage';
import { DressupPage } from './pages/DressupPage';
import { HomePage } from './pages/HomePage';
import { ListenPage } from './pages/ListenPage';
import { MemoryPage } from './pages/MemoryPage';
import { PlayPage } from './pages/PlayPage';
import { installUiClickSounds } from './lib/audio';
import { installVoiceGuideUnlock } from './lib/voiceGuide';
import { installSpeechAudioGestureUnlock } from './lib/speech';

function NotFoundPage() {
  return (
    <div className="not-found-page">
      <Brand />
      <div className="not-found-card">
        <div className="not-found-card__emoji" aria-hidden="true">🐍💭</div>
        <h1>小蛇绕到了一条没走过的小路</h1>
        <p>这里没有知识果。我们回草地上去吧！</p>
        <Link to="/" className="btn btn--primary">回首页</Link>
      </div>
    </div>
  );
}

function Routes() {
  const { pathname } = useRouter();
  if (pathname === '/') return <HomePage />;
  if (pathname === '/play') return <PlayPage />;
  if (pathname === '/memory') return <MemoryPage />;
  if (pathname === '/listen') return <ListenPage />;
  if (pathname === '/collection') return <CollectionPage />;
  if (pathname === '/dressup' || pathname === '/wardrobe') return <DressupPage />;
  if (pathname === '/challenge') return <ChallengePage />;
  if (pathname === '/admin') return <AdminPage />;
  return <NotFoundPage />;
}

export default function App() {
  useEffect(() => {
    const removeClickSounds = installUiClickSounds();
    const removeVoiceUnlock = installVoiceGuideUnlock();
    const removeSpeechAudioUnlock = installSpeechAudioGestureUnlock();
    return () => {
      removeClickSounds();
      removeVoiceUnlock();
      removeSpeechAudioUnlock();
    };
  }, []);
  return (
    <RouterProvider>
      <Routes />
      <GrowthCelebrationHost />
    </RouterProvider>
  );
}
