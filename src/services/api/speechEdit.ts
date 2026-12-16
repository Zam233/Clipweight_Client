import { getApiClient } from './client';
import type { SpeechEditPlan } from '@/types/harnessEntry';

export interface SpeechEditPlanItemPatch {
  id: string;
  action?: 'keep' | 'cut' | string;
  reason_code?: string;
  reason?: string;
  order?: number;
  src_start_sec?: number;
  src_end_sec?: number;
  text?: string;
}

/** #13：任务期口播剪辑决策（SpeechEditPlan）审阅/编辑 API。 */
export const speechEditApi = {
  async getPlan(taskId: string): Promise<{ task_id: string; plan: SpeechEditPlan }> {
    const { data } = await getApiClient().get(
      `/api/task/${encodeURIComponent(taskId)}/speech-edit-plan`,
    );
    return data;
  },

  async patchPlan(
    taskId: string,
    body: { version: number; items?: SpeechEditPlanItemPatch[]; source_duration_sec?: number },
  ): Promise<{ task_id: string; plan: SpeechEditPlan }> {
    const { data } = await getApiClient().patch(
      `/api/task/${encodeURIComponent(taskId)}/speech-edit-plan`,
      body,
    );
    return data;
  },
};
