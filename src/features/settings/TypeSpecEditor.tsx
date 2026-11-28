import { useEffect, useMemo, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import {
  IDENTITY_SLOTS,
  SLOT_LABELS,
  STAGE_SLOTS,
  typeMakerApi,
  type Deformation,
  type ParamRule,
  type PromptSlot,
  type ResolveResult,
  type SignatureTrait,
  type SpecIssue,
  type TypeDefinition,
} from '@/services/api/typeMaker';

const MODES: ParamRule['mode'][] = ['floor', 'ceiling', 'exact', 'forbid', 'require'];
const TRAIT_MODES: SignatureTrait['mode'][] = ['require_ge', 'require_le', 'require_between'];

function emptyRule(): ParamRule {
  return { key: '', mode: 'floor', value: 0, reason: '', enforce: 'soft' };
}

function emptyTrait(): SignatureTrait {
  return { name: '', mode: 'require_ge', value: 0, enforce: 'soft', reason: '' };
}

interface Props {
  typeId: string;
  onClose: () => void;
  onSaved?: () => void;
}

/**
 * 类型规范编辑器（PRD Part I F11 / F-01/F-02）。
 *
 * 三块：身份层 3 槽位（genre 必填）、阶段层 7 槽位、参数规则 + 指标。
 * 保存前先 `validate`（悬空数字/指标矛盾），再 `resolve` 看冲突与类型变形；
 * **`type_deformation` 时不提供"豁免"按钮**，只给"按规范调整"。
 */
export function TypeSpecEditor({ typeId, onClose, onSaved }: Props) {
  useTranslation();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [definition, setDefinition] = useState<TypeDefinition | null>(null);
  const [prompts, setPrompts] = useState<Record<string, PromptSlot>>({});
  const [rules, setRules] = useState<ParamRule[]>([]);
  const [traits, setTraits] = useState<SignatureTrait[]>([]);
  const [errors, setErrors] = useState<SpecIssue[]>([]);
  const [warnings, setWarnings] = useState<SpecIssue[]>([]);
  const [resolution, setResolution] = useState<ResolveResult | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await typeMakerApi.get(typeId);
        if (!alive) return;
        setDefinition(data);
        setPrompts(data.prompts ?? {});
        setRules(data.param_rules ?? []);
        setTraits(data.signature_traits ?? []);
      } catch {
        if (alive) setNotice(i18nT('settingsPanels.k_4c1d5f24'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [typeId]);

  const payload = useMemo(
    () => ({
      ...(definition ?? {}),
      id: typeId,
      prompts,
      param_rules: rules,
      signature_traits: traits,
    }),
    [definition, typeId, prompts, rules, traits],
  );

  const totalChars = useMemo(
    () => Object.values(prompts).reduce((sum, slot) => sum + (slot?.text?.length ?? 0), 0),
    [prompts],
  );

  const updateSlot = (key: string, text: string) => {
    setPrompts((current) => ({ ...current, [key]: { ...(current[key] ?? {}), text } }));
  };

  const runValidate = async () => {
    setNotice('');
    try {
      const result = await typeMakerApi.validate(payload as Partial<TypeDefinition>);
      setErrors(result.errors ?? []);
      setWarnings(result.warnings ?? []);
      setResolution(null);
    } catch {
      setNotice(i18nT('settingsPanels.k_52bc7258'));
    }
  };

  const runResolve = async () => {
    setNotice('');
    try {
      const result = await typeMakerApi.resolve({
        ...(payload as Partial<TypeDefinition>),
        user_params: {},
      });
      setResolution(result);
      setErrors([]);
      setWarnings([]);
    } catch {
      setNotice(i18nT('settingsPanels.k_24704d7c'));
    }
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setNotice('');
    try {
      const validation = await typeMakerApi.validate(payload as Partial<TypeDefinition>);
      if (!validation.ok) {
        setErrors(validation.errors ?? []);
        setWarnings(validation.warnings ?? []);
        setNotice(i18nT('settingsPanels.k_0e6125e7'));
        return;
      }
      await typeMakerApi.update(typeId, payload as Partial<TypeDefinition>);
      onSaved?.();
      onClose();
    } catch {
      setNotice(i18nT('settingsPanels.k_22b5cb15'));
    } finally {
      setSaving(false);
    }
  };

  const deformation: Deformation | null = resolution?.deformation ?? null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        className="w-full max-w-3xl max-h-[86vh] overflow-y-auto bg-surface-container border border-outline-variant/40 rounded-cw-lg p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-title-sm font-semibold text-on-surface">{i18nT('settingsPanels.k_fb227d89')} {typeId}</h3>
          <span className="font-mono text-caption text-on-surface-variant">{totalChars} / 4000 chars</span>
        </div>

        {notice && (
          <div className="bg-error/10 border border-error/30 rounded-cw-sm px-3 py-2 mb-3">
            <span className="font-mono text-caption text-error">{notice}</span>
          </div>
        )}

        {loading ? (
          <p className="text-label-sm text-on-surface-variant py-4">{i18nT('settingsPanels.k_f950213a')}</p>
        ) : (
          <div className="space-y-5">
            <section>
              <p className="text-label text-on-surface-variant mb-1.5">{i18nT('settingsPanels.k_a680c80a')}</p>
              <div className="space-y-2">
                {IDENTITY_SLOTS.map((key) => (
                  <label key={key} className="block">
                    <span className="font-mono text-caption text-on-surface-variant">{SLOT_LABELS[key]}</span>
                    <textarea
                      aria-label={`slot-${key}`}
                      value={prompts[key]?.text ?? ''}
                      onChange={(event) => updateSlot(key, event.target.value)}
                      rows={key === 'genre' ? 3 : 2}
                      className="mt-1 w-full bg-surface rounded-cw-xs px-2.5 py-2 text-label-sm text-on-surface border border-outline-variant/40 focus:border-primary outline-none"
                      placeholder={key === 'genre' ? i18nT('settingsPanels.k_aaf9fdaa') : ''}
                    />
                  </label>
                ))}
              </div>
            </section>

            <section>
              <p className="text-label text-on-surface-variant mb-1.5">{i18nT('settingsPanels.k_27cfa977')}</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {STAGE_SLOTS.map((key) => (
                  <label key={key} className="block">
                    <span className="font-mono text-caption text-on-surface-variant">{SLOT_LABELS[key]}</span>
                    <textarea
                      aria-label={`slot-${key}`}
                      value={prompts[key]?.text ?? ''}
                      onChange={(event) => updateSlot(key, event.target.value)}
                      rows={2}
                      className="mt-1 w-full bg-surface rounded-cw-xs px-2.5 py-2 text-label-sm text-on-surface border border-outline-variant/40 focus:border-primary outline-none"
                    />
                  </label>
                ))}
              </div>
            </section>

            <section>
              <div className="flex items-center justify-between mb-1.5">
                <p className="text-label text-on-surface-variant">{i18nT('settingsPanels.k_51544abd')}</p>
                <Button size="sm" variant="outline" onClick={() => setRules((current) => [...current, emptyRule()])}>
                  {i18nT('settingsPanels.k_d2fc3228')} </Button>
              </div>
              {rules.length === 0 ? (
                <p className="font-mono text-caption text-on-surface-variant">{i18nT('settingsPanels.k_a0fee6b0')}</p>
              ) : (
                <div className="space-y-2">
                  {rules.map((rule, index) => (
                    <div key={index} className="grid grid-cols-12 gap-1.5 items-center">
                      <input aria-label={`rule-key-${index}`} value={rule.key}
                        onChange={(event) => setRules((c) => c.map((r, i) => (i === index ? { ...r, key: event.target.value } : r)))}
                        placeholder="min_shot_ms"
                        className="col-span-3 bg-surface rounded-cw-xs px-2 py-1.5 font-mono text-caption" />
                      <select aria-label={`rule-mode-${index}`} value={rule.mode}
                        onChange={(event) => setRules((c) => c.map((r, i) => (i === index ? { ...r, mode: event.target.value as ParamRule['mode'] } : r)))}
                        className="col-span-2 bg-surface rounded-cw-xs px-1 py-1.5 font-mono text-caption">
                        {MODES.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
                      </select>
                      <input aria-label={`rule-value-${index}`} value={String(rule.value)}
                        onChange={(event) => setRules((c) => c.map((r, i) => (i === index ? { ...r, value: Number(event.target.value) || 0 } : r)))}
                        className="col-span-2 bg-surface rounded-cw-xs px-2 py-1.5 font-mono text-caption" />
                      <select aria-label={`rule-enforce-${index}`} value={rule.enforce}
                        onChange={(event) => setRules((c) => c.map((r, i) => (i === index ? { ...r, enforce: event.target.value as ParamRule['enforce'] } : r)))}
                        className="col-span-2 bg-surface rounded-cw-xs px-1 py-1.5 font-mono text-caption">
                        <option value="soft">soft</option>
                        <option value="strict">strict</option>
                      </select>
                      <button aria-label={`rule-remove-${index}`}
                        onClick={() => setRules((c) => c.filter((_, i) => i !== index))}
                        className="col-span-1 text-on-surface-variant hover:text-error cursor-pointer text-caption">{i18nT('settingsPanels.k_38cadf48')}</button>
                      <input aria-label={`rule-reason-${index}`} value={rule.reason}
                        onChange={(event) => setRules((c) => c.map((r, i) => (i === index ? { ...r, reason: event.target.value } : r)))}
                        placeholder={i18nT('settingsPanels.k_05d7b9f9')}
                        className="col-span-12 bg-surface rounded-cw-xs px-2 py-1.5 text-caption" />
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section>
              <div className="flex items-center justify-between mb-1.5">
                <p className="text-label text-on-surface-variant">{i18nT('settingsPanels.k_f11217e3')}</p>
                <Button size="sm" variant="outline" onClick={() => setTraits((current) => [...current, emptyTrait()])}>
                  {i18nT('settingsPanels.k_b252e2ac')} </Button>
              </div>
              {traits.length === 0 ? (
                <p className="font-mono text-caption text-on-surface-variant">{i18nT('settingsPanels.k_e8bd1b5b')}</p>
              ) : (
                <div className="space-y-2">
                  {traits.map((trait, index) => (
                    <div key={index} className="grid grid-cols-12 gap-1.5 items-center">
                      <input aria-label={`trait-name-${index}`} value={trait.name}
                        onChange={(event) => setTraits((c) => c.map((t, i) => (i === index ? { ...t, name: event.target.value } : t)))}
                        placeholder="avg_shot_ms"
                        className="col-span-3 bg-surface rounded-cw-xs px-2 py-1.5 font-mono text-caption" />
                      <select aria-label={`trait-mode-${index}`} value={trait.mode}
                        onChange={(event) => setTraits((c) => c.map((t, i) => (i === index ? { ...t, mode: event.target.value as SignatureTrait['mode'] } : t)))}
                        className="col-span-3 bg-surface rounded-cw-xs px-1 py-1.5 font-mono text-caption">
                        {TRAIT_MODES.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
                      </select>
                      <input aria-label={`trait-value-${index}`} value={String(trait.value)}
                        onChange={(event) => setTraits((c) => c.map((t, i) => (i === index ? { ...t, value: Number(event.target.value) || 0 } : t)))}
                        className="col-span-2 bg-surface rounded-cw-xs px-2 py-1.5 font-mono text-caption" />
                      <select aria-label={`trait-enforce-${index}`} value={trait.enforce}
                        onChange={(event) => setTraits((c) => c.map((t, i) => (i === index ? { ...t, enforce: event.target.value as SignatureTrait['enforce'] } : t)))}
                        className="col-span-2 bg-surface rounded-cw-xs px-1 py-1.5 font-mono text-caption">
                        <option value="soft">soft</option>
                        <option value="strict">strict</option>
                      </select>
                      <button aria-label={`trait-remove-${index}`}
                        onClick={() => setTraits((c) => c.filter((_, i) => i !== index))}
                        className="col-span-1 text-on-surface-variant hover:text-error cursor-pointer text-caption">{i18nT('settingsPanels.k_38cadf48')}</button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {(errors.length > 0 || warnings.length > 0) && (
              <section className="space-y-1">
                {errors.map((issue) => (
                  <div key={`${issue.code}-${issue.message}`} className="bg-error/10 border border-error/30 rounded-cw-xs px-2.5 py-1.5">
                    <span className="font-mono text-caption text-error">✗ {issue.code}: {issue.message}</span>
                  </div>
                ))}
                {warnings.map((issue) => (
                  <div key={`w-${issue.code}-${issue.message}`} className="bg-warning/10 border border-warning/30 rounded-cw-xs px-2.5 py-1.5">
                    <span className="font-mono text-caption text-warning">! {issue.code}: {issue.message}</span>
                  </div>
                ))}
              </section>
            )}

            {deformation && (
              <section className="bg-error/10 border border-error/40 rounded-cw-sm px-3 py-2.5">
                <p className="text-label-sm text-error font-semibold mb-1">{i18nT('settingsPanels.k_7c5a6d9e')}</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {deformation.reasons.map((reason) => (
                    <li key={reason} className="font-mono text-caption text-error">{reason}</li>
                  ))}
                </ul>
                <p className="font-mono text-caption text-on-surface-variant mt-1.5">
                  {i18nT('settingsPanels.k_264b543d')} </p>
              </section>
            )}

            {resolution && !deformation && (
              <section className="space-y-1">
                <p className="text-label text-on-surface-variant">{i18nT('settingsPanels.k_8af352bf')}</p>
                {resolution.conflicts.length === 0 ? (
                  <p className="font-mono text-caption text-on-surface-variant">{i18nT('settingsPanels.k_2df67bca')}</p>
                ) : (
                  resolution.conflicts.map((conflict) => (
                    <div key={`${conflict.code}-${conflict.key}`} className="font-mono text-caption text-warning">
                      [{conflict.code}] {conflict.message}
                    </div>
                  ))
                )}
                {resolution.dropped_slots.length > 0 && (
                  <p className="font-mono text-caption text-on-surface-variant">
                    {i18nT('settingsPanels.k_cf87a847')}{resolution.dropped_slots.join(', ')}
                  </p>
                )}
              </section>
            )}
          </div>
        )}

        <div className="flex gap-2 mt-5">
          <Button variant="outline" size="sm" onClick={runValidate}>{i18nT('settingsPanels.k_20feecea')}</Button>
          <Button variant="outline" size="sm" onClick={runResolve}>{i18nT('settingsPanels.k_8af352bf')}</Button>
          <div className="flex-1" />
          <Button variant="outline" size="sm" onClick={onClose}>{i18nT('common.cancel')}</Button>
          <Button size="sm" onClick={save} disabled={saving}>{saving ? i18nT('settingsPanels.k_6644f061') : i18nT('settingsPanels.k_be017f78')}</Button>
        </div>
      </div>
    </div>
  );
}

export default TypeSpecEditor;
