import { describe, expect, it } from 'vitest';
import {
  clientPointToNormalizedBBox,
  formatCommentTimecode,
  hitTestClipsInBBox,
  normalizedBBoxToFrameRect,
} from './commentCapture';
import { resolveCanvasClickAction } from './canvasClickAction';
import type { Timeline } from '@/types/timeline';

describe('commentCapture & comment mode click guard (M1-FE-2)', () => {
  it('converts client drag points accurately with letterbox offset and round-trips within 1px', () => {
    const frame = { x: 100, y: 50, w: 800, h: 450 };
    const bbox = clientPointToNormalizedBBox({ x: 260, y: 140 }, { x: 580, y: 320 }, frame);
    expect(bbox).not.toBeNull();
    expect(bbox!.x).toBeCloseTo(0.2, 3);
    expect(bbox!.y).toBeCloseTo(0.2, 3);
    expect(bbox!.w).toBeCloseTo(0.4, 3);
    expect(bbox!.h).toBeCloseTo(0.4, 3);

    const px = normalizedBBoxToFrameRect(bbox!, frame);
    expect(Math.abs(px.x - 260)).toBeLessThanOrEqual(1);
    expect(Math.abs(px.y - 140)).toBeLessThanOrEqual(1);
    expect(Math.abs(px.w - 320)).toBeLessThanOrEqual(1);
    expect(Math.abs(px.h - 180)).toBeLessThanOrEqual(1);
  });

  it('creates a default focus box for single-click without drag', () => {
    const frame = { x: 0, y: 0, w: 1000, h: 500 };
    const bbox = clientPointToNormalizedBBox({ x: 500, y: 250 }, { x: 502, y: 251 }, frame);
    expect(bbox).not.toBeNull();
    expect(bbox!.w).toBeGreaterThanOrEqual(0.1);
    expect(bbox!.h).toBeGreaterThanOrEqual(0.1);
  });

  it('hit-tests clips in bbox and infers scene_id from clips or timeline.scenes', () => {
    const tl: Timeline = {
      id: 'tl_1',
      width: 1920,
      height: 1080,
      fps: 30,
      duration_sec: 30,
      scenes: [
        { scene_id: 'A01', act_index: 0, title: '开场', start_sec: 0, end_sec: 10 },
        { scene_id: 'A02', act_index: 1, title: '核心', start_sec: 10, end_sec: 30 },
      ],
      tracks: [
        {
          id: 't_vid',
          name: 'Video',
          kind: 'video',
          index: 0,
          locked: false,
          muted: false,
          clips: [
            {
              id: 'c_vid',
              kind: 'video',
              asset_id: 'a_vid',
              track_id: 't_vid',
              start_sec: 10,
              duration_sec: 15,
              source_offset_sec: 0,
              speed: 1,
              volume: 1,
              opacity: 1,
              keyframes: [],
              metadata: {},
            },
          ],
        },
        {
          id: 't_cap',
          name: 'Caption',
          kind: 'caption',
          index: 1,
          locked: false,
          muted: false,
          clips: [
            {
              id: 'c_cap',
              kind: 'caption',
              asset_id: '',
              track_id: 't_cap',
              scene_id: 'A02',
              start_sec: 12,
              duration_sec: 5,
              source_offset_sec: 0,
              speed: 1,
              volume: 1,
              opacity: 1,
              text: '降格\\n错误',
              keyframes: [],
              metadata: {},
            },
          ],
        },
      ],
    };

    const hit = hitTestClipsInBBox(tl, 14, { x: 0.2, y: 0.75, w: 0.5, h: 0.2 });
    expect(hit.sceneId).toBe('A02');
    expect(hit.clips.map((c) => c.id)).toEqual(['c_cap', 'c_vid']);
  });

  it('formats timecodes cleanly and blocks canvas click actions in comment mode', () => {
    expect(formatCommentTimecode(531.2)).toBe('08:51.20');
    expect(formatCommentTimecode(3661.5)).toBe('01:01:01.50');
    expect(resolveCanvasClickAction({ hitsText: true, isDouble: true, mode: 'comment' }))
      .toEqual({ action: 'none', togglePlay: false });
  });
});
