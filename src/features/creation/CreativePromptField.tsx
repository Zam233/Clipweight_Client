import { Button } from '@/components/ui';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';

interface Props {
  value: string;
  avoid: string[];
  onChange: (value: string) => void;
  onAvoidChange: (avoid: string[]) => void;
  onOpenChat: () => void;
  maxChars?: number;
}

/**
 * 创作提示词区（PRD §II.12 R2）。
 *
 * 只负责"写要什么 / 看不要什么 / 叫出对话助手"；不决定编排路径（R1 已去掉二选一）。
 */
export function CreativePromptField({
  value,
  avoid,
  onChange,
  onAvoidChange,
  onOpenChat,
  maxChars = 4000,
}: Props) {
  useTranslation();
  return (
    <div className="border-t border-outline-variant/25 pt-4" data-testid="creative-prompt-field">
      <div className="flex items-center justify-between mb-1.5">
        <div>
          <p className="text-label-sm font-semibold text-on-surface">{i18nT('create.step4Title')}</p>
          <p className="text-caption text-on-surface-variant">
            {i18nT('feat_creation.k_dfccf3f5')} </p>
        </div>
        <Button size="sm" variant="outline" onClick={onOpenChat}>
          {i18nT('feat_creation.k_2cafac57')} </Button>
      </div>

      <textarea
        aria-label="creative-prompt"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        maxLength={maxChars}
        placeholder={i18nT('feat_creation.k_34909c0d')}
        className="w-full bg-surface rounded-cw-sm px-3 py-2 text-label-sm text-on-surface border border-outline-variant/40 focus:border-primary outline-none"
      />

      <div className="flex flex-wrap items-center gap-1.5 mt-2">
        {avoid.map((item) => (
          <span
            key={item}
            className="px-2 py-0.5 rounded-cw-full bg-warning/10 border border-warning/30 font-mono text-caption text-warning"
          >
            {i18nT('feat_chatforge.k_bcfabef3')}{item}
            <button
              aria-label={`remove-avoid-${item}`}
              onClick={() => onAvoidChange(avoid.filter((entry) => entry !== item))}
              className="ml-1 cursor-pointer"
            >
              ×
            </button>
          </span>
        ))}
        <span className="font-mono text-caption text-on-surface-variant">
          {value.length} / {maxChars}
        </span>
      </div>
    </div>
  );
}

export default CreativePromptField;
