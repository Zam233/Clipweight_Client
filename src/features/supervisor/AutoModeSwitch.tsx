/**
 * 自动模式开关（F7）。必须显式、常驻、可反向，且文案写清后果。
 */

import { Button } from '@/components/ui';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

interface Props {
  enabled: boolean;
  onChange?: (enabled: boolean) => void;
  busy?: boolean;
  className?: string;
}

export function AutoModeSwitch({ enabled, onChange, busy, className }: Props) {
  useTranslation();
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Button
        size="sm"
        variant={enabled ? 'default' : 'outline'}
        onClick={() => onChange?.(!enabled)}
        disabled={busy}
        aria-pressed={enabled}
      >
        {i18nT('feat_supervisor.k_ea4c1bc7')}{enabled ? i18nT('feat_supervisor.k_b4217093') : i18nT('feat_supervisor.k_a3332f1c')}
      </Button>
      <span className="text-caption text-on-surface-variant">
        {enabled
          ? i18nT('feat_supervisor.k_80fb52ec')
          : i18nT('feat_supervisor.k_27f6ac71')}
      </span>
    </div>
  );
}
