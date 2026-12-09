import { create } from "zustand";

interface UiState {
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  /** Active refresh run (polled by <RefreshButton/>). */
  runId: string | null;
  setRunId: (id: string | null) => void;
  /** True between clicking Refresh and receiving a run_id. */
  refreshStarting: boolean;
  setRefreshStarting: (v: boolean) => void;
}

export const useUi = create<UiState>((set) => ({
  paletteOpen: false,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  runId: null,
  setRunId: (runId) => set({ runId }),
  refreshStarting: false,
  setRefreshStarting: (refreshStarting) => set({ refreshStarting }),
}));
