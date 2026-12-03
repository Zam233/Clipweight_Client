/**
 * 子代理树（F6）。树形展示秘书 → 子代理，可取消。
 *
 * 取消语义：一次点击 + 二次确认（成本不退），取消后节点保留为 cancelled。
 */

import { useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, X } from 'lucide-react';

import { Badge, Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { SubagentNode } from '@/types/supervisor';

const STATUS_CN: Record<string, string> = {
  get pending() { return i18nT('feat_supervisor.k_f53b6800'); },
  get running() { return i18nT('admin_pipelineAdmin.k_59424970'); },
  get done() { return i18nT('admin_learning.k_e99b48a2'); },
  get failed() { return i18nT('export.k_3e3c8068'); },
  get cancelled() { return i18nT('export.k_a5ffdc95'); },
};

const STATUS_VARIANT: Record<string, 'default' | 'success' | 'warning' | 'error' | 'info'> = {
  pending: 'info',
  running: 'info',
  done: 'success',
  failed: 'error',
  cancelled: 'warning',
};

interface Props {
  nodes: SubagentNode[];
  onCancel?: (node: SubagentNode) => void;
  className?: string;
}

export function SubagentTree({ nodes, onCancel, className }: Props) {
  useTranslation();
  if (nodes.length === 0) {
    return (
      <p className={cn('text-caption text-on-surface-variant py-4', className)}>
        {i18nT('feat_supervisor.k_2e243b65')} </p>
    );
  }
  return (
    <ul className={cn('space-y-1.5', className)} aria-label={i18nT('feat_supervisor.k_544fa682')}>
      {nodes.map((node) => (
        <SubagentRow key={node.id} node={node} depth={0} onCancel={onCancel} />
      ))}
    </ul>
  );
}

function SubagentRow({
  node,
  depth,
  onCancel,
}: {
  node: SubagentNode;
  depth: number;
  onCancel?: (node: SubagentNode) => void;
}) {
  useTranslation();
  const [open, setOpen] = useState(depth === 0);
  const children = node.children ?? [];
  const hasChildren = children.length > 0;
  const cancellable = node.cancellable && !['done', 'failed', 'cancelled'].includes(node.status);

  return (
    <li>
      <div
        className="flex items-center gap-2 rounded-cw-sm border border-outline-variant/30 bg-surface-container/40 px-2.5 py-1.5"
        style={{ marginLeft: depth * 14 }}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={hasChildren ? i18nT('feat_supervisor.k_fbbf4cb5') : i18nT('feat_supervisor.k_2e35b805')}
          className="text-on-surface-variant"
          disabled={!hasChildren}
        >
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
        <span className="text-body-sm text-on-surface">{node.role}</span>
        <Badge variant={STATUS_VARIANT[node.status] ?? 'default'}>
          {STATUS_CN[node.status] ?? node.status}
        </Badge>
        {node.model?.model && (
          <span className="text-caption text-on-surface-variant truncate max-w-[140px]">
            {node.model.model}
          </span>
        )}
        <span className="ml-auto text-caption text-on-surface-variant">
          {node.duration_ms ? `${(node.duration_ms / 1000).toFixed(1)}s` : ''}
        </span>
        {cancellable && onCancel && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (window.confirm(i18nT('feat_supervisor.k_8280587c'))) onCancel(node);
            }}
            aria-label={i18nT('feat_supervisor.k_ea9daa7f', { v0: node.role })}
          >
            <X className="w-3 h-3" />
          </Button>
        )}
      </div>
      {open && node.last_output && (
        <p
          className="text-caption text-on-surface-variant mt-1"
          style={{ marginLeft: depth * 14 + 22 }}
        >
          {node.last_output}
        </p>
      )}
      {open && hasChildren && (
        <ul className="mt-1.5 space-y-1.5">
          {children.map((child) => (
            <SubagentRow key={child.id} node={child} depth={depth + 1} onCancel={onCancel} />
          ))}
        </ul>
      )}
    </li>
  );
}
