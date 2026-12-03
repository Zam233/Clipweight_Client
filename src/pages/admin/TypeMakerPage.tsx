import { useEffect, useMemo, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { ConsoleShell, ConsoleHeading } from './ConsoleShell';
import { typeMakerApi } from '@/services/api';
import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';
import {
  Plus, Copy, Trash2, Pencil, Film, Eye, X, SlidersHorizontal, ScanSearch, Sparkles,
} from 'lucide-react';
import type { GenreCheckResult, TypePreviewResult } from '@/services/api/typeMaker';
import { TypeSpecEditor } from '@/features/settings/TypeSpecEditor';

interface VideoType {
  id: string;
  name: string;
  shot_duration: string;      // e.g. "5-15s"
  transition: string;
  animation_density: string;
  cut_interval_ms: number;
  color: string;
  builtin: boolean;
}

/**
 * P2-26：把「后端不可达」与「404/400 业务错误」分开。
 * 旧实现所有失败都写死「后端不可达」，内置类型的 404 与真实离线无法区分。
 */
function apiErrorText(e: unknown, action: string): string {
  const err = e as {
    code?: string;
    response?: { status?: number; data?: { detail?: unknown } };
  };
  const status = err?.response?.status;
  const detail = err?.response?.data?.detail;
  if (err?.code === 'ERR_NETWORK' || err?.code === 'ECONNABORTED' || status === undefined) {
    return i18nT('admin_typeMaker.k_4eabd4ae', { v0: action });
  }
  if (typeof detail === 'string' && detail.trim()) return `${action}：${detail}`;
  if (status === 404) return i18nT('admin_typeMaker.k_190374db', { v0: action });
  if (status === 400) return i18nT('admin_typeMaker.k_c8a3ecf6', { v0: action });
  if (status === 409) return i18nT('admin_typeMaker.k_cfb1614e', { v0: action });
  return `${action}：HTTP ${status}`;
}

/**
 * TypeMakerPage — author video-type plugins. Each type is a card showing its
 * rhythmic signature (shot length / transition / animation density).
 * CRUD backed by /api/type-maker/* (built-in types are read-only).
 */
export function TypeMakerPage() {
  useTranslation();
  const navigate = useNavigate();
  const [types, setTypes] = useState<VideoType[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  // P10: 删除确认 / 预览结果
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [previewFor, setPreviewFor] = useState<{ id: string; name: string } | null>(null);
  const [previewResult, setPreviewResult] = useState<TypePreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [specFor, setSpecFor] = useState<string | null>(null);
  // V17：类型同一性复核（POST /api/type-maker/{id}/genre-check）
  const [genreFor, setGenreFor] = useState<{ id: string; name: string } | null>(null);
  const [genreTimeline, setGenreTimeline] = useState(SAMPLE_TIMELINE_JSON);
  const [genreUseJudge, setGenreUseJudge] = useState(false);
  const [genreResult, setGenreResult] = useState<GenreCheckResult | null>(null);
  const [genreError, setGenreError] = useState('');
  const [genreLoading, setGenreLoading] = useState(false);

  const reload = async () => {
    try {
      const list = await typeMakerApi.list();
      setTypes(normalize(list));
      setNotice('');
    } catch {
      setNotice(i18nT('settingsPanels.k_dfeb31df'));
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      await reload();
      if (alive) setLoading(false);
    })();
    return () => { alive = false; };
  }, []);

  const duplicate = async (t: VideoType) => {
    try {
      const definition = await typeMakerApi.get(t.id) as unknown as Record<string, unknown>;
      const newId = `${t.id}_copy_${Date.now().toString(36).slice(-4)}`;
      await typeMakerApi.create({
        ...definition,
        id: newId,
        name: i18nT('admin_typeMaker.k_84ac09e0', { v0: t.name }),
      } as never);
      await reload();
    } catch (e) {
      setNotice(apiErrorText(e, i18nT('admin_typeMaker.k_f2c6b516')));
    }
  };

  const remove = async (id: string) => {
    try {
      await typeMakerApi.remove(id);
      setTypes((ts) => ts.filter((t) => t.id !== id));
      setConfirmDelete(null);
    } catch (e) {
      setNotice(apiErrorText(e, i18nT('persona.k_72250c59')));
      setConfirmDelete(null);
    }
  };

  // P10: 预览 — 调用 /api/type-maker/preview 校验定义并展示节拍翻译
  const runPreview = async (t: VideoType) => {
    setPreviewLoading(true);
    setPreviewResult(null);
    setPreviewFor({ id: t.id, name: t.name });
    try {
      const definition = await typeMakerApi.get(t.id) as unknown as Parameters<typeof typeMakerApi.preview>[0];
      const result = await typeMakerApi.preview(definition);
      setPreviewResult(result);
    } catch (e) {
      setPreviewResult({ valid: false, errors: [apiErrorText(e, i18nT('admin_typeMaker.k_d285886c'))], shot_params: null as never, sample_translation: {} });
    } finally {
      setPreviewLoading(false);
    }
  };

  /** V17：类型同一性复核——把一段时间线 POST 给后端判"这像不像该类型"。 */
  const runGenreCheck = async () => {
    if (!genreFor) return;
    setGenreLoading(true);
    setGenreError('');
    setGenreResult(null);
    let timeline: unknown;
    try {
      timeline = JSON.parse(genreTimeline);
    } catch {
      setGenreError(i18nT('admin_typeMaker.k_a34433e0'));
      setGenreLoading(false);
      return;
    }
    try {
      const result = await typeMakerApi.genreCheck(genreFor.id, {
        timeline,
        ...(genreUseJudge ? { enable_genre_judge: true } : {}),
      });
      setGenreResult(result);
    } catch (err) {
      // 400 语义：时间线结构非法——把后端 detail 原样带出来，不吞异常
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setGenreError(detail ? i18nT('admin_typeMaker.k_72ba0f83', { v0: detail }) : i18nT('admin_typeMaker.k_af0c170b'));
    } finally {
      setGenreLoading(false);
    }
  };

  const addNew = async () => {
    const id = `custom_${Date.now().toString(36)}`;
    try {
      await typeMakerApi.create({
        id,
        name: i18nT('admin_typeMaker.k_78122846'),
        description: '',
        shot_params: { min_shot_sec: 1, max_shot_sec: 3, transition_type: 'cut', transition_duration_sec: 0.5, cut_on_beat: false },
      } as never);
      await reload();
      setEditing(id);
    } catch (e) {
      setNotice(apiErrorText(e, i18nT('admin_typeMaker.k_8ee577b5')));
    }
  };

  const commitEdit = async (t: VideoType) => {
    setEditing(null);
    try {
      const definition = await typeMakerApi.get(t.id) as unknown as Record<string, unknown>;
      const maxShot = Math.max(0.5, t.cut_interval_ms / 1000);
      const prevShot = (definition.shot_params ?? {}) as Record<string, unknown>;
      await typeMakerApi.update(t.id, {
        ...definition,
        id: t.id,
        name: t.name,
        shot_params: {
          ...prevShot,
          min_shot_sec: Math.max(0.3, maxShot / 3),
          max_shot_sec: maxShot,
        },
      } as never);
      await reload();
    } catch (e) {
      setNotice(apiErrorText(e, i18nT('settingsPanels.k_40525a73')));
    }
  };

  return (
    <ConsoleShell>
      <ConsoleHeading kicker="Authoring / Type Maker" title={i18nT('nav.consoleTypeMaker')}
        desc={i18nT('admin_typeMaker.k_2b51a976')} />

      {notice && (
        <div className="bg-error/10 border border-error/30 rounded-cw-sm px-3.5 py-2 mb-4 max-w-[900px]">
          <span className="font-mono text-caption text-error">{notice}</span>
        </div>
      )}

      <div className="flex items-center justify-between mb-5 max-w-[900px]">
        <p className="font-mono text-caption text-on-surface-variant">{types.length} TYPES DEFINED</p>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => navigate({ to: '/settings/type-maker/forge' })}><Sparkles className="w-3.5 h-3.5" /> {i18nT('settingsPanels.k_0e36a177')}</Button>
          <Button size="sm" onClick={addNew}><Plus className="w-3.5 h-3.5" /> {i18nT('admin_typeForge.k_ccbad76c')}</Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-[900px]">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-44 bg-surface-container rounded-cw-md animate-pulse" />)
        ) : (
          types.map((t) => (
            <TypeCard key={t.id} type={t} editing={editing === t.id}
              onOpen={() => navigate({ to: '/settings/type-maker/$typeId', params: { typeId: t.id } })}
              onEdit={() => (editing === t.id ? commitEdit(t) : setEditing(t.id))}
              onDuplicate={() => duplicate(t)}
              onPreview={() => runPreview(t)}
              onSpec={() => setSpecFor(t.id)}
              onGenre={() => {
                setGenreFor({ id: t.id, name: t.name });
                setGenreResult(null);
                setGenreError('');
              }}
              onRemove={() => setConfirmDelete(t.id)}
              onChange={(patch) => setTypes((ts) => ts.map((x) => (x.id === t.id ? { ...x, ...patch } : x)))} />
          ))
        )}
      </div>

      {/* P10: 删除确认弹层 */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setConfirmDelete(null)}>
          <div className="w-full max-w-sm bg-surface-container border border-outline-variant/40 rounded-cw-lg p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-title-sm font-semibold text-on-surface mb-1.5">{i18nT('admin_typeMaker.k_daf81d2b')}</h3>
            <p className="text-label-sm text-on-surface-variant mb-4">
              「{confirmDelete}{i18nT('admin_typeMaker.k_df51ac8d')} </p>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setConfirmDelete(null)}>{i18nT('common.cancel')}</Button>
              <Button className="flex-1" variant="destructive" onClick={() => remove(confirmDelete)}>
                <Trash2 className="w-4 h-4" /> {i18nT('admin_typeDetail.k_3c06abe1')} </Button>
            </div>
          </div>
        </div>
      )}

      {/* P10: 预览结果弹层 */}
      {previewFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => { setPreviewFor(null); setPreviewResult(null); }}>
          <div className="w-full max-w-lg max-h-[80vh] overflow-y-auto bg-surface-container border border-outline-variant/40 rounded-cw-lg p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-title-sm font-semibold text-on-surface">{i18nT('admin_typeMaker.k_1a8a2bed')} {previewFor.name}</h3>
              <button onClick={() => { setPreviewFor(null); setPreviewResult(null); }}
                className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {previewLoading ? (
              <p className="text-label-sm text-on-surface-variant py-4">{i18nT('admin_typeMaker.k_d3cd1ef6')}</p>
            ) : previewResult ? (
              <div className="space-y-3">
                <div className={cn('rounded-cw-xs px-3 py-2 text-label-sm',
                  previewResult.valid ? 'bg-success/10 text-success border border-success/30' : 'bg-error/10 text-error border border-error/30')}>
                  {previewResult.valid ? i18nT('admin_typeMaker.k_ad8f9b62') : `✗ ${(previewResult.errors ?? []).join('；') || i18nT('admin_typeMaker.k_2c093324')}`}
                </div>
                {previewResult.shot_params && (
                  <div className="grid grid-cols-2 gap-2 font-mono text-caption">
                    <Spec label={i18nT('admin_typeMaker.k_f8b52bb7')} value={`${previewResult.shot_params.min_shot_sec}-${previewResult.shot_params.max_shot_sec}s`} />
                    <Spec label={i18nT('admin_typeMaker.k_82b64f99')} value={previewResult.shot_params.transition_type} />
                  </div>
                )}
                {Object.keys(previewResult.sample_translation ?? {}).length > 0 && (
                  <div>
                    <p className="text-label text-on-surface-variant mb-1">{i18nT('admin_typeMaker.k_82c3ca07')}</p>
                    <pre className="bg-surface rounded-cw-xs p-2.5 text-caption font-mono text-on-surface overflow-x-auto max-h-48 overflow-y-auto">
                      {JSON.stringify(previewResult.sample_translation, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}
      {/* V17：类型同一性复核（L1 指标恒开；LLM 裁判需显式勾选，D7 默认关） */}
      {genreFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
          onClick={() => { setGenreFor(null); setGenreResult(null); }}>
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto bg-surface-container border border-outline-variant/40 rounded-cw-lg p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()} data-testid="genre-check-modal">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-title-sm font-semibold text-on-surface">{i18nT('admin_typeMaker.k_4b2d167c')} {genreFor.name}</h3>
              <button onClick={() => { setGenreFor(null); setGenreResult(null); }}
                className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-caption text-on-surface-variant mb-2 leading-relaxed">
              {i18nT('admin_typeMaker.k_7506292e')} <span className="font-mono">signature_traits</span> {i18nT('admin_typeMaker.k_09deb144')} </p>

            <label className="flex items-center gap-2 mb-2 cursor-pointer select-none">
              <input type="checkbox" checked={genreUseJudge}
                onChange={(e) => setGenreUseJudge(e.target.checked)}
                data-testid="genre-check-use-judge" className="cursor-pointer" />
              <span className="text-label-sm text-on-surface">{i18nT('admin_typeMaker.k_a41ea6ef')}</span>
            </label>

            <textarea
              value={genreTimeline}
              onChange={(e) => setGenreTimeline(e.target.value)}
              data-testid="genre-check-timeline"
              spellCheck={false}
              rows={8}
              className="w-full bg-surface rounded-cw-xs p-2.5 text-caption font-mono text-on-surface outline-none border border-outline-variant/40 focus:border-primary"
            />
            <div className="flex items-center gap-2 mt-2.5">
              <Button size="sm" onClick={runGenreCheck} disabled={genreLoading}>
                <ScanSearch className="w-3.5 h-3.5" /> {genreLoading ? i18nT('admin_typeMaker.k_1b221610') : i18nT('admin_typeMaker.k_74f707d3')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setGenreTimeline(SAMPLE_TIMELINE_JSON)}>
                {i18nT('admin_typeMaker.k_624a6e54')} </Button>
            </div>

            {genreError && (
              <div className="mt-3 bg-error/10 border border-error/30 rounded-cw-sm px-3 py-2"
                data-testid="genre-check-error">
                <span className="font-mono text-caption text-error">{genreError}</span>
              </div>
            )}

            {genreResult && (
              <div className="mt-4 space-y-3" data-testid="genre-check-result">
                <div className={cn('rounded-cw-xs px-3 py-2 text-label-sm border',
                  genreResult.ok
                    ? 'bg-success/10 text-success border-success/30'
                    : 'bg-error/10 text-error border-error/30')}>
                  {genreResult.ok ? '✓ ' : '✗ '}{genreResult.summary}
                </div>

                <div className="grid grid-cols-2 gap-2 font-mono text-caption">
                  <Spec label={i18nT('admin_typeMaker.k_e4e46c72')} value={genreResult.type_id} />
                  <Spec label={i18nT('admin_typeMaker.k_b40eb2f6')} value={String(genreResult.traits_declared)} />
                  <Spec label={i18nT('admin_typeMaker.k_3f946d01')} value={judgeLabel(genreResult.judge)} />
                  <Spec label={i18nT('admin_typeMaker.k_dc601329')} value={String(genreResult.mismatches.length)} />
                </div>

                {genreResult.traits.length > 0 && (
                  <div>
                    <p className="text-label text-on-surface-variant mb-1">{i18nT('admin_typeMaker.k_f3f2bbe9')}</p>
                    <ul className="space-y-1">
                      {genreResult.traits.map((trait) => (
                        <li key={trait.name} className="flex items-start gap-2 text-caption">
                          <span className={trait.passed ? 'text-success' : 'text-error'}>
                            {trait.passed ? '✓' : '✗'}
                          </span>
                          <span className="font-mono text-on-surface">
                            {trait.name}={formatNum(trait.value)}
                          </span>
                          <span className="text-on-surface-variant">
                            （{trait.mode} {formatNum(trait.threshold)}，{trait.enforce}）
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {(genreResult.mismatches.length > 0 || genreResult.warnings.length > 0) && (
                  <div>
                    <p className="text-label text-on-surface-variant mb-1">{i18nT('admin_typeMaker.k_be1c278f')}</p>
                    <ul className="space-y-1 text-caption text-on-surface">
                      {genreResult.mismatches.map((item) => (
                        <li key={item} className="text-error">• {item}</li>
                      ))}
                      {genreResult.warnings.map((item) => (
                        <li key={item} className="text-on-surface-variant">• {item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {genreResult.judge === 'mismatch' && (
                  <div className="bg-surface rounded-cw-xs p-2.5 text-caption" data-testid="genre-judge-detail">
                    <p className="text-label text-on-surface-variant mb-1">{i18nT('admin_typeMaker.k_0c8a3150')}</p>
                    <pre className="font-mono text-on-surface overflow-x-auto whitespace-pre-wrap">
                      {JSON.stringify(genreResult.judge_detail, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* F-01：类型规范编辑器（提示词槽位 + 参数规则 + 指标） */}
      {specFor && (
        <TypeSpecEditor
          typeId={specFor}
          onClose={() => setSpecFor(null)}
          onSaved={reload}
        />
      )}

    </ConsoleShell>
  );
}

function TypeCard({
  type, editing, onOpen, onEdit, onDuplicate, onPreview, onSpec, onGenre, onRemove, onChange,
}: {
  type: VideoType; editing: boolean; onOpen: () => void; onEdit: () => void; onDuplicate: () => void;
  onPreview: () => void; onSpec: () => void; onGenre: () => void; onRemove: () => void;
  onChange: (patch: Partial<VideoType>) => void;
}) {
  useTranslation();
  // rhythm bars derived from cut interval (lower interval = denser)
  const density = Math.max(1, Math.min(8, Math.round(8 - type.cut_interval_ms / 2000)));
  const bars = Array.from({ length: 10 }, (_, i) => ((i * 7 + density * 3) % 9) + 1);

  return (
    <div onClick={() => { if (!editing) onOpen(); }} className="relative cursor-pointer bg-surface-container border border-outline-variant/30 rounded-cw-md overflow-hidden
      hover:border-outline/60 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-black/20 transition-all duration-short3 group">
      <span className="absolute top-0 left-0 w-full h-[3px]" style={{ background: `linear-gradient(90deg, ${type.color}, transparent)` }} />

      <div className="px-4 pt-4 pb-3">
        <div className="flex items-start justify-between mb-2">
          <span className="w-9 h-9 rounded-cw-sm flex items-center justify-center" style={{ background: `${type.color}1A`, color: type.color }}>
            <Film className="w-4.5 h-4.5" />
          </span>
          <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-short3">
            <IconBtn title={i18nT('admin_typeMaker.k_de61aa8e')} onClick={onPreview}><Eye className="w-3.5 h-3.5" /></IconBtn>
            {/* V17：类型同一性复核——贴时间线干跑"这像不像该类型" */}
            <IconBtn title={i18nT('admin_typeMaker.k_e1b9584e')} onClick={onGenre}><ScanSearch className="w-3.5 h-3.5" /></IconBtn>
            {/* F-01：类型规范编辑（提示词/规则/指标），内置类型只读预览规范 */}
            <IconBtn title={i18nT('admin_typeMaker.k_92e2fec6')} onClick={onSpec}><SlidersHorizontal className="w-3.5 h-3.5" /></IconBtn>
            {/* P2-26: 内置类型不可编辑（后端 404）——隐藏编辑入口，改由「复制」派生 */}
            {!type.builtin && (
              <IconBtn title={i18nT('persona.k_a7f814c0')} onClick={onEdit}><Pencil className="w-3.5 h-3.5" /></IconBtn>
            )}
            <IconBtn title={i18nT('admin_scriptTools.k_4edd1d00')} onClick={onDuplicate}><Copy className="w-3.5 h-3.5" /></IconBtn>
            {!type.builtin && (
              <IconBtn title={i18nT('common.delete')} onClick={onRemove} danger><Trash2 className="w-3.5 h-3.5" /></IconBtn>
            )}
          </div>
        </div>

        {editing ? (
          <input value={type.name} onChange={(e) => onChange({ name: e.target.value })}
            className="w-full bg-surface rounded-cw-xs px-2 py-1 text-body-sm font-semibold text-on-surface outline-none border border-primary" />
        ) : (
          <h3 className="text-body-sm font-semibold text-on-surface">{type.name}</h3>
        )}
        <p className="font-mono text-caption text-on-surface-variant mt-0.5">{type.id}</p>
      </div>

      {/* rhythm signature */}
      <div className="px-4 pb-3">
        <div className="flex items-end gap-1 h-9 mb-2">
          {bars.map((b, i) => (
            <span key={i} className="flex-1 rounded-t-[2px] opacity-75 transition-all duration-short3 group-hover:opacity-100"
              style={{ height: `${(b / 9) * 100}%`, background: type.color }} />
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <Spec label={i18nT('admin_typeMaker.k_50675deb')} value={type.shot_duration} />
          <Spec label={i18nT('admin_typeMaker.k_82b64f99')} value={type.transition} />
          <Spec label={i18nT('admin_typeMaker.k_b94e109c')} value={type.animation_density} />
        </div>
      </div>

      {editing && (
        <div className="px-4 pb-4 space-y-2 border-t border-outline-variant/20 pt-3">
          <div className="flex items-center gap-2">
            <span className="text-label text-on-surface-variant w-20 shrink-0">{i18nT('admin_typeMaker.k_1f201240')}</span>
            <input type="range" min={300} max={15000} step={100} value={type.cut_interval_ms}
              onChange={(e) => onChange({ cut_interval_ms: Number(e.target.value) })}
              className="flex-1 accent-primary cursor-pointer" />
            <span className="font-mono text-caption text-primary w-14 text-right">{type.cut_interval_ms}ms</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** 裁判结论的展示文案（后端只会给这三个值，别的不猜）。 */
function judgeLabel(judge: string): string {
  if (judge === 'passed') return i18nT('admin_typeMaker.k_78340352');
  if (judge === 'mismatch') return i18nT('admin_typeMaker.k_80bff914');
  return i18nT('admin_typeMaker.k_644280c5');
}

function formatNum(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/**
 * 复核用的示例时间线：8 个 3s 镜头 + 每镜一句字幕（MV 形态）。
 * 只是**贴合素材**的样例，不写入任何地方；作者可以整段替换成自己的时间线。
 */
const SAMPLE_TIMELINE_JSON = JSON.stringify(
  {
    id: 'tl_genre_check_sample',
    width: 1080,
    height: 1920,
    fps: 30,
    duration_sec: 24,
    tracks: [
      {
        id: 'v',
        get name() { return i18nT('admin_typeMaker.k_fa4e33b6'); },
        kind: 'video',
        index: 0,
        clips: Array.from({ length: 8 }, (_, i) => ({
          id: `c${i}`,
          kind: 'video',
          asset_id: `a${i}`,
          track_id: 'v',
          start_sec: i * 3,
          duration_sec: 3,
          source_offset_sec: 0,
          speed: 1,
          volume: 1,
          opacity: 1,
          keyframes: [],
        })),
      },
      {
        id: 'cap',
        get name() { return i18nT('admin_typeMaker.k_aaa5f2e9'); },
        kind: 'caption',
        index: 1,
        clips: Array.from({ length: 8 }, (_, i) => ({
          id: `t${i}`,
          kind: 'caption',
          asset_id: '',
          track_id: 'cap',
          start_sec: i * 3,
          duration_sec: 3,
          source_offset_sec: 0,
          speed: 1,
          volume: 1,
          opacity: 1,
          keyframes: [],
          text: i18nT('admin_typeMaker.k_d4179530', { v0: i + 1 }),
        })),
      },
    ],
  },
  null,
  2,
);

function Spec({ label, value }: { label: string; value: string }) {
  useTranslation();  return (
    <div className="bg-surface rounded-cw-xs py-1.5 px-1">
      <p className="text-caption text-on-surface-variant">{label}</p>
      <p className="text-label-sm font-mono text-on-surface mt-0.5">{asText(value)}</p>
    </div>
  );
}

function IconBtn({ children, title, onClick, danger }: { children: React.ReactNode; title: string; onClick: () => void; danger?: boolean }) {
  useTranslation();
  return (
    <button title={title} onClick={onClick}
      className={cn('p-1.5 rounded-cw-xs transition-colors cursor-pointer',
        danger ? 'text-on-surface-variant hover:text-error hover:bg-error/10' : 'text-on-surface-variant hover:text-primary hover:bg-primary/10')}>
      {children}
    </button>
  );
}

function normalize(data: unknown): VideoType[] {
  if (Array.isArray(data)) {
    return data.map((d, i) => {
      const o = d as Record<string, unknown>;
      return {
        id: String(o.id ?? `type_${i}`),
        name: String(o.name ?? o.id ?? i18nT('admin_typeMaker.k_e4e46c72')),
        shot_duration: String(o.shot_duration ?? '3-8s'),
        transition: String(o.transition ?? i18nT('admin_typeMaker.k_96180841')),
        animation_density: String(o.animation_density ?? i18nT('persona.k_0869071c')),
        cut_interval_ms: Number(o.cut_interval_ms ?? 3000),
        color: ['#4F8CFF', '#FF6B6B', '#A855F7', '#34D399'][i % 4],
        builtin: Boolean(o.builtin),
      };
    });
  }
  return [];
}
