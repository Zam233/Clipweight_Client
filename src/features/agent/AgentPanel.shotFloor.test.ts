// @vitest-environment jsdom
/**
 * D23 前端接线：镜头节奏策略要从创作页一路传到管线的 extra_params。
 *
 * M2 后创作向导已拆分为 `CreatePage.tsx` + `AdvancedOptionsAccordion.tsx` +
 * `creationDraftStore.ts`，此处持续守住完整下发链路与默认 `default` 档位。
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const createPage = readFileSync(resolve(__dirname, '../../pages/CreatePage.tsx'), 'utf-8');
const advanced = readFileSync(resolve(__dirname, '../creation/AdvancedOptionsAccordion.tsx'), 'utf-8');
const draftStore = readFileSync(resolve(__dirname, '../../stores/creationDraftStore.ts'), 'utf-8');
const agent = `${readFileSync(resolve(__dirname, 'useRequirementsActions.ts'), 'utf-8')}\n${readFileSync(resolve(__dirname, 'confirmActions.ts'), 'utf-8')}`;
const store = readFileSync(resolve(__dirname, '../../stores/projectStore.ts'), 'utf-8');

describe('D23 镜头节奏策略下发链路', () => {
  it('store 有字段、默认 default、有 setter', () => {
    expect(store).toContain('shotFloorPolicy: string;');
    expect(store).toContain("shotFloorPolicy: 'default',");
    expect(store).toContain('setShotFloorPolicy: (v) => set({ shotFloorPolicy: v })');
  });

  it('创作页把选择写进 store', () => {
    expect(createPage).toContain('st.setShotFloorPolicy(draft.shotFloorPolicy)');
    expect(advanced).toContain('data-testid="shot-floor-policy"');
  });

  it('五档选项齐全（default 是默认档）', () => {
    for (const value of ['default', 'record', 'extend', 'loop', 'off']) {
      expect(advanced).toContain(`value="${value}"`);
    }
    expect(draftStore).toContain("shotFloorPolicy: 'default',");
  });

  it('只有非 default 才下发（default 交给后端 merge/split）', () => {
    expect(agent).toContain("st.shotFloorPolicy !== 'default'");
    expect(agent).toContain('shot_floor_policy: st.shotFloorPolicy');
  });

  it('上界策略（V35 切分）也接了线，且默认同样不下发', () => {
    expect(store).toContain('shotCapPolicy: string;');
    expect(store).toContain("shotCapPolicy: 'default',");
    expect(store).toContain('setShotCapPolicy: (v) => set({ shotCapPolicy: v })');
    expect(createPage).toContain('st.setShotCapPolicy(draft.shotCapPolicy)');
    expect(advanced).toContain('data-testid="shot-cap-policy"');
    expect(agent).toContain("st.shotCapPolicy !== 'default'");
    expect(agent).toContain('shot_cap_policy: st.shotCapPolicy');
  });

  it('后端默认策略在注释里写清（merge 保总时长）', () => {
    expect(agent).toContain('merge');
  });
});
