import { memo, useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { personaApi } from '@/services/api';
import { Button, Badge } from '@/components/ui';
import type { Persona } from '@/types/persona';
import { asText, textList } from '@/lib/render';
import { BundleSummaryBadges } from '@/features/creative-bundle';
import {
  Plus,
  Sparkles,
  BookOpen,
  ChevronRight,
  Copy,
  Download,
  Upload,
  Mic,
} from 'lucide-react';

/**
 * PersonaGalleryPanel — 人格库唯一画廊视图（`/persona`）。
 *
 * 展示频道定位、默认绑定音色、六元叠加徽标（Skill 数 / 素材库 / CSS 视觉主题色块）与知识领域，
 * 彻底移除旧版「学术密度 / 切镜密度」数值条；顶部提供「✨ AI 对话捏人格」与「+ 手动创建人格（/persona/new）」。
 */
export function PersonaGalleryPanel({ onPick }: { onPick?: (personaId: string) => void } = {}) {
  useTranslation();
  const navigate = useNavigate();
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [loading, setLoading] = useState(true);
  const [dataMode, setDataMode] = useState<'live' | 'empty'>('live');
  const [importInput, setImportInput] = useState(false);
  const [importText, setImportText] = useState('');
  const [notice, setNotice] = useState('');

  const loadList = async () => {
    try {
      const list = await personaApi.list();
      setDataMode('live');
      setPersonas(Array.isArray(list) ? list : []);
    } catch {
      setDataMode('empty');
      setPersonas([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!alive) return;
      await loadList();
    })();
    return () => {
      alive = false;
    };
  }, []);

  const handleImport = async () => {
    try {
      const parsed = JSON.parse(importText);
      const payload = parsed.persona ?? parsed;
      await personaApi.importPersona(payload as Record<string, unknown>);
      setImportInput(false);
      setImportText('');
      setNotice('');
      await loadList();
    } catch {
      setNotice(i18nT('settingsPanels.k_c8faff3a'));
    }
  };

  const handleExport = async (p: Persona) => {
    try {
      const data = await personaApi.export(p.persona_id);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${p.persona_id}.persona.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      /* 后端离线 */
    }
  };

  const handleDuplicate = async (p: Persona) => {
    try {
      await personaApi.duplicate(p.persona_id);
      await loadList();
    } catch {
      /* 后端离线 */
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <p className="font-mono text-label-sm tracking-[0.3em] text-primary uppercase mb-1.5">
            Persona · Creator DNA Overlay
          </p>
          <h1 className="font-display text-[34px] font-bold text-on-surface leading-tight">
            {i18nT('settingsPanels.k_8a8980ee')}
          </h1>
          <p className="text-body text-on-surface-variant mt-1.5 max-w-[580px]">
            Persona 代表「是谁在拍」：绑定专属音色、私域素材库、个人方法论 SKILL.md、视觉主题覆写与代表作范例，可叠加到任意视频类型之上。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge variant={dataMode === 'live' ? 'success' : 'default'}>
            {personas.length} 个创作人格
          </Badge>
          <Button variant="outline" onClick={() => setImportInput((v) => !v)}>
            <Upload className="w-4 h-4" /> {i18nT('settingsPanels.k_60e2bcad')}
          </Button>
          <Button
            variant="outline"
            data-testid="persona-manual-create-btn"
            onClick={() => navigate({ to: '/persona/new' })}
          >
            <Plus className="w-4 h-4" /> 手动创建人格
          </Button>
          <Button
            data-testid="persona-forge-btn"
            onClick={() => navigate({ to: '/persona/forge' })}
          >
            <Sparkles className="w-4 h-4" /> {i18nT('create.personaCreate')}
          </Button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-error/30 bg-error/10 px-4 py-2.5 text-xs text-error">
          {asText(notice)}
        </div>
      )}

      {importInput && (
        <div className="rounded-2xl border border-outline-variant/50 bg-surface-container p-4 space-y-3">
          <p className="text-xs font-medium text-on-surface">粘贴导出的 Persona JSON 导入：</p>
          <textarea
            rows={5}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder='{"persona": {"persona_id": "...", ...}}'
            className="w-full rounded-xl border border-outline-variant bg-surface p-3 font-mono text-xs text-on-surface outline-none focus:border-primary"
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setImportInput(false)}>
              {i18nT('common.cancel')}
            </Button>
            <Button size="sm" onClick={() => void handleImport()}>
              确认导入
            </Button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-44 rounded-2xl bg-surface-container animate-pulse" />
          ))}
        </div>
      ) : personas.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-outline-variant/50 py-16 text-center gap-3">
          <p className="text-sm text-on-surface-variant">
            还没有创建任何创作人格。点击下方通过 AI 对话投喂口播稿件，或手动装配一个六元人格包。
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => navigate({ to: '/persona/new' })}>
              <Plus className="w-3.5 h-3.5" /> 手动创建人格
            </Button>
            <Button size="sm" onClick={() => navigate({ to: '/persona/forge' })}>
              <Sparkles className="w-3.5 h-3.5" /> AI 对话捏人格
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {personas.map((p) => (
            <PersonaCard
              key={p.persona_id}
              persona={p}
              onClick={() => {
                if (onPick) {
                  onPick(p.persona_id);
                } else {
                  navigate({ to: '/persona/$personaId', params: { personaId: p.persona_id } });
                }
              }}
              onDuplicate={() => void handleDuplicate(p)}
              onExport={() => void handleExport(p)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const PersonaCard = memo(function PersonaCard({
  persona,
  onClick,
  onDuplicate,
  onExport,
}: {
  persona: Persona;
  onClick: () => void;
  onDuplicate: () => void;
  onExport: () => void;
}) {
  const positioning = asText(
    persona.positioning || persona.bio || persona.parameter?.identity?.positioning || '',
  );
  const domains = textList(
    persona.knowledge_domains?.length
      ? persona.knowledge_domains
      : persona.parameter?.identity?.knowledge_domains,
  );
  const voiceId = asText(persona.voice_id || persona.parameter?.audio?.voice_clone_model_id || '');
  const bundle = persona.bundle;
  const capCount =
    (bundle?.capabilities?.preferred?.length ?? 0) +
    (bundle?.capabilities?.required?.length ?? 0);

  return (
    <div
      data-testid={`persona-card-${persona.persona_id}`}
      className="group flex flex-col justify-between rounded-2xl border border-outline-variant/40 bg-surface-container overflow-hidden hover:border-primary/45 transition-all"
    >
      <button type="button" onClick={onClick} className="flex-1 p-5 text-left cursor-pointer">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold text-on-surface group-hover:text-primary transition-colors">
              {asText(persona.persona_name || persona.persona_id)}
            </h3>
            <p className="font-mono text-[11px] text-on-surface-variant truncate">
              {asText(persona.persona_id)}
            </p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-on-surface-variant group-hover:text-primary" />
        </div>

        <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-on-surface-variant">
          {positioning || '点击进入编辑六元风格叠加、代表作范例与叠加效果预览'}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {voiceId && (
            <span className="inline-flex items-center gap-1 rounded-full border border-outline-variant/60 bg-surface px-2 py-0.5 text-[11px] text-on-surface-variant">
              <Mic className="h-3 w-3 text-primary" />
              <span className="max-w-[110px] truncate">{voiceId}</span>
            </span>
          )}
          {(persona.exemplars?.length ?? 0) > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-outline-variant/60 bg-surface px-2 py-0.5 text-[11px] text-on-surface-variant">
              <BookOpen className="h-3 w-3 text-primary" />
              <span>{persona.exemplars?.length} 条范例</span>
            </span>
          )}
        </div>

        <div className="mt-2.5">
          <BundleSummaryBadges
            visualThemeId={bundle?.visual_theme_id}
            skillIds={bundle?.skills}
            capabilityCount={capCount}
            mediaSourceCount={bundle?.media_sources?.length ?? 0}
          />
        </div>

        {domains.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1">
            {domains.slice(0, 4).map((d) => (
              <span
                key={d}
                className="rounded-full bg-surface-container-high px-2 py-0.5 text-[10px] text-on-surface-variant"
              >
                {d}
              </span>
            ))}
          </div>
        )}
      </button>

      <div className="flex items-center justify-end gap-1 border-t border-outline-variant/25 bg-surface-container-low px-3 py-2">
        <button
          type="button"
          onClick={onDuplicate}
          title="复制人格"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
        >
          <Copy className="h-3 w-3" /> 复制
        </button>
        <button
          type="button"
          onClick={onExport}
          title="导出 JSON"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
        >
          <Download className="h-3 w-3" /> 导出
        </button>
      </div>
    </div>
  );
});
