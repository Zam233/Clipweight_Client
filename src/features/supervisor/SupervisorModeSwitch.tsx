/**
 * 调度中枢模式开关（F5，管理员）。
 *
 * 三档语义必须写在界面上——否则用户不知道 shadow 到底会不会动他的成片。
 */

import { cn } from '@/lib/utils';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';

export type SupervisorMode = 'off' | 'shadow' | 'on';

const OPTIONS: { value: SupervisorMode; label: string; desc: string }[] = [
  { value: 'off', get label() { return i18nT('common.close'); }, get desc() { return i18nT('feat_supervisor.k_36c1bce7'); } },
  { value: 'shadow', get label() { return i18nT('feat_supervisor.k_d530f097'); }, get desc() { return i18nT('feat_supervisor.k_39d2acc6'); } },
  { value: 'on', get label() { return i18nT('admin_scheduler.k_d4e9ca3d'); }, get desc() { return i18nT('feat_supervisor.k_4d8933f6'); } },
];

interface Props {
  mode: SupervisorMode;
  onChange?: (mode: SupervisorMode) => void;
  busy?: boolean;
  className?: string;
}

export function SupervisorModeSwitch({ mode, onChange, busy, className }: Props) {
  useTranslation();
  return (
    <fieldset className={cn('space-y-1', className)}>
      <legend className="text-caption text-on-surface-variant mb-1">{i18nT('feat_supervisor.k_a2c20a3f')}</legend>
      {OPTIONS.map((opt) => (
        <label
          key={opt.value}
          className="flex items-start gap-2 text-caption text-on-surface cursor-pointer"
        >
          <input
            type="radio"
            name="supervisor-mode"
            value={opt.value}
            checked={mode === opt.value}
            disabled={busy}
            onChange={() => onChange?.(opt.value)}
            className="mt-0.5"
          />
          <span>
            <span className="font-semibold">{opt.label}</span>
            <span className="text-on-surface-variant ml-2">{opt.desc}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
