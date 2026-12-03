import { create } from 'zustand';
import type { Asset, MaterialSearchResult } from '@/types/api';
import { loadPrefArray, savePref } from '@/services/storage/localPrefs';

/** D5 / WP-3.2: 4 个一级资产标签（保留旧值联合类型以便渐进兼容，setActiveTab 自动归并到 workspace）。 */
export type AssetTab = 'workspace' | 'ai' | 'dub' | 'plugins' | 'library' | 'history';
export type AssetFilterKind = 'all' | 'video' | 'audio' | 'image' | 'used';
export type AssetSortBy = 'name' | 'mtime' | 'size';

interface AssetState {
  activeTab: AssetTab;
  assets: Asset[];
  searchResults: MaterialSearchResult[];
  history: Asset[];
  isLoading: boolean;
  searchQuery: string;
  activeFilterKind: AssetFilterKind;
  sortBy: AssetSortBy;
  uploadProgress: number | string | null;
  refreshCounter: number;

  setActiveTab: (tab: AssetTab) => void;
  setAssets: (assets: Asset[]) => void;
  setSearchResults: (results: MaterialSearchResult[]) => void;
  setFilterKind: (kind: AssetFilterKind) => void;
  setSortBy: (sort: AssetSortBy) => void;
  addToHistory: (asset: Asset) => void;
  setLoading: (loading: boolean) => void;
  setUploadProgress: (progress: number | string | null) => void;
  bumpRefresh: () => void;
  clearAssets: () => void;
}

export const useAssetStore = create<AssetState>((set) => ({
  activeTab: 'workspace',
  assets: [],
  searchResults: [],
  history: loadPrefArray<Asset>('assetHistory'),
  isLoading: false,
  searchQuery: '',
  activeFilterKind: 'all',
  sortBy: 'name',
  uploadProgress: null,
  refreshCounter: 0,

  setActiveTab: (tab) =>
    set({
      activeTab: tab === 'library' || tab === 'history' ? 'workspace' : tab,
    }),
  setAssets: (assets) => set({ assets }),
  setSearchResults: (results) => set({ searchResults: results }),
  setFilterKind: (activeFilterKind) => set({ activeFilterKind }),
  setSortBy: (sortBy) => set({ sortBy }),

  addToHistory: (asset) =>
    set((state) => {
      const history = [asset, ...state.history.filter((a) => a.id !== asset.id)].slice(0, 50);
      savePref('assetHistory', history);
      return { history };
    }),

  setLoading: (loading) => set({ isLoading: loading }),
  setUploadProgress: (progress) => set({ uploadProgress: progress }),
  bumpRefresh: () => set((s) => ({ refreshCounter: s.refreshCounter + 1 })),
  clearAssets: () =>
    set((s) => ({
      assets: [],
      searchResults: [],
      isLoading: false,
      uploadProgress: null,
      refreshCounter: s.refreshCounter + 1,
    })),
}));
