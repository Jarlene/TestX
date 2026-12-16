import type { CSSProperties } from 'react';

/** Locally drawn cover art. No external images or licensed brand marks. */
export function Artwork({ art, label, title, size = 'card' }: { art: string; label: string; title?: string; size?: 'card' | 'banner' | 'tile' | 'mini' }) {
  return (
    <div className={`art art-${size} art-${art}`} role="img" aria-label={`${label}封面${title ? `：${title}` : ''}`}>
      <i className="art-glow" /><i className="art-orbit" /><i className="art-object" /><i className="art-object-2" />
      <span className="art-stamp">{size === 'mini' ? '♪' : art === 'daily' || art === 'coast' || art === 'route' ? 'ECHO  /  MUSIC' : label}</span>
      {size !== 'mini' && <b className="art-caption">{title ?? label}</b>}
    </div>
  );
}
export const coverStyle = (accent: string): CSSProperties => ({ '--card-accent': accent } as CSSProperties);
