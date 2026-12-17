import { PlayerController } from '../domain/player';
import type { PlayerReceipt } from '../domain/player';
import { PlayerReader } from '../domain/player/PlayerReader';
import type { AudioDriver } from '../platform/media';
import type { PlayerEventPort } from '../contracts/events';
import { PlaybackCommands, PlaybackProjectionPort } from './commands';

export interface PlaybackRuntime {
  readonly player: PlayerController;
  readonly reader: PlayerReader;
  readonly commands: PlaybackCommands;
  readonly events: PlayerEventPort<PlayerReceipt>;
  release(): Promise<void>;
}

/**
 * One playback assembly: a single controller, reader, event port and command
 * sequence. No state is module-global, so separate assemblies are isolated.
 */
export function createPlaybackRuntime(source: AudioDriver | PlayerController, onRelease?: () => Promise<void>): PlaybackRuntime {
  const player = source instanceof PlayerController ? source : new PlayerController(source);
  const reader = new PlayerReader(player.snapshot());
  const port = new PlaybackProjectionPort(player, reader);
  const commands = new PlaybackCommands(port);
  const unsubscribe = player.subscribe(() => reader.preview(player.snapshot()));
  reader.preview(player.snapshot());
  let releasing: Promise<void> | undefined;
  const release = () => {
    if (releasing) return releasing;
    releasing = (async () => {
      reader.beginRelease();
      try {
        if (onRelease) await onRelease();
        else await player.dispose();
      } finally {
        unsubscribe();
        reader.dispose();
      }
    })();
    return releasing;
  };
  return { player, reader, commands, events: port, release };
}
