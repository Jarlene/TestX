import { createContext, useContext } from 'react';
import type { PlaybackControls } from './PlaybackControls';
export type PlaybackActions = NonNullable<Parameters<typeof PlaybackControls>[0]['children']> extends (a: infer A) => unknown ? A : never;
export const PlaybackShellContext = createContext<PlaybackActions | null>(null);
/** Internal assembly seam: pages translate DOM gestures, never invoke a backend. */
export function usePlaybackActions(): PlaybackActions {
  const value = useContext(PlaybackShellContext);
  if (!value) throw new Error('缺少播放控件装配');
  return value;
}
