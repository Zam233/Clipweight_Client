/**
 * 请求执行（F11 的入口侧）。
 *
 * 分工写死在这里，别指望用户记：
 * - 低风险 → 直接跑，结果落在下方执行日志；
 * - 中/高风险 → 后端不跑，返回「等授权」，由授权弹窗决定；
 * - 命中硬底线（读凭据 / 不可逆破坏）→ 后端直接拒，**前端不提供任何授权按钮**。
 *
 * 所以本组件只负责「把命令交上去」，不判断危不危险——判断在后端（规则 + 独立 LLM）。
 */

import { useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { ExecRequest, ExecResponse } from '@/types/supervisor';

type Kind = 'shell' | 'python';

interface Props {
  onSubmit?: (body: ExecRequest) => void | Promise<void>;
  busy?: boolean;
  result?: ExecResponse | null;
  className?: string;
}

const OUTCOME_CN: Record<ExecResponse['status'], string> = {
  get done() { return i18nT('feat_supervisor.k_ab1f366c'); },
  get failed() { return i18nT('feat_supervisor.k_8cff51dd'); },
  get pending_approval() { return i18nT('feat_supervisor.k_f6558037'); },
  get rejected() { return i18nT('feat_supervisor.k_363dea53'); },
  get refused() { return i18nT('feat_supervisor.k_abc08e2f'); },
  get expired() { return i18nT('feat_supervisor.k_d8f503dc'); },
};

export function ExecRequestForm({ onSubmit, busy, result, className }: Props) {
  useTranslation();
  const [kind, setKind] = useState<Kind>('shell');
  const [command, setCommand] = useState('');
  const [code, setCode] = useState('');

  const body = kind === 'shell' ? command.trim() : code.trim();
  const disabled = busy || !body;

  return (
    <form
      className={cn('space-y-2', className)}
      onSubmit={(e) => {
        e.preventDefault();
        if (disabled) return;
        void onSubmit?.(
          kind === 'shell' ? { kind, command: body } : { kind, code: body },
        );
      }}
    >
      <label className="block text-caption text-on-surface-variant">
        {i18nT('feat_supervisor.k_72bdae54')} <select
          className="mt-1 w-full bg-surface-container rounded-cw-sm px-2 py-1 text-body-sm text-on-surface"
          value={kind}
          onChange={(e) => setKind(e.target.value as Kind)}
        >
          <option value="shell">{i18nT('feat_supervisor.k_e965cf7d')}</option>
          <option value="python">{i18nT('feat_supervisor.k_59575d41')}</option>
        </select>
      </label>

      <label className="block text-caption text-on-surface-variant">
        {kind === 'shell' ? i18nT('feat_supervisor.k_b114b915') : i18nT('feat_supervisor.k_cf333920')}
        <textarea
          className="mt-1 w-full bg-surface-container rounded-cw-sm px-2 py-1 text-body-sm text-on-surface font-mono"
          rows={3}
          value={kind === 'shell' ? command : code}
          placeholder={kind === 'shell' ? i18nT('feat_supervisor.k_5952d3c0') : "print('hello')"}
          onChange={(e) => (kind === 'shell' ? setCommand(e.target.value) : setCode(e.target.value))}
        />
      </label>

      <div className="flex items-center gap-2">
        <Button size="sm" type="submit" disabled={disabled}>
          {i18nT('feat_supervisor.k_0b87aa1d')} </Button>
        <span className="text-caption text-on-surface-variant">
          {result
            ? `${OUTCOME_CN[result.status] ?? result.status}${
                result.status === 'rejected' && result.reason ? `：${result.reason}` : ''
              }`
            : i18nT('feat_supervisor.k_d2cee016')}
        </span>
      </div>
    </form>
  );
}
