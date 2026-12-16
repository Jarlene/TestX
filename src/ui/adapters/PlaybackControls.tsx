import { useSyncExternalStore } from 'react';
import { byId } from '../../domain/catalog';
import { PlayerReader } from '../../domain/player/PlayerReader';
import type { PlayerIntent, PlayerReceipt } from '../../domain/player';

export type PlaybackContext = {
  readonly revision: number;
  readonly playing: { id: string; phase: 'playing' } | null;
  readonly presentation: {
    phase: string; title: string; artist: string; position: number; volume: number;
    muted: boolean; paused: boolean; message: string; canRetry: boolean; canPause: boolean;
  };
};
export const playbackContext = (s: PlayerReader['snapshot'] extends () => infer P ? P : never): PlaybackContext => ({
  revision: s.revision,
  playing: s.phase === 'playing' && s.trackId ? { id: s.trackId, phase: 'playing' } : null,
  presentation: {
    phase: s.phase, title: s.trackId ? byId(s.trackId)?.title ?? '原歌曲' : '让音乐，刚刚好',
    artist: s.trackId ? byId(s.trackId)?.artist ?? '回声音乐' : '回声音乐 · 私人频道',
    position: s.position, volume: s.volume, muted: s.muted, paused: s.phase === 'idle' && !!s.trackId,
    message: s.message, canRetry: s.phase === 'error' && !!s.failedId, canPause: s.phase === 'playing',
  },
});
/** UI event -> intent -> original command receipt -> one published projection. */
export function PlaybackControls({ player, reader, children }: {
  player: { dispatch: (intent: PlayerIntent) => Promise<PlayerReceipt> };
  reader: PlayerReader;
  children: (c: PlaybackContext & { act: (intent: PlayerIntent) => Promise<PlayerReceipt> }) => React.ReactNode;
}) {
  const state = useSyncExternalStore(reader.subscribe, reader.snapshot);
  const act = async (intent: PlayerIntent): Promise<PlayerReceipt> => {
    let receipt: PlayerReceipt;
    try { receipt = await player.dispatch(intent); }
    catch (error) {
      // Unexpected controller faults are errors, not a newly fabricated domain receipt.
      reader.publish({ ...reader.snapshot(), phase: 'error', message: '播放控制未能执行，请稍后重试。' },
        { actionId: 'adapter-error', kind: 'player', version: reader.snapshot().revision + 1, result: 'rejected',
          reason: error instanceof Error ? error.message : 'unknown player fault', projection: reader.snapshot() });
      throw error;
    }
    reader.publish(receipt.projection, receipt);
    return receipt;
  };
  return <>{children({ ...playbackContext(state), act })}</>;
}
