import { t as i18nT } from '@/i18n';
/**
 * 历史条目的可读名称（O3）。
 *
 * 历史压栈时用的是动作键（`pushState(tl, 'nudge')`，约 40 个调用点，键名是内部约定）。
 * 面板与工具栏要显示的是人话，所以在展示层做一层映射——**不去改调用点的键名**，
 * 免得动到 40 处已稳定的代码；未登记的键原样回退（并保留前缀规则处理动态标签）。
 */

/** 动作键 → 显示名 */
export const HISTORY_LABELS: Record<string, string> = {
  get edit() { return i18nT('persona.k_a7f814c0'); },
  get property() { return i18nT('feat_history.k_9f63ddad'); },
  get move() { return i18nT('admin_videoEditor.k_60fe8382'); },
  get trim() { return i18nT('export.k_f06f360f'); },
  get split() { return i18nT('admin_videoEditor.k_8c7deaff'); },
  get delete() { return i18nT('common.delete'); },
  get 'ripple-delete'() { return i18nT('feat_history.k_78f0222b'); },
  get cut() { return i18nT('feat_history.k_29b653b4'); },
  get paste() { return i18nT('feat_history.k_de7fb7d3'); },
  get 'paste-attrs'() { return i18nT('feat_history.k_8f96bfaf'); },
  get duplicate() { return i18nT('feat_history.k_3ddc9c48'); },
  get nudge() { return i18nT('feat_history.k_972056c0'); },
  get slip() { return i18nT('feat_history.k_408b99b0'); },
  get slide() { return i18nT('feat_history.k_7c2f9fc9'); },
  get group() { return i18nT('feat_history.k_01f736cc'); },
  get ungroup() { return i18nT('feat_history.k_a82172e6'); },
  get gain() { return i18nT('feat_history.k_36d4db13'); },
  get drop() { return i18nT('feat_history.k_770b5002'); },
  get 'add-track'() { return i18nT('feat_history.k_cf06e2e1'); },
  get 'remove-track'() { return i18nT('feat_history.k_e32aa16c'); },
  get 'add-asset'() { return i18nT('feat_history.k_50b65497'); },
  get 'ai-match'() { return i18nT('feat_history.k_b1710887'); },
  get 'add-dub'() { return i18nT('feat_history.k_2917036b'); },
  get 'import srt'() { return i18nT('feat_history.k_b86bd5e3'); },
  get 'import-json'() { return i18nT('feat_history.k_7d5427a3'); },
  get import() { return i18nT('settingsPanels.k_60e2bcad'); },
  get transcribe() { return i18nT('feat_history.k_eb8a287b'); },
  get 'proxy-switch'() { return i18nT('feat_history.k_a466de91'); },
  get 'add-keyframe'() { return i18nT('feat_history.k_56961270'); },
  get 'edit-text'() { return i18nT('feat_history.k_6528fc46'); },
  get 'accept-agent'() { return i18nT('feat_history.k_db9e43d8'); },
  get 'merge-agent'() { return i18nT('feat_history.k_912e3494'); },
  // WP-2.3 补齐缺失动作标签
  get transform() { return i18nT('feat_history.transform'); },
  get animation() { return i18nT('feat_history.animation'); },
  get keyframe() { return i18nT('feat_history.keyframe'); },
  get 'motion keyframe'() { return i18nT('feat_history.motionKeyframe'); },
  get 'delete keyframe'() { return i18nT('feat_history.deleteKeyframe'); },
  get 'restore version'() { return i18nT('feat_history.restoreVersion'); },
  get 'track-state'() { return i18nT('feat_history.trackState'); },
  get 'canvas-meta'() { return i18nT('feat_history.canvasMeta'); },
  get markers() { return i18nT('feat_history.markers'); },
  get 'toggle-enabled'() { return i18nT('feat_history.toggleEnabled'); },
};

/** 前缀规则（动态标签，如 `import edl` / `import fcpxml`） */
const PREFIX_LABELS: [string, string][] = [
  ['import ', i18nT('residual.historyImport')],
];

/**
 * 动作键 → 显示名。
 *
 * 未登记时回退到原键（宁可显示 `foo-bar` 也不要显示空白），
 * 动态标签按前缀规则拼装（`import edl` → `导入 edl`）。
 */
export function historyLabel(raw: string | undefined | null): string {
  const key = (raw ?? '').trim();
  if (!key) return i18nT('persona.k_a7f814c0');
  const direct = HISTORY_LABELS[key];
  if (direct) return direct;
  for (const [prefix, name] of PREFIX_LABELS) {
    if (key.startsWith(prefix)) {
      const rest = key.slice(prefix.length).trim();
      return rest ? `${name} ${rest}` : name;
    }
  }
  return key;
}

/** 动作键 → lucide 图标名（面板用；未登记用通用图标） */
export function historyIconKey(raw: string | undefined | null): string {
  const key = (raw ?? '').trim();
  if (key.startsWith('import')) return 'import';
  if (key === 'delete' || key === 'ripple-delete') return 'trash';
  if (key === 'split' || key === 'cut') return 'scissors';
  if (key === 'trim' || key === 'slip' || key === 'slide') return 'trim';
  if (key === 'move' || key === 'nudge' || key === 'drop') return 'move';
  if (key === 'group' || key === 'ungroup') return 'group';
  if (key === 'gain') return 'volume';
  if (key === 'property' || key === 'edit-text' || key === 'paste-attrs') return 'sliders';
  if (key === 'add-keyframe') return 'keyframe';
  if (key === 'accept-agent' || key === 'merge-agent') return 'agent';
  return 'edit';
}

/** 相对时间（面板显示；`<1 分钟` 用「刚刚 / N 秒前」） */
export function relativeTime(timestamp: number, now: number = Date.now()): string {
  const delta = Math.max(0, now - timestamp);
  const sec = Math.floor(delta / 1000);
  if (sec < 5) return i18nT('feat_history.k_9e636642');
  if (sec < 60) return i18nT('feat_history.k_f79885c2', { v0: sec });
  const min = Math.floor(sec / 60);
  if (min < 60) return i18nT('feat_history.k_7de43be8', { v0: min });
  const hour = Math.floor(min / 60);
  if (hour < 24) return i18nT('feat_history.k_8ae6f191', { v0: hour });
  return i18nT('feat_history.k_7eb3aff4', { v0: Math.floor(hour / 24) });
}
