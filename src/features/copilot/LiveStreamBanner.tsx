/**
 * 吸顶常驻实时流连接状态条（WP-1.4）。
 *
 * 同时服务于 `SessionTimeline` 与 `CopilotTaskRunTab`：
 * - `loading`：同步中；
 * - `live`：已连接（当 `running` 为真时显示实时跳秒耗时）；
 * - `retry`：重连中（展示重试次数）；
 * - `stalled`：连接静默（一键「立即同步」）；
 * - `down`：连接断开（显示原因 + 一键「重新连接」）；
 * - `idle` / `ended`：不占版面。
 */
import React from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { cn } from '@/lib/utils';

export type StreamBannerLink = 'idle' | 'loading' | 'live' | 'retry' | 'stalled' | 'down' | 'ended';

export interface LiveStreamBannerProps {
  link: StreamBannerLink;
  running?: boolean;
  retryCount?: number;
  error?: string;
  onReconnect?: () => void;
  className?: string;
}

function fmtElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function LiveStreamBanner({
  link,
  running = false,
  retryCount = 0,
  error = '',
  onReconnect,
  className,
}: LiveStreamBannerProps) {
  useTranslation();
  const [elapsedSec, setElapsedSec] = React.useState(0);

  React.useEffect(() => {
    if (!running || link !== 'live') {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running, link]);

  if (link === 'idle' || link === 'ended') return null;
  // 非运行态下的正常 live 不占额外行，保持界面清爽
  if (link === 'live' && !running) return null;

  const isError = link === 'down';
  const isWarn = link === 'retry' || link === 'stalled';

  return (
    <div
      data-testid="live-stream-banner"
      data-link={link}
      className={cn(
        'sticky top-0 z-10 flex items-center gap-2 border-b px-2.5 py-1 text-caption backdrop-blur-sm',
        isError
          ? 'border-error/30 bg-error/10 text-error'
          : isWarn
            ? 'border-warning/30 bg-warning/10 text-warning'
            : 'border-outline-variant/20 bg-surface-container/90 text-on-surface-variant',
        className,
      )}
    >
      {isError ? (
        <WifiOff className="h-3 w-3 shrink-0" />
      ) : (
        <Wifi className={cn('h-3 w-3 shrink-0', link === 'live' && 'text-primary')} />
      )}
      <span className="truncate">
        {link === 'loading' && i18nT('feat_sessionTimeline.k_915d375a')}
        {link === 'live' && i18nT('feat_copilot.streamLiveElapsed', { v0: fmtElapsed(elapsedSec) })}
        {link === 'retry' && (
          retryCount > 0
            ? i18nT('feat_copilot.streamRetryAttempt', { v0: retryCount })
            : i18nT('feat_sessionTimeline.k_90fd6882')
        )}
        {link === 'stalled' && i18nT('feat_sessionTimeline.linkStalled')}
        {link === 'down' && (
          error
            ? `${i18nT('feat_sessionTimeline.k_f7745630')}（${error}）`
            : i18nT('feat_sessionTimeline.k_f7745630')
        )}
      </span>
      {(link === 'stalled' || link === 'down' || link === 'retry') && onReconnect && (
        <button
          type="button"
          data-testid="live-stream-reconnect"
          onClick={onReconnect}
          className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-cw-xs border border-current/40 px-1.5 py-0.5 hover:bg-surface-container cursor-pointer"
        >
          <RefreshCw className="h-3 w-3" />
          {link === 'stalled' ? i18nT('feat_copilot.streamSyncNow') : i18nT('feat_copilot.streamReconnectNow')}
        </button>
      )}
    </div>
  );
}
