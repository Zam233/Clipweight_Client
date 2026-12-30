/**
 * SlotIcon — 统一解析 `SLOT_ICON_WHITELIST` 全部 38 个图标（WP-1.2）。
 *
 * 替代 AppSidebar / SettingsLayout / TimelinePanel 各自维护残缺映射表的做法，
 * 确保插件声明白名单内任意图标时宿主都能准确渲染。
 */
import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Activity, AlertCircle, AudioLines, BarChart3, BookOpen, Boxes,
  Check, Circle, Clock, Database, Download, FileText, Film,
  FolderOpen, Gauge, GitBranch, Globe, Image, LayoutPanelLeft,
  Lightbulb, ListOrdered, Mic, Palette, Play, Puzzle, Scissors,
  Settings, SlidersHorizontal, Sparkles, Star, Tag, Terminal,
  Timer, Upload, Wand2, Waves, Wrench, Zap,
} from 'lucide-react';

export type SlotIconComponent = ComponentType<{ className?: string }>;

/** 受控复合图标：带清晰等宽「CLI」字样的圆角终端方框图标（零外部 SVG 注入风险）。 */
export function CliBadgeIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      data-testid="slot-icon-cli-badge"
      className={className}
    >
      <rect
        x="1"
        y="1"
        width="26"
        height="18"
        rx="4"
        stroke="currentColor"
        strokeWidth="1.75"
        fill="currentColor"
        fillOpacity="0.1"
      />
      <text
        x="14"
        y="13.5"
        textAnchor="middle"
        fill="currentColor"
        fontSize="9.2"
        fontWeight="700"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
        letterSpacing="0.4"
      >
        CLI
      </text>
    </svg>
  );
}

export const SLOT_ICON_MAP: Readonly<Record<string, SlotIconComponent>> = {
  Activity,
  AlertCircle,
  AudioLines,
  BookOpen,
  Boxes,
  ChartBar: BarChart3,
  Check,
  Circle,
  CliBadge: CliBadgeIcon,
  Clock,
  Database,
  Download,
  FileText,
  Film,
  FolderOpen,
  Gauge,
  GitBranch,
  Globe,
  Image,
  LayoutPanelLeft,
  Lightbulb,
  ListOrdered,
  Mic,
  Palette,
  Play,
  Puzzle,
  Scissors,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  Terminal,
  Timer,
  Upload,
  Wand2,
  Waves,
  Wrench,
  Zap,
};

export function resolveSlotIcon(
  name?: string,
  fallback: SlotIconComponent = Puzzle as LucideIcon,
): SlotIconComponent {
  if (!name) return fallback;
  return SLOT_ICON_MAP[name] ?? fallback;
}

export function SlotIcon({
  name,
  badgeText,
  fallback = Puzzle as LucideIcon,
  className = 'w-4 h-4',
}: {
  name?: string;
  badgeText?: string;
  fallback?: SlotIconComponent;
  className?: string;
}) {
  const safeBadge = typeof badgeText === 'string'
    ? badgeText.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 4)
    : '';
  if (safeBadge && !name) {
    return (
      <span
        data-testid="slot-icon-badge-text"
        className="inline-flex items-center justify-center rounded-[4px] border border-current/70 bg-current/10 px-1 py-0.5 font-mono text-[9px] font-bold leading-none tracking-wider"
      >
        {safeBadge}
      </span>
    );
  }
  const Icon = resolveSlotIcon(name, fallback);
  return <Icon className={className} />;
}
