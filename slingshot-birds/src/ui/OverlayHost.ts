export type OverlayKind =
  'dialog' | 'errorPrompt' | 'portrait' | 'notice' | 'tutorial' | 'skillTip';

export interface OverlayEntry {
  readonly id: string;
  readonly kind: OverlayKind;
}

export interface OverlayStackState {
  readonly entries: readonly OverlayEntry[];
  readonly activeId: string | null;
  readonly focusReturnTarget: string | null;
  readonly blocksInput: boolean;
}

export type OverlayAction =
  | { readonly type: 'push'; readonly overlay: OverlayEntry; readonly currentFocus?: string }
  | { readonly type: 'pop'; readonly id?: string }
  | { readonly type: 'clear' };

export const TOP_LEVEL_VIEW_PRIORITY = 0;

const PRIORITY_BY_KIND: Record<OverlayKind, number> = {
  dialog: 3,
  errorPrompt: 3,
  portrait: 2,
  notice: 2,
  tutorial: 1,
  skillTip: 1,
};

export function overlayPriority(kind: OverlayKind): number {
  return PRIORITY_BY_KIND[kind];
}

export function isModalOverlay(kind: OverlayKind): boolean {
  return kind === 'dialog' || kind === 'errorPrompt';
}

export function createOverlayStackState(): OverlayStackState {
  return {
    entries: [],
    activeId: null,
    focusReturnTarget: null,
    blocksInput: false,
  };
}

function deriveState(
  entries: readonly OverlayEntry[],
  focusReturnTarget: string | null,
): OverlayStackState {
  const active = entries[0] ?? null;
  return {
    entries,
    activeId: active ? active.id : null,
    focusReturnTarget,
    blocksInput: entries.some((item) => isModalOverlay(item.kind)),
  };
}

export function reduceOverlayStack(
  state: OverlayStackState,
  action: OverlayAction,
): OverlayStackState {
  switch (action.type) {
    case 'push': {
      const priority = overlayPriority(action.overlay.kind);
      const entries = [
        ...state.entries.filter((item) => overlayPriority(item.kind) !== priority),
        action.overlay,
      ].sort((a, b) => overlayPriority(b.kind) - overlayPriority(a.kind));
      const focusReturnTarget =
        state.entries.length === 0 ? (action.currentFocus ?? null) : state.focusReturnTarget;
      return deriveState(entries, focusReturnTarget);
    }
    case 'pop': {
      if (state.entries.length === 0) {
        return state;
      }
      const targetId = action.id ?? state.activeId;
      const entries = state.entries.filter((item) => item.id !== targetId);
      if (entries.length === state.entries.length) {
        return state;
      }
      return deriveState(entries, state.focusReturnTarget);
    }
    case 'clear': {
      return createOverlayStackState();
    }
  }
}

export function getActiveOverlay(state: OverlayStackState): OverlayEntry | null {
  return state.entries.find((item) => item.id === state.activeId) ?? null;
}

export function isInputBlocked(state: OverlayStackState): boolean {
  return state.blocksInput;
}
