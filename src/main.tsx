import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { installGlobalCrashReporter } from './lib/reportCrash';
import { initI18n } from './i18n';
import { useSettingsStore } from './stores/settingsStore';
import './styles/globals.css';

// root 之外的同步异常 / 未处理的 Promise 也要留痕（ErrorBoundary 只能兜渲染期）
installGlobalCrashReporter();

async function bootstrap() {
  // 按持久化语言偏好动态加载对应语言 JSON 后再挂载应用，避免首屏语言闪烁
  await initI18n(useSettingsStore.getState().language);

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void bootstrap();
