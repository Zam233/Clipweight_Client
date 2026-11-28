/**
 * 路由表编辑器（F5，管理员）。
 *
 * 只做「按阶段配候选」这一件事：每阶段若干 `provider/model/tier`；
 * 白名单留空 = 允许所有已配置 provider（与后端语义一致）。
 */

import { useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { RouteCandidate, RoutesResponse } from '@/types/supervisor';

import { stageLabel } from './labels';

const STAGES = ['structure', 'material', 'edit', 'animation', 'audio', 'quality'] as const;
const TIERS: RouteCandidate['tier'][] = ['cheap', 'std', 'strong'];

interface Props {
  initial: RoutesResponse | null;
  onSave?: (payload: { routes: Record<string, RouteCandidate[]>; whitelist: string[] }) => void;
  busy?: boolean;
  saved?: boolean;
  className?: string;
}

export function RouteTableEditor({ initial, onSave, busy, saved, className }: Props) {
  useTranslation();
  const [routes, setRoutes] = useState<Record<string, RouteCandidate[]>>(
    initial?.routes ?? {},
  );
  const [whitelist, setWhitelist] = useState<string>((initial?.whitelist ?? []).join(', '));

  const update = (stage: string, idx: number, patch: Partial<RouteCandidate>) =>
    setRoutes((prev) => {
      const list = [...(prev[stage] ?? [])];
      list[idx] = { ...list[idx], ...patch };
      return { ...prev, [stage]: list };
    });

  const add = (stage: string) =>
    setRoutes((prev) => ({
      ...prev,
      [stage]: [...(prev[stage] ?? []), { provider: '', model: '', tier: 'std' }],
    }));

  const remove = (stage: string, idx: number) =>
    setRoutes((prev) => ({
      ...prev,
      [stage]: (prev[stage] ?? []).filter((_, i) => i !== idx),
    }));

  return (
    <div className={cn('space-y-3', className)}>
      <p className="text-caption text-on-surface-variant">
        {i18nT('feat_supervisor.k_f403b093')} </p>

      {STAGES.map((stage) => (
        <section key={stage} className="space-y-1">
          <div className="flex items-center gap-2">
            <h4 className="text-caption font-semibold text-on-surface">{stageLabel(stage)}</h4>
            <Button size="sm" variant="outline" onClick={() => add(stage)}>
              {i18nT('feat_supervisor.k_300eee04')} </Button>
          </div>
          {(routes[stage] ?? []).length === 0 ? (
            <p className="text-caption text-on-surface-variant/70">{i18nT('feat_supervisor.k_17c64de4')}</p>
          ) : (
            <ul className="space-y-1">
              {(routes[stage] ?? []).map((c, idx) => (
                <li key={`${stage}-${idx}`} className="flex items-center gap-1.5">
                  <input
                    aria-label={i18nT('feat_supervisor.k_49f83f19', { v0: stageLabel(stage), v1: idx + 1 })}
                    className="w-28 bg-surface-container rounded-cw-sm px-2 py-1 text-caption"
                    placeholder="provider"
                    value={c.provider}
                    onChange={(e) => update(stage, idx, { provider: e.target.value })}
                  />
                  <input
                    aria-label={i18nT('feat_supervisor.k_2ab0fd93', { v0: stageLabel(stage), v1: idx + 1 })}
                    className="flex-1 bg-surface-container rounded-cw-sm px-2 py-1 text-caption"
                    placeholder="model"
                    value={c.model}
                    onChange={(e) => update(stage, idx, { model: e.target.value })}
                  />
                  <select
                    aria-label={i18nT('feat_supervisor.k_6c3929a8', { v0: stageLabel(stage), v1: idx + 1 })}
                    className="bg-surface-container rounded-cw-sm px-2 py-1 text-caption"
                    value={c.tier}
                    onChange={(e) =>
                      update(stage, idx, { tier: e.target.value as RouteCandidate['tier'] })
                    }
                  >
                    {TIERS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <Button size="sm" variant="outline" onClick={() => remove(stage, idx)}>
                    {i18nT('common.delete')} </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}

      <label className="block text-caption text-on-surface-variant">
        {i18nT('feat_supervisor.k_1852b195')} <input
          className="mt-1 w-full bg-surface-container rounded-cw-sm px-2 py-1 text-caption"
          value={whitelist}
          onChange={(e) => setWhitelist(e.target.value)}
        />
      </label>

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            onSave?.({
              routes,
              whitelist: whitelist
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            })
          }
        >
          {i18nT('feat_supervisor.k_6ced0bfa')} </Button>
        {saved && <span className="text-caption text-success">{i18nT('feat_properties.k_cdfab96f')}</span>}
      </div>
    </div>
  );
}
