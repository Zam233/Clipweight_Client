import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Plus, Search, X } from 'lucide-react';
import { asText, textList } from '@/lib/render';
import { creativeAssetsApi } from '@/services/api/creativeAssets';
import type {
  CreativeSkillCreateInput,
  CreativeSkillDetail,
  CreativeSkillSummary,
  SkillScope,
} from '@/types/creativeBundle';

const SCOPE_OPTIONS: Array<{ value: SkillScope; label: string }> = [
  { value: 'master', label: '主导演' },
  { value: 'structure', label: '结构叙事' },
  { value: 'material', label: '素材检索' },
  { value: 'edit', label: '剪辑节奏' },
  { value: 'animation', label: '动画视效' },
  { value: 'audio', label: '音频配乐' },
  { value: 'quality', label: '质检审片' },
];

interface SkillPickerDrawerProps {
  open: boolean;
  onClose: () => void;
  skills: CreativeSkillSummary[];
  selectedIds: string[];
  onToggleSkill: (skillId: string) => void;
  onSkillCreated?: (skill: CreativeSkillSummary) => void;
  initialInspectId?: string | null;
  readOnly?: boolean;
}

/**
 * 声明式 CreativeSkill（SKILL.md）查看、挂载与用户自建抽屉。
 */
export function SkillPickerDrawer({
  open,
  onClose,
  skills,
  selectedIds,
  onToggleSkill,
  onSkillCreated,
  initialInspectId = null,
  readOnly = false,
}: SkillPickerDrawerProps) {
  const [query, setQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<string>('');
  const [activeId, setActiveId] = useState<string | null>(initialInspectId);
  const [detail, setDetail] = useState<CreativeSkillDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [creating, setCreating] = useState(false);

  // 新建自定义 Skill 表单
  const [newId, setNewId] = useState('');
  const [newName, setNewName] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newTrigger, setNewTrigger] = useState('');
  const [newScopes, setNewScopes] = useState<SkillScope[]>(['master']);
  const [newPlaybook, setNewPlaybook] = useState('');
  const [createError, setCreateError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setActiveId(initialInspectId ?? skills[0]?.id ?? null);
      setCreating(false);
      setCreateError('');
    }
  }, [open, initialInspectId, skills]);

  useEffect(() => {
    if (!open || !activeId || creating) return;
    let alive = true;
    setLoadingDetail(true);
    creativeAssetsApi
      .getSkill(activeId)
      .then((res) => {
        if (alive) setDetail(res);
      })
      .catch(() => {
        if (alive) setDetail(null);
      })
      .finally(() => {
        if (alive) setLoadingDetail(false);
      });
    return () => {
      alive = false;
    };
  }, [open, activeId, creating]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return skills.filter((s) => {
      if (scopeFilter && !s.scope.includes(scopeFilter as SkillScope)) return false;
      if (!q) return true;
      const hay = `${s.id} ${s.name} ${s.summary} ${s.tags.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [skills, query, scopeFilter]);

  if (!open) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');
    const payload: CreativeSkillCreateInput = {
      id: newId.trim().toLowerCase(),
      name: newName.trim(),
      summary: newSummary.trim(),
      trigger_when: newTrigger.trim(),
      scope: newScopes.length > 0 ? newScopes : ['master'],
      playbook_md: newPlaybook.trim(),
    };
    if (!payload.id || !payload.name) {
      setCreateError('请填写合法的英文 ID 与中文名称');
      return;
    }
    setSubmitting(true);
    try {
      const created = await creativeAssetsApi.createSkill(payload);
      onSkillCreated?.(created);
      if (!selectedIds.includes(created.id)) {
        onToggleSkill(created.id);
      }
      setCreating(false);
      setActiveId(created.id);
      setDetail(created);
      setNewId('');
      setNewName('');
      setNewSummary('');
      setNewTrigger('');
      setNewPlaybook('');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : '创建 Skill 失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
      data-testid="skill-picker-drawer"
    >
      <div className="flex h-full w-full max-w-4xl flex-col border-l border-outline-variant bg-surface shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-outline-variant px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-4 w-4 text-primary" />
            <div>
              <h3 className="text-sm font-semibold text-on-surface">
                创作方法论 Skill 库（SKILL.md）
              </h3>
              <p className="text-[11px] text-on-surface-variant">
                选择要挂载的方法论技能，主/子 Agent 将在匹配场景按需渐进式读取正文
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!readOnly && (
              <button
                type="button"
                onClick={() => setCreating((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20"
              >
                <Plus className="h-3.5 w-3.5" />
                {creating ? '返回浏览' : '新建自定义 Skill'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
              aria-label="关闭 Skill 抽屉"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-12">
          {/* 左侧目录 */}
          <div className="flex min-h-0 flex-col border-r border-outline-variant md:col-span-5">
            <div className="space-y-2 border-b border-outline-variant/60 p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-on-surface-variant" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索 Skill 名称、标签或场景..."
                  className="w-full rounded-lg border border-outline-variant bg-surface-container-low py-1.5 pl-8 pr-3 text-xs text-on-surface outline-none focus:border-primary"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setScopeFilter('')}
                  className={`rounded-md px-2 py-0.5 text-[11px] ${
                    !scopeFilter
                      ? 'bg-primary text-on-primary'
                      : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  全部
                </button>
                {SCOPE_OPTIONS.map((sc) => (
                  <button
                    key={sc.value}
                    type="button"
                    onClick={() => setScopeFilter(sc.value === scopeFilter ? '' : sc.value)}
                    className={`rounded-md px-2 py-0.5 text-[11px] ${
                      scopeFilter === sc.value
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
              {filtered.map((s) => {
                const checked = selectedIds.includes(s.id);
                const isActive = !creating && activeId === s.id;
                return (
                  <div
                    key={s.id}
                    onClick={() => {
                      setCreating(false);
                      setActiveId(s.id);
                    }}
                    className={`cursor-pointer rounded-xl border p-2.5 transition ${
                      isActive
                        ? 'border-primary bg-primary/8'
                        : 'border-outline-variant/50 bg-surface-container-low hover:border-outline'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-on-surface">
                          {asText(s.name)}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-[11px] text-on-surface-variant">
                          {asText(s.summary)}
                        </div>
                      </div>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onToggleSkill(s.id);
                          }}
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition ${
                            checked
                              ? 'border-primary bg-primary text-on-primary'
                              : 'border-outline-variant bg-surface text-transparent hover:border-primary'
                          }`}
                          title={checked ? '取消挂载' : '挂载此 Skill'}
                        >
                          <Check className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      <span className="rounded bg-surface-container-high px-1.5 py-0.5 text-[10px] text-on-surface-variant">
                        {s.source === 'user_forged' ? '自建' : '内置'}
                      </span>
                      {textList(s.tags)
                        .slice(0, 3)
                        .map((tag) => (
                          <span
                            key={`${s.id}-${tag}`}
                            className="rounded bg-surface-container px-1.5 py-0.5 text-[10px] text-on-surface-variant"
                          >
                            {tag}
                          </span>
                        ))}
                    </div>
                  </div>
                );
              })}
              {filtered.length === 0 && (
                <div className="py-10 text-center text-xs text-on-surface-variant">
                  没有匹配的 Skill
                </div>
              )}
            </div>
          </div>

          {/* 右侧正文阅读 / 新建表单 */}
          <div className="min-h-0 overflow-y-auto p-5 md:col-span-7">
            {creating ? (
              <form onSubmit={handleCreate} className="space-y-3.5">
                <h4 className="text-sm font-semibold text-on-surface">新建声明式 SKILL.md</h4>
                {createError && (
                  <div className="rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error">
                    {createError}
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs">
                    <span className="text-on-surface-variant">Skill ID（小写字母/数字/下划线）*</span>
                    <input
                      value={newId}
                      onChange={(e) => setNewId(e.target.value)}
                      placeholder="e.g. my_hook_rhythm"
                      className="w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 text-xs text-on-surface outline-none focus:border-primary"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-on-surface-variant">展示名称 *</span>
                    <input
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="例如：我的 3 秒黄金钩子法"
                      className="w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 text-xs text-on-surface outline-none focus:border-primary"
                    />
                  </label>
                </div>
                <label className="block space-y-1 text-xs">
                  <span className="text-on-surface-variant">一句话职责摘要</span>
                  <input
                    value={newSummary}
                    onChange={(e) => setNewSummary(e.target.value)}
                    placeholder="供主 Agent 目录列表一眼看懂何时调用"
                    className="w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 text-xs text-on-surface outline-none focus:border-primary"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="text-on-surface-variant">触发时机（trigger_when）</span>
                  <input
                    value={newTrigger}
                    onChange={(e) => setNewTrigger(e.target.value)}
                    placeholder="例如：制作科技商业深度解析视频开头与转折段落时"
                    className="w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 text-xs text-on-surface outline-none focus:border-primary"
                  />
                </label>
                <div className="space-y-1 text-xs">
                  <span className="text-on-surface-variant">适用 Agent 角色</span>
                  <div className="flex flex-wrap gap-1.5">
                    {SCOPE_OPTIONS.map((sc) => {
                      const on = newScopes.includes(sc.value);
                      return (
                        <button
                          key={sc.value}
                          type="button"
                          onClick={() =>
                            setNewScopes((prev) =>
                              on ? prev.filter((x) => x !== sc.value) : [...prev, sc.value],
                            )
                          }
                          className={`rounded-lg border px-2.5 py-1 text-[11px] ${
                            on
                              ? 'border-primary bg-primary/15 text-primary'
                              : 'border-outline-variant text-on-surface-variant'
                          }`}
                        >
                          {sc.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <label className="block space-y-1 text-xs">
                  <span className="text-on-surface-variant">方法论正文（Markdown）</span>
                  <textarea
                    rows={10}
                    value={newPlaybook}
                    onChange={(e) => setNewPlaybook(e.target.value)}
                    placeholder="# 核心法则&#10;1. 开场直抛反常识结论..."
                    className="w-full rounded-lg border border-outline-variant bg-surface-container-low p-3 font-mono text-xs text-on-surface outline-none focus:border-primary"
                  />
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCreating(false)}
                    className="rounded-lg border border-outline-variant px-3 py-1.5 text-xs text-on-surface-variant hover:text-on-surface"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-lg bg-primary px-4 py-1.5 text-xs font-medium text-on-primary hover:opacity-90 disabled:opacity-50"
                  >
                    {submitting ? '保存中...' : '保存并挂载'}
                  </button>
                </div>
              </form>
            ) : loadingDetail ? (
              <div className="py-12 text-center text-xs text-on-surface-variant">正在读取 SKILL.md...</div>
            ) : detail ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3 border-b border-outline-variant/60 pb-3">
                  <div>
                    <h4 className="text-base font-semibold text-on-surface">{asText(detail.name)}</h4>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-on-surface-variant">
                      <code className="rounded bg-surface-container px-1.5 py-0.5 text-[10px]">
                        {asText(detail.id)}
                      </code>
                      <span>·</span>
                      <span>适用：{textList(detail.scope).join(' / ')}</span>
                    </div>
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => onToggleSkill(detail.id)}
                      className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium ${
                        selectedIds.includes(detail.id)
                          ? 'border border-outline-variant bg-surface-container text-on-surface'
                          : 'bg-primary text-on-primary'
                      }`}
                    >
                      {selectedIds.includes(detail.id) ? '已挂载（点击取消）' : '+ 挂载此 Skill'}
                    </button>
                  )}
                </div>

                {detail.trigger_when && (
                  <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-xs">
                    <div className="font-medium text-primary">触发时机（Trigger）</div>
                    <p className="mt-1 text-on-surface">{asText(detail.trigger_when)}</p>
                  </div>
                )}

                {detail.anti_patterns.length > 0 && (
                  <div className="rounded-xl border border-error/25 bg-error/5 p-3 text-xs">
                    <div className="font-medium text-error">反模式禁区</div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-on-surface">
                      {textList(detail.anti_patterns).map((ap, i) => (
                        <li key={i}>{ap}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-on-surface-variant">SKILL.md 方法论正文</div>
                  <pre className="whitespace-pre-wrap rounded-xl border border-outline-variant/60 bg-surface-container-low p-4 font-sans text-xs leading-relaxed text-on-surface">
                    {asText(detail.playbook_md) || '（无正文内容）'}
                  </pre>
                </div>
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-on-surface-variant">
                请从左侧选择一个 Skill 查看详细方法论
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
