import { MotionConfig } from 'motion/react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ui.tsx';
import './index.css';
import { installImeAltGuard } from './utils/imeAltGuard';

// 日本語変換中の Alt 単独でブラウザのメニューへフォーカスが移り、未確定の文字が消えるのを防ぐ(アプリ全体の1か所)
installImeAltGuard();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </ErrorBoundary>
);
