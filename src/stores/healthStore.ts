import { create } from 'zustand';
import { healthApi, projectApi } from '@/services/api';
import type { HealthResponse } from '@/types/api';
import { useSettingsStore } from './settingsStore';

export type BackendStatus = 'checking' | 'online' | 'offline';
export type ConnectionDiagState = 'idle' | 'checking' | 'ok' | 'auth_fail' | 'contract_mismatch' | 'offline';

/** 前端实现的 AgentResult 合同版本（与后端 `/health.contract_version` 对齐）。 */
export const EXPECTED_CONTRACT_VERSION = '2';

const POLL_INTERVAL_MS = 30_000;

export interface ConnectionDiagResult {
  state: ConnectionDiagState;
  latencyMs: number | null;
  detail: HealthResponse | null;
  contractMismatch: boolean;
}

interface HealthStoreState {
  status: BackendStatus;
  detail: HealthResponse | null;
  contractMismatch: boolean;
  lastCheckedAt: number | null;
  latencyMs: number | null;
  /** 启动/释放共享心跳引用计数 */
  acquirePolling: () => () => void;
  /** 立即刷新一次 /health */
  refreshHealth: () => Promise<BackendStatus>;
  /** 设置页「测试连接」：检查 /health + 鉴权探测，返回四态诊断 */
  diagnoseConnection: () => Promise<ConnectionDiagResult>;
}

let refCount = 0;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let unsubSettings: (() => void) | null = null;
let lastApiBaseUrl: string | null = null;
let inFlightCheck: Promise<BackendStatus> | null = null;

function stopPollingIfUnused() {
  if (refCount > 0) return;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (unsubSettings) {
    unsubSettings();
    unsubSettings = null;
  }
  lastApiBaseUrl = null;
}

export const useHealthStore = create<HealthStoreState>((set, get) => ({
  status: 'checking',
  detail: null,
  contractMismatch: false,
  lastCheckedAt: null,
  latencyMs: null,

  refreshHealth: async () => {
    if (inFlightCheck) return inFlightCheck;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const run = healthApi
      .check()
      .then((data) => {
        const elapsed = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0));
        const version = data?.contract_version;
        set({
          status: 'online',
          detail: data ?? null,
          contractMismatch: Boolean(data) && version !== EXPECTED_CONTRACT_VERSION,
          lastCheckedAt: Date.now(),
          latencyMs: elapsed,
        });
        return 'online' as const;
      })
      .catch(() => {
        set({
          status: 'offline',
          detail: null,
          contractMismatch: false,
          lastCheckedAt: Date.now(),
          latencyMs: null,
        });
        return 'offline' as const;
      })
      .finally(() => {
        inFlightCheck = null;
      });
    inFlightCheck = run;
    return run;
  },

  diagnoseConnection: async () => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let healthData: HealthResponse | null = null;
    try {
      healthData = (await healthApi.check()) ?? null;
    } catch {
      set({
        status: 'offline',
        detail: null,
        contractMismatch: false,
        lastCheckedAt: Date.now(),
        latencyMs: null,
      });
      return { state: 'offline', latencyMs: null, detail: null, contractMismatch: false };
    }

    const latencyMs = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0));
    const contractMismatch = Boolean(healthData) && healthData?.contract_version !== EXPECTED_CONTRACT_VERSION;
    set({
      status: 'online',
      detail: healthData,
      contractMismatch,
      lastCheckedAt: Date.now(),
      latencyMs,
    });

    // 鉴权探测：轻量只读列表请求，识别 401 令牌不匹配
    try {
      await projectApi.list();
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 401) {
        return { state: 'auth_fail', latencyMs, detail: healthData, contractMismatch };
      }
    }

    if (contractMismatch) {
      return { state: 'contract_mismatch', latencyMs, detail: healthData, contractMismatch: true };
    }
    return { state: 'ok', latencyMs, detail: healthData, contractMismatch: false };
  },

  acquirePolling: () => {
    refCount += 1;
    if (refCount === 1) {
      lastApiBaseUrl = useSettingsStore.getState().apiBaseUrl;
      void get().refreshHealth();
      pollTimer = setInterval(() => {
        void get().refreshHealth();
      }, POLL_INTERVAL_MS);
      unsubSettings = useSettingsStore.subscribe((state) => {
        if (state.apiBaseUrl !== lastApiBaseUrl) {
          lastApiBaseUrl = state.apiBaseUrl;
          void get().refreshHealth();
        }
      });
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      refCount = Math.max(0, refCount - 1);
      stopPollingIfUnused();
    };
  },
}));
