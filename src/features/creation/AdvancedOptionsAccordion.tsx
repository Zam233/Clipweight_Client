import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, SlidersHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface MaterialSourceOpt {
  id: string;
  name: string;
}

export interface WorkspaceRootChoice {
  path: string;
  writable: boolean;
  default: boolean;
}

/**
 * 渐进式高级制作选项（PRD §4.4）：
 * 将工作区开关/父目录、素材源限定、镜头上下限（D23）、dry-run 收纳在手风琴内；
 * 任一项偏离默认时，折叠头立刻显示自定义计数徽章。
 */
export function AdvancedOptionsAccordion({
  wsAutoIndex,
  wsVision,
  wsRootChoices,
  wsRootChoice,
  wsRoot,
  materialSources,
  selectedSources,
  dryRun,
  shotFloorPolicy,
  shotCapPolicy,
  onWsAutoIndexChange,
  onWsVisionChange,
  onWsRootChoiceChange,
  onSelectedSourcesChange,
  onDryRunChange,
  onShotFloorPolicyChange,
  onShotCapPolicyChange,
}: {
  wsAutoIndex: boolean;
  wsVision: boolean;
  wsRootChoices: WorkspaceRootChoice[];
  wsRootChoice: string;
  wsRoot: string;
  materialSources: MaterialSourceOpt[];
  selectedSources: string[];
  dryRun: boolean;
  shotFloorPolicy: string;
  shotCapPolicy: string;
  onWsAutoIndexChange: (v: boolean) => void;
  onWsVisionChange: (v: boolean) => void;
  onWsRootChoiceChange: (v: string) => void;
  onSelectedSourcesChange: (ids: string[]) => void;
  onDryRunChange: (v: boolean) => void;
  onShotFloorPolicyChange: (v: string) => void;
  onShotCapPolicyChange: (v: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const customCount =
    (dryRun ? 1 : 0)
    + (shotFloorPolicy !== 'default' ? 1 : 0)
    + (shotCapPolicy !== 'default' ? 1 : 0)
    + (selectedSources.length > 0 ? 1 : 0)
    + (!wsAutoIndex ? 1 : 0)
    + (!wsVision ? 1 : 0);

  return (
    <section className="rounded-cw-lg border border-outline-variant/25 bg-surface-container/70 overflow-hidden">
      <button
        type="button"
        data-testid="advanced-options-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-2.5 px-5 py-4 text-left hover:bg-surface-container transition-colors cursor-pointer"
      >
        <ChevronRight
          className={cn(
            'w-4 h-4 text-on-surface-variant transition-transform duration-short3 shrink-0',
            open && 'rotate-90 text-primary',
          )}
        />
        <SlidersHorizontal className="w-4 h-4 text-on-surface-variant shrink-0" />
        <span className="text-body-sm font-semibold text-on-surface">{t('create.advancedTitle')}</span>
        <span
          className={cn(
            'ml-auto text-caption px-2 py-0.5 rounded-cw-full font-mono',
            customCount > 0
              ? 'bg-primary/12 text-primary border border-primary/25'
              : 'bg-surface-container-high text-on-surface-variant/75',
          )}
        >
          {customCount > 0 ? t('create.advancedCustomized', { count: customCount }) : t('create.advancedDefault')}
        </span>
      </button>

      {open && (
        <div className="px-5 pb-5 pt-2 border-t border-outline-variant/20 space-y-5">
          {/* 工作区配置 */}
          <div className="space-y-2.5">
            <h3 className="text-label font-semibold text-on-surface">{t('create.workspaceTitle')}</h3>
            <p className="text-caption text-on-surface-variant">{t('create.workspaceDesc')}</p>
            <div className="flex flex-wrap items-center gap-4">
              <label
                className="flex items-center gap-1.5 text-label-sm text-on-surface-variant cursor-pointer select-none"
                title={t('create.workspaceAutoIndexTitle')}
              >
                <input
                  type="checkbox"
                  checked={wsAutoIndex}
                  onChange={(e) => onWsAutoIndexChange(e.target.checked)}
                  className="accent-primary cursor-pointer"
                />
                {t('create.workspaceAutoIndex')}
              </label>
              <label
                className="flex items-center gap-1.5 text-label-sm text-on-surface-variant cursor-pointer select-none"
                title={t('create.workspaceVisionTitle')}
              >
                <input
                  type="checkbox"
                  checked={wsVision}
                  onChange={(e) => onWsVisionChange(e.target.checked)}
                  className="accent-primary cursor-pointer"
                />
                {t('create.workspaceVision')}
              </label>
              {wsRootChoices.length > 0 && (
                <label className="flex items-center gap-1.5 text-label-sm text-on-surface-variant">
                  {t('create.workspaceRootLabel')}
                  <select
                    aria-label={t('create.workspaceRootAria')}
                    data-testid="ws-root-select"
                    className="rounded-cw-xs border border-outline-variant/35 bg-surface px-2 py-1 text-caption text-on-surface"
                    value={wsRootChoice}
                    onChange={(e) => onWsRootChoiceChange(e.target.value)}
                  >
                    {wsRootChoices.map((r) => (
                      <option key={r.path} value={r.path} disabled={!r.writable}>
                        {r.path}{r.writable ? '' : t('create.workspaceReadonly')}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {wsRoot && (
                <span className="text-caption text-on-surface-variant/80 font-mono break-all">
                  {wsRoot}
                </span>
              )}
            </div>
            <p className="text-caption text-on-surface-variant/60">{t('create.workspaceNote')}</p>
          </div>

          {/* 素材源限定 */}
          {materialSources.length > 0 && (
            <div className="space-y-2 pt-3 border-t border-outline-variant/15">
              <div className="flex items-center justify-between">
                <h3 className="text-label font-semibold text-on-surface">{t('create.sourcesTitle')}</h3>
                {selectedSources.length > 0 && (
                  <span className="text-caption text-primary font-mono">
                    {t('create.sourcesSelected', { count: selectedSources.length })}
                  </span>
                )}
              </div>
              <p className="text-caption text-on-surface-variant">{t('create.sourcesDesc')}</p>
              <div className="flex flex-wrap gap-1.5">
                {materialSources.map((s) => {
                  const sel = selectedSources.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onSelectedSourcesChange(
                        sel ? selectedSources.filter((x) => x !== s.id) : [...selectedSources, s.id],
                      )}
                      className={`px-2.5 py-1 rounded-cw-full text-label-sm border transition-colors cursor-pointer ${
                        sel
                          ? 'bg-track-video/15 border-track-video/60 text-track-video'
                          : 'bg-surface border-outline-variant/35 text-on-surface-variant hover:border-outline'
                      }`}
                    >
                      {s.name || s.id}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 镜头节奏与 dry-run */}
          <div className="space-y-2.5 pt-3 border-t border-outline-variant/15">
            <h3 className="text-label font-semibold text-on-surface">{t('create.rhythmTitle')}</h3>
            <label className="flex items-center gap-2 text-label-sm text-on-surface-variant cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => onDryRunChange(e.target.checked)}
                className="accent-primary w-3.5 h-3.5"
              />
              {t('create.dryRunLabel')}
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex flex-col gap-1 text-caption text-on-surface-variant">
                <span>{t('create.shotFloorLabel')}</span>
                <select
                  value={shotFloorPolicy}
                  onChange={(e) => onShotFloorPolicyChange(e.target.value)}
                  className="bg-surface rounded-cw-xs px-2.5 py-1.5 text-label-sm text-on-surface outline-none border border-outline-variant/35 focus:border-primary cursor-pointer"
                  data-testid="shot-floor-policy"
                >
                  <option value="default">{t('create.shotFloorDefault')}</option>
                  <option value="record">{t('create.shotFloorRecord')}</option>
                  <option value="extend">{t('create.shotFloorExtend')}</option>
                  <option value="loop" disabled>{t('create.shotFloorLoop')}</option>
                  <option value="off">{t('create.shotFloorOff')}</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-caption text-on-surface-variant">
                <span>{t('create.shotCapLabel')}</span>
                <select
                  value={shotCapPolicy}
                  onChange={(e) => onShotCapPolicyChange(e.target.value)}
                  className="bg-surface rounded-cw-xs px-2.5 py-1.5 text-label-sm text-on-surface outline-none border border-outline-variant/35 focus:border-primary cursor-pointer"
                  data-testid="shot-cap-policy"
                >
                  <option value="default">{t('create.shotCapDefault')}</option>
                  <option value="record">{t('create.shotCapRecord')}</option>
                  <option value="off">{t('create.shotCapOff')}</option>
                </select>
              </label>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
