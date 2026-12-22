import React, { useState } from 'react';
import { BookOpen, Check, ChevronDown, ChevronUp } from 'lucide-react';
import { asText } from '@/lib/render';
import type { ForgedSkillDraft } from '@/types/creativeBundle';

interface ForgedSkillDraftCardProps {
  skill: ForgedSkillDraft;
  onChange: (next: ForgedSkillDraft) => void;
}

/**
 * TypeForge 与 PersonaForge 右侧共用的「AI 生成的新 Skill 草案（SKILL.md）」卡片。
 * 用户可勾选是否随类型/人格一并原子落盘，并直接修改名称、触发时机与方法论正文。
 */
export function ForgedSkillDraftCard({ skill, onChange }: ForgedSkillDraftCardProps) {
  const [expanded, setExpanded] = useState(false);
  const selected = skill.selected !== false;

  return (
    <div
      data-testid={`forged-skill-card-${skill.id}`}
      className={`rounded-xl border p-3 transition ${
        selected
          ? 'border-primary/45 bg-primary/5'
          : 'border-outline-variant/50 bg-surface opacity-70'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <button
            type="button"
            onClick={() => onChange({ ...skill, selected: !selected })}
            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
              selected
                ? 'border-primary bg-primary text-on-primary'
                : 'border-outline-variant bg-surface text-transparent'
            }`}
            title={selected ? '将随保存原子落盘此 SKILL.md' : '点击勾选以保存此 SKILL.md'}
          >
            <Check className="h-3 w-3" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <BookOpen className="h-3.5 w-3.5 text-primary shrink-0" />
              <span className="truncate text-xs font-semibold text-on-surface">
                {asText(skill.name || skill.id)}
              </span>
              <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] text-primary">
                AI 新建 SKILL.md
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-on-surface-variant">
              {asText(skill.summary || skill.trigger_when || skill.id)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-0.5 text-[11px] text-primary hover:underline shrink-0"
        >
          {expanded ? '收起' : '编辑正文'}
          {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      </div>

      {expanded && (
        <div className="mt-3 space-y-2 border-t border-outline-variant/30 pt-2.5">
          <input
            value={asText(skill.name)}
            onChange={(e) => onChange({ ...skill, name: e.target.value })}
            placeholder="Skill 名称"
            className="w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-xs text-on-surface outline-none focus:border-primary"
          />
          <input
            value={asText(skill.trigger_when)}
            onChange={(e) => onChange({ ...skill, trigger_when: e.target.value })}
            placeholder="触发时机（trigger_when）"
            className="w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-xs text-on-surface outline-none focus:border-primary"
          />
          <textarea
            rows={5}
            value={asText(skill.playbook_md)}
            onChange={(e) => onChange({ ...skill, playbook_md: e.target.value })}
            placeholder="# SKILL.md 方法论正文..."
            className="w-full rounded-lg border border-outline-variant bg-surface p-2 font-mono text-[11px] text-on-surface outline-none focus:border-primary"
          />
        </div>
      )}
    </div>
  );
}
