/**
 * SlotIcon — 统一解析 `SLOT_ICON_WHITELIST` 全部 38 个图标（WP-1.2）。
 *
 * 替代 AppSidebar / SettingsLayout / TimelinePanel 各自维护残缺映射表的做法，
 * 确保插件声明白名单内任意图标时宿主都能准确渲染。
 */
import type { LucideIcon } from 'lucide-react';
import {
  Activity, AlertCircle, AudioLines, BarChart3, BookOpen, Boxes,
  Check, Circle, Clock, Database, Download, FileText, Film,
  FolderOpen, Gauge, GitBranch, Globe, Image, LayoutPanelLeft,
  Lightbulb, ListOrdered, Mic, Palette, Play, Puzzle, Scissors,
  Settings, SlidersHorizontal, Sparkles, Star, Tag, Terminal,
  Timer, Upload, Wand2, Waves, Wrench, Zap,
} from 'lucide-react';

export const SLOT_ICON_MAP: Readonly<Record<string, LucideIcon>> = {
  Activity,
  AlertCircle,
  AudioLines,
  BookOpen,
  Boxes,
  ChartBar: BarChart3,
  Check,
  Circle,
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

export function resolveSlotIcon(name?: string, fallback: LucideIcon = Puzzle): LucideIcon {
  if (!name) return fallback;
  return SLOT_ICON_MAP[name] ?? fallback;
}

export function SlotIcon({
  name,
  fallback = Puzzle,
  className = 'w-4 h-4',
}: {
  name?: string;
  fallback?: LucideIcon;
  className?: string;
}) {
  const Icon = resolveSlotIcon(name, fallback);
  return <Icon className={className} />;
}
