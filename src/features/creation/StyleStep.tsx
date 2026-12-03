import { useTranslation } from 'react-i18next';
import { Plus, RefreshCw } from 'lucide-react';
import { asText } from '@/lib/render';
import { StepCard } from './ScriptStep';

export interface PersonaOption {
  id: string;
  name: string;
  tone: string;
}

export interface CategoryPluginOption {
  id: string;
  name: string;
  desc: string;
  color: string;
}

export function StyleStep({
  personas,
  plugins,
  personaId,
  pluginId,
  done,
  typesLoading,
  onSelectPersona,
  onCreatePersona,
  onSelectPlugin,
  onRetryTypes,
}: {
  personas: PersonaOption[];
  plugins: CategoryPluginOption[];
  personaId: string;
  pluginId: string;
  done: boolean;
  typesLoading: boolean;
  onSelectPersona: (id: string) => void;
  onCreatePersona: () => void;
  onSelectPlugin: (id: string) => void;
  onRetryTypes: () => void;
}) {
  const { t } = useTranslation();

  return (
    <StepCard no="02" title={t('create.step2Title')} en={t('create.step2En')} done={done}>
      <div className="space-y-4">
        <div>
          <label className="text-label font-medium text-on-surface-variant block mb-2">
            {t('create.personaLabel')}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {personas.map((p) => {
              const selected = personaId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPersona(selected ? '' : p.id)}
                  className={`px-3 py-1.5 rounded-cw-full text-label-sm border transition-all duration-short3 cursor-pointer ${
                    selected
                      ? 'bg-primary-container border-primary text-on-primary-container'
                      : 'bg-surface border-outline-variant/35 text-on-surface-variant hover:border-outline hover:text-on-surface'
                  }`}
                >
                  {asText(p.name)}
                  <span className="opacity-65 ml-1">· {asText(p.tone)}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={onCreatePersona}
              className="h-8 px-2.5 rounded-cw-full border border-dashed border-outline-variant/45 hover:border-primary/60
                inline-flex items-center gap-1 text-caption text-on-surface-variant hover:text-primary
                bg-surface hover:bg-primary/5 transition-all cursor-pointer"
              title={t('create.personaCreate')}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('create.personaCreate')}</span>
            </button>
          </div>
          {personas.length === 0 && (
            <p className="text-caption text-on-surface-variant/65 mt-1.5">{t('create.personaEmpty')}</p>
          )}
        </div>

        <div>
          <label className="text-label font-medium text-on-surface-variant block mb-2">
            {t('create.typeLabel')}
          </label>
          {plugins.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {plugins.map((pl) => {
                const selected = pluginId === pl.id;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => onSelectPlugin(pl.id)}
                    className={`text-left px-3.5 py-2.5 rounded-cw-sm border transition-all duration-short3 cursor-pointer group ${
                      selected
                        ? 'border-primary bg-primary/8 ring-1 ring-primary/25'
                        : 'border-outline-variant/30 bg-surface hover:border-outline'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <i className="w-2 h-2 rounded-full shrink-0" style={{ background: pl.color }} />
                      <span
                        className={`text-body-sm font-medium truncate ${
                          selected ? 'text-on-surface' : 'text-on-surface-variant group-hover:text-on-surface'
                        }`}
                      >
                        {asText(pl.name)}
                      </span>
                    </span>
                    {pl.desc && (
                      <span className="block text-caption text-on-surface-variant/70 mt-0.5 ml-4 truncate">
                        {asText(pl.desc)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : !typesLoading ? (
            <div className="flex items-center justify-between gap-3 rounded-cw-sm border border-outline-variant/30 bg-surface px-3.5 py-2.5">
              <span className="text-caption text-on-surface-variant">{t('create.typeLoadFailed')}</span>
              <button
                type="button"
                onClick={onRetryTypes}
                className="inline-flex items-center gap-1 text-caption font-medium text-primary hover:underline cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                {t('create.typeRetry')}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </StepCard>
  );
}
