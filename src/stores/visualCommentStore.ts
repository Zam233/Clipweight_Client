import { create } from 'zustand';
import type {
  NormalizedBBox,
  VisualComment,
  VisualCommentDraft,
  VisualCommentStatus,
} from '@/types/visualComment';

export type PreviewInteractionMode = 'select' | 'comment';

interface VisualCommentState {
  projectId: string;
  sessionId: string;
  mode: PreviewInteractionMode;
  drafts: VisualCommentDraft[];
  comments: VisualComment[];
  activeRect: NormalizedBBox | null;
  editingDraftId: string | null;
  highlightedCommentId: string | null;
  submitting: boolean;

  setMode: (mode: PreviewInteractionMode) => void;
  toggleMode: () => void;
  setActiveRect: (rect: NormalizedBBox | null) => void;
  setEditingDraftId: (id: string | null) => void;
  setHighlightedCommentId: (id: string | null) => void;
  addDraft: (draft: VisualCommentDraft) => void;
  updateDraft: (commentId: string, patch: Partial<VisualCommentDraft>) => void;
  removeDraft: (commentId: string) => void;
  clearDrafts: () => void;
  setComments: (comments: VisualComment[]) => void;
  mergeSubmittedComments: (submitted: VisualComment[]) => void;
  applyServerStatus: (commentId: string, status: VisualCommentStatus, resolutionNote?: string) => void;
  removeComment: (commentId: string) => void;
  setSubmitting: (submitting: boolean) => void;
  bindContext: (projectId: string, sessionId: string) => void;
  resetForProject: (projectId: string) => void;
}

/**
 * 预览画布框选批注独立 Store（M1-FE-1）。
 *
 * 严格与 `timelineStore` / `historyStore` 隔离：批注草稿增删改绝不写入剪辑撤销栈，
 * 切项目时原子清空避免跨项目串台。
 */
export const useVisualCommentStore = create<VisualCommentState>((set) => ({
  projectId: '',
  sessionId: '',
  mode: 'select',
  drafts: [],
  comments: [],
  activeRect: null,
  editingDraftId: null,
  highlightedCommentId: null,
  submitting: false,

  setMode: (mode) => set({ mode, ...(mode === 'select' ? { activeRect: null, editingDraftId: null } : {}) }),
  toggleMode: () =>
    set((s) => ({
      mode: s.mode === 'comment' ? 'select' : 'comment',
      activeRect: null,
      editingDraftId: null,
    })),
  setActiveRect: (activeRect) => set({ activeRect }),
  setEditingDraftId: (editingDraftId) => set({ editingDraftId }),
  setHighlightedCommentId: (highlightedCommentId) => set({ highlightedCommentId }),

  addDraft: (draft) =>
    set((s) => ({
      drafts: [...s.drafts.filter((d) => d.comment_id !== draft.comment_id), draft],
      activeRect: null,
      editingDraftId: null,
    })),

  updateDraft: (commentId, patch) =>
    set((s) => ({
      drafts: s.drafts.map((d) => (d.comment_id === commentId ? { ...d, ...patch } : d)),
    })),

  removeDraft: (commentId) =>
    set((s) => ({
      drafts: s.drafts.filter((d) => d.comment_id !== commentId),
      editingDraftId: s.editingDraftId === commentId ? null : s.editingDraftId,
    })),

  clearDrafts: () => set({ drafts: [], activeRect: null, editingDraftId: null }),

  setComments: (comments) => set({ comments }),

  mergeSubmittedComments: (submitted) =>
    set((s) => {
      const byId = new Map(s.comments.map((c) => [c.comment_id, c]));
      for (const item of submitted) {
        byId.set(item.comment_id, item);
      }
      const submittedIds = new Set(submitted.map((c) => c.comment_id));
      return {
        comments: Array.from(byId.values()),
        drafts: s.drafts.filter((d) => !submittedIds.has(d.comment_id)),
      };
    }),

  applyServerStatus: (commentId, status, resolutionNote) =>
    set((s) => ({
      comments: s.comments.map((c) =>
        c.comment_id === commentId
          ? { ...c, status, ...(resolutionNote !== undefined ? { resolution_note: resolutionNote } : {}) }
          : c,
      ),
    })),

  removeComment: (commentId) =>
    set((s) => ({
      comments: s.comments.filter((c) => c.comment_id !== commentId),
      highlightedCommentId: s.highlightedCommentId === commentId ? null : s.highlightedCommentId,
    })),

  setSubmitting: (submitting) => set({ submitting }),

  bindContext: (projectId, sessionId) =>
    set((s) => {
      if (s.projectId && projectId && s.projectId !== projectId) {
        return {
          projectId,
          sessionId,
          mode: 'select',
          drafts: [],
          comments: [],
          activeRect: null,
          editingDraftId: null,
          highlightedCommentId: null,
          submitting: false,
        };
      }
      return { projectId: projectId || s.projectId, sessionId: sessionId || s.sessionId };
    }),

  resetForProject: (projectId) =>
    set({
      projectId,
      sessionId: '',
      mode: 'select',
      drafts: [],
      comments: [],
      activeRect: null,
      editingDraftId: null,
      highlightedCommentId: null,
      submitting: false,
    }),
}));
