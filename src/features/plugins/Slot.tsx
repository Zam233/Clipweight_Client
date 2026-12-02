/**
 * D-2：通用 Slot 壳 —— 拉取并渲染指定插槽的插件贡献。
 *
 * 面板/分区类贡献复用现有 PluginLayoutRenderer（14 种控件 + UIAction），
 * 不重写；其余 slot 类型由各自的渲染器（D-3 逐点迁移时接入）扩展。
 */
import type { ReactNode } from 'react';
import { asText } from '@/lib/render';
import { PluginLayoutRenderer, type PluginOptionSource } from './PluginLayoutRenderer';
import { PluginBundleFrame } from './PluginBundleFrame';
import { usableContributions, type SlotName, type SlotVisibilityContext } from './slots';
import { usePluginSlots } from './usePluginSlots';

interface SlotProps {
  name: SlotName;
  /** 可见性求值上下文（visibleWhen 只读这些字段）。 */
  context?: SlotVisibilityContext;
  /** 无贡献时的占位（默认 null=不渲染任何东西）。 */
  fallback?: ReactNode;
  /** 面板类贡献的自定义渲染器（D-3 逐点接入）；缺省用 PluginLayoutRenderer。 */
  renderLayout?: (layout: NonNullable<ReturnType<typeof usePluginSlots>[number]['layout']>, title: string) => ReactNode;
  /** D-3g 等按宿主上下文过滤（如 props.section 的 payload.kinds）；缺省全通过。 */
  filter?: (contribution: import('./slots').SlotContribution) => boolean;
  /** 宿主提供的动态选项数据源（`UISelect.optionsFrom` 用它取选项）。 */
  optionSources?: Record<string, PluginOptionSource[]>;
  /** 控件值变化回调（宿主据此把插件控件接入业务流程）。 */
  onValuesChange?: (values: Record<string, unknown>) => void;
  /** C4：只读预览（管理页 UI 预览传 true）——不执行动作、不渲染外链图片。 */
  readOnly?: boolean;
}

export function Slot({ name, context = {}, fallback = null, renderLayout, filter, optionSources, onValuesChange, readOnly = false }: SlotProps) {
  const items = usePluginSlots(name);
  // C4：与其他消费方共用同一个可见性过滤（fail-closed 语义一致）。
  const visible = usableContributions(items, context, (c) => (filter ? filter(c) : true));
  if (visible.length === 0) return <>{fallback}</>;

  return (
    <>
      {visible.map((c) => {
        const itemKey = `${c.owner ?? ''}:${c.id}`;
        // M8：受信任 bundle 档——贡献带 payload.bundle 标记时由 iframe 沙箱承载
        // （可用性由后端 /bundle 门禁决定：未开启或缺签名即 403 空白）
        if ((c.payload as { bundle?: unknown } | undefined)?.bundle === true) {
          // C4 / B6：bundle 与代理必须按贡献**归属 owner**取档/路由，缺 owner 不渲染。
          if (!c.owner) return null;
          // PL-03：贡献 title 来自后端/插件，运行时可能是对象 → 直进 JSX 会整块白屏。
          const title = asText(c.title);
          return (
            <div key={itemKey} className="space-y-1">
              <div className="text-label-sm text-on-surface-variant">{title}</div>
              <PluginBundleFrame pluginId={c.owner} contributionId={c.id} title={title} />
            </div>
          );
        }
        if (c.layout) {
          const title = asText(c.title);
          if (renderLayout) return <div key={itemKey}>{renderLayout(c.layout, title)}</div>;
          return (
            <section key={itemKey} className="rounded-cw-md border border-outline-variant/30 overflow-hidden">
              <header className="px-3 py-2 bg-surface-container-high border-b border-outline-variant/20">
                <span className="text-label font-medium text-on-surface">{title}</span>
              </header>
              <div className="p-3">
                <PluginLayoutRenderer
                  key={itemKey}
                  layout={c.layout as never}
                  optionSources={optionSources}
                  onChange={onValuesChange}
                  owner={c.owner}
                  stateKey={itemKey}
                  contributionId={c.id}
                  readOnly={readOnly}
                />
              </div>
            </section>
          );
        }
        return null; // 非面板类贡献由对应 slot 渲染器消费（D-3）
      })}
    </>
  );
}

