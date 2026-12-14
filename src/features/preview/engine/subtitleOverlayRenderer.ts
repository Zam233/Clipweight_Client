/**
 * subtitleOverlayRenderer — Canvas 2D 字幕生产级渲染器 + 章节标签/章节卡叠层（S3-FE-3）。
 *
 * 严守不变量 #22：纯 Canvas 2D 安全绘制，绝不向主文档注入 HTML/脚本。
 * 完整对齐后端 ASS 样式：
 * - 总开关（enabled=false 立即隐藏，数据永久留存）
 * - 字体/字重/字号/每行最大字数折行、字色/描边(支持rgba)/描边宽、位置(bottom/high/top)+Y偏移
 * - 双语第二行（bilingual[lang]）
 * - 关键词高亮（换色 + 缩放倍率）
 * - 逐字高亮（按播放头时间与 words[] 逐字点亮，未读字压暗）
 * - 章节标签角标与章节卡过渡叠层
 */
import type {
  CaptionKeywordSpan,
  CaptionWordTiming,
  ChapterProductionConfig,
  Clip,
  SubtitleProductionConfig,
} from '@/types/timeline';
import { captionFontSize, resolveCaptionAnchorY, wrapCaptionLines } from '../captionLayout';

function quoteFont(family: string): string {
  const f = (family || 'Noto Sans SC').trim();
  if (!f) return "'Noto Sans SC', sans-serif";
  if (f.includes(',') || f.startsWith("'") || f.startsWith('"')) return f;
  return `'${f}', 'Noto Sans SC', sans-serif`;
}

function drawStyledSpan(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string,
  strokeColor: string,
  strokeWidth: number,
  alpha = 1,
): void {
  if (!text) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  if (strokeWidth > 0 && strokeColor) {
    ctx.lineWidth = strokeWidth * 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = strokeColor;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

export function drawProductionCaption(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  config: SubtitleProductionConfig,
  fx: number,
  fy: number,
  fw: number,
  fh: number,
  currentTimeSec: number,
): void {
  if (!config.enabled) return;
  const rawText = String(clip.text ?? '').trim();
  if (!rawText) return;

  const fontFamily = clip.font || config.font_family || 'Noto Sans SC';
  const fontWeight = clip.font_weight || String(config.font_weight || 700);
  const fontItalic = clip.font_italic ? 'italic' : 'normal';
  const baseFontPx = captionFontSize(clip.font_size ?? config.font_size ?? 60, fw, fh, 1);
  const fill = clip.font_color || config.font_color || '#FFFFFF';
  const strokeColor = clip.stroke_color || config.stroke_color || 'rgba(14, 20, 16, 0.9)';
  const strokeWidth = (clip.stroke_width ?? config.stroke_width ?? 2) * (Math.min(fw, fh) / 1080);

  const lines = wrapCaptionLines(rawText, config.max_chars_per_line || 18);
  const lineH = baseFontPx * 1.25;
  const anchorY = fy + resolveCaptionAnchorY(config.position, config.offset_y_px, fh, baseFontPx);
  const centerX = fx + fw / 2;

  const meta = (clip.metadata ?? {}) as Record<string, unknown>;
  const keywords = Array.isArray(meta.keywords) ? (meta.keywords as CaptionKeywordSpan[]) : [];
  const words = Array.isArray(meta.words) ? (meta.words as CaptionWordTiming[]) : [];
  const biMap = (meta.bilingual && typeof meta.bilingual === 'object' ? meta.bilingual : {}) as Record<string, string>;
  const biText = config.bilingual_lang !== 'off' ? String(biMap[config.bilingual_lang] ?? '').trim() : '';

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.font = `${fontItalic} ${fontWeight} ${baseFontPx}px ${quoteFont(fontFamily)}`;

  // 1. 逐字高亮模式
  if (config.word_highlight) {
    const localTime = currentTimeSec;
    const tokens = words.length > 0
      ? words
      : Array.from(rawText).map((ch, idx, arr) => {
          const step = Math.max(0.05, (clip.duration_sec || 1) / Math.max(1, arr.length));
          return { word: ch, start_sec: clip.start_sec + idx * step, end_sec: clip.start_sec + (idx + 1) * step };
        });
    const totalW = Math.min(fw * 0.9, tokens.reduce((acc, tk) => acc + ctx.measureText(tk.word).width, 0));
    let cursorX = centerX - totalW / 2;
    ctx.textAlign = 'left';
    for (const tk of tokens) {
      const spoken = localTime >= tk.start_sec;
      const wColor = spoken ? (config.word_highlight_color || '#4ADE80') : fill;
      const wAlpha = spoken ? 1 : (config.word_dim_opacity ?? 0.55);
      drawStyledSpan(ctx, tk.word, cursorX, anchorY, wColor, strokeColor, strokeWidth, wAlpha);
      cursorX += ctx.measureText(tk.word).width;
    }
  } else if (config.keyword_highlight && keywords.length > 0 && lines.length === 1) {
    // 2. 关键词高亮（换色 + 放大）
    const line = lines[0];
    const spans = keywords
      .filter((k) => k && typeof k.text === 'string' && k.text.length > 0)
      .map((k) => {
        if (typeof k.start === 'number' && typeof k.end === 'number' && k.start >= 0 && k.end <= line.length && k.end > k.start) {
          return { start: k.start, end: k.end };
        }
        const idx = line.indexOf(k.text);
        return idx >= 0 ? { start: idx, end: idx + k.text.length } : null;
      })
      .filter((s): s is { start: number; end: number } => s !== null)
      .sort((a, b) => a.start - b.start);

    const segments: Array<{ text: string; isKw: boolean }> = [];
    let pos = 0;
    for (const sp of spans) {
      if (sp.start < pos) continue;
      if (sp.start > pos) segments.push({ text: line.slice(pos, sp.start), isKw: false });
      segments.push({ text: line.slice(sp.start, sp.end), isKw: true });
      pos = sp.end;
    }
    if (pos < line.length) segments.push({ text: line.slice(pos), isKw: false });

    const kwScale = Math.max(1, Math.min(1.5, config.keyword_scale || 1.15));
    const kwFontPx = baseFontPx * kwScale;
    const widths = segments.map((seg) => {
      ctx.font = `${fontItalic} ${fontWeight} ${seg.isKw ? kwFontPx : baseFontPx}px ${quoteFont(fontFamily)}`;
      return ctx.measureText(seg.text).width;
    });
    const totalW = widths.reduce((a, b) => a + b, 0);
    let cursorX = centerX - totalW / 2;
    ctx.textAlign = 'left';
    segments.forEach((seg, idx) => {
      ctx.font = `${fontItalic} ${fontWeight} ${seg.isKw ? kwFontPx : baseFontPx}px ${quoteFont(fontFamily)}`;
      drawStyledSpan(
        ctx,
        seg.text,
        cursorX,
        anchorY,
        seg.isKw ? (config.keyword_color || '#FACC15') : fill,
        strokeColor,
        strokeWidth,
      );
      cursorX += widths[idx];
    });
  } else {
    // 3. 标准多行折行字幕
    ctx.textAlign = 'center';
    const startY = anchorY - ((lines.length - 1) * lineH) / 2;
    lines.forEach((ln, idx) => {
      const y = startY + idx * lineH;
      if (strokeWidth > 0 && strokeColor) {
        ctx.lineWidth = strokeWidth * 2;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = strokeColor;
        ctx.strokeText(ln, centerX, y, fw * 0.92);
      }
      ctx.fillStyle = fill;
      ctx.fillText(ln, centerX, y, fw * 0.92);
    });
  }

  // 4. 双语第二行
  if (biText) {
    const biFontPx = Math.max(12, baseFontPx * (config.bilingual_font_scale || 0.72));
    ctx.font = `${fontItalic} 500 ${biFontPx}px ${quoteFont(fontFamily)}`;
    ctx.textAlign = 'center';
    const biOffset = ((lines.length - 1) * lineH) / 2 + baseFontPx * 0.72 + biFontPx * 0.45;
    const biY = config.position === 'top'
      ? Math.min(fy + fh - biFontPx, anchorY + biOffset)
      : Math.min(fy + fh - biFontPx * 0.6, anchorY + biOffset);
    drawStyledSpan(ctx, biText, centerX, biY, fill, strokeColor, Math.max(0.8, strokeWidth * 0.8), 0.92);
  }

  ctx.restore();
}

export function drawChapterOverlays(
  ctx: CanvasRenderingContext2D,
  chapterConfig: ChapterProductionConfig | undefined,
  fx: number,
  fy: number,
  fw: number,
  fh: number,
  currentTimeSec: number,
): void {
  if (!chapterConfig || !Array.isArray(chapterConfig.chapters) || chapterConfig.chapters.length === 0) return;
  const active = chapterConfig.chapters.find(
    (ch) => currentTimeSec >= ch.start_sec && currentTimeSec < ch.end_sec,
  );
  if (!active || !active.title) return;

  const scale = Math.min(fw, fh) / 1080;

  // 1. 章节标签角标
  if (chapterConfig.chapter_tag_enabled) {
    ctx.save();
    const fontSize = Math.max(12, Math.round(28 * scale));
    ctx.font = `600 ${fontSize}px 'Noto Sans SC', sans-serif`;
    const label = `${String(active.index + 1).padStart(2, '0')} · ${active.title}`;
    const padX = Math.round(16 * scale);
    const padY = Math.round(8 * scale);
    const textW = ctx.measureText(label).width;
    const boxW = textW + padX * 2;
    const boxH = fontSize + padY * 2;
    const margin = Math.round(28 * scale);
    const bx = chapterConfig.chapter_tag_position === 'top_right' ? fx + fw - margin - boxW : fx + margin;
    const by = fy + margin;

    ctx.fillStyle = 'rgba(14, 16, 26, 0.72)';
    ctx.strokeStyle = 'rgba(180, 197, 255, 0.45)';
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.beginPath();
    if (typeof (ctx as CanvasRenderingContext2D & { roundRect?: unknown }).roundRect === 'function') {
      (ctx as CanvasRenderingContext2D & { roundRect: (x: number, y: number, w: number, h: number, r: number) => void })
        .roundRect(bx, by, boxW, boxH, Math.round(8 * scale));
    } else {
      ctx.rect(bx, by, boxW, boxH);
    }
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + padX, by + boxH / 2);
    ctx.restore();
  }

  // 2. 章节卡过渡叠层（章节起始 card_duration_sec 内）
  const cardDur = active.card_duration_sec ?? 2.2;
  const elapsed = currentTimeSec - active.start_sec;
  if (chapterConfig.chapter_card_enabled && elapsed >= 0 && elapsed < cardDur) {
    const fadeIn = Math.min(1, elapsed / 0.25);
    const fadeOut = Math.min(1, (cardDur - elapsed) / 0.3);
    const alpha = Math.max(0, Math.min(fadeIn, fadeOut));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(10, 14, 24, 0.78)';
    ctx.fillRect(fx, fy, fw, fh);

    const kFont = Math.max(12, Math.round(24 * scale));
    const tFont = Math.max(20, Math.round(56 * scale));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${kFont}px 'JetBrains Mono', 'Noto Sans SC', monospace`;
    ctx.fillStyle = '#93C5FD';
    ctx.fillText(`CHAPTER ${String(active.index + 1).padStart(2, '0')}`, fx + fw / 2, fy + fh * 0.42);
    ctx.font = `700 ${tFont}px 'Noto Sans SC', sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(active.title, fx + fw / 2, fy + fh * 0.52, fw * 0.85);
    ctx.restore();
  }
}
