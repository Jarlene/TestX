import type { ReactNode, SVGProps } from 'react';

type IconName = 'search' | 'play' | 'pause' | 'prev' | 'next' | 'heart' | 'heartFill' | 'volume' | 'mute' | 'music' |
  'broadcast' | 'compass' | 'download' | 'more' | 'expand' | 'collapse' | 'close' | 'arrow' | 'back' | 'forward' |
  'user' | 'mail' | 'qr' | 'trash' | 'external' | 'wave' | 'headphones' | 'check' | 'retry';
const paths: Record<IconName, ReactNode> = {
  search: <><circle cx="10.7" cy="10.7" r="6.7"/><path d="m16 16 5 5"/></>,
  play: <path d="m8 4 12 8-12 8z" fill="currentColor" stroke="none"/>,
  pause: <><path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor" stroke="none"/></>,
  prev: <><path d="M5 5v14M19 5l-10 7 10 7z"/></>,
  next: <><path d="M19 5v14M5 5l10 7-10 7z"/></>,
  heart: <path d="M20.7 5.3a5.2 5.2 0 0 0-7.4 0l-1.3 1.4-1.3-1.4a5.2 5.2 0 1 0-7.4 7.4l8.7 8.8 8.7-8.8a5.2 5.2 0 0 0 0-7.4Z"/>,
  heartFill: <path d="M20.7 5.3a5.2 5.2 0 0 0-7.4 0l-1.3 1.4-1.3-1.4a5.2 5.2 0 1 0-7.4 7.4l8.7 8.8 8.7-8.8a5.2 5.2 0 0 0 0-7.4Z" fill="currentColor"/>,
  volume: <><path d="M4 9v6h4l5 4V5l-5 4z" fill="currentColor"/><path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></>,
  mute: <><path d="M4 9v6h4l5 4V5l-5 4z" fill="currentColor"/><path d="m17 9 5 5m0-5-5 5"/></>,
  music: <><path d="M9 17V5l12-3v13M9 8l12-3"/><ellipse cx="5.2" cy="17" rx="3.8" ry="3"/><ellipse cx="17.2" cy="15" rx="3.8" ry="3"/></>,
  broadcast: <><circle cx="12" cy="12" r="2.4"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4m8.4 0a6 6 0 0 0 0-8.4M4.5 4.5a10.6 10.6 0 0 0 0 15m15 0a10.6 10.6 0 0 0 0-15" strokeDasharray="16 4"/></>,
  compass: <><circle cx="12" cy="12" r="8"/><path d="m16 8-2.7 5.3L8 16l2.7-5.3z"/></>,
  download: <><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/><path d="m8 9 4 4 4-4"/></>,
  more: <><circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/></>,
  expand: <><path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6"/><path d="m4 4 6 6m10-6-6 6m6 10-6-6M4 20l6-6"/></>,
  collapse: <><path d="m10 10-6-6m10 0h-6v6m10 10 6 6m-10 0h6v-6M4 10l6-6m10 10-6 6"/></>,
  close: <path d="m5 5 14 14M19 5 5 19"/>,
  arrow: <><path d="m9 5 7 7-7 7"/></>,
  back: <><path d="m14 5-7 7 7 7"/></>,
  forward: <><path d="m10 5 7 7-7 7"/></>,
  user: <><circle cx="12" cy="8" r="4"/><path d="M4 21v-2c0-3 3-5 8-5s8 2 8 5v2"/></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></>,
  qr: <><path d="M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3z"/><path d="M14 14h3v3h-3zm4 1h3m-3 4h3v2m-6-3h1"/></>,
  trash: <><path d="M4 7h16M9 3h6l1 4H8zM7 7v14h10V7m-6 4v6m3-6v6"/></>,
  external: <><path d="M13 4h7v7m0-7-9 9M10 5H4v15h15v-6"/></>,
  wave: <><path d="M2 14c3-11 7-11 10 0s7 11 10 0"/><path d="M3 17c2-6 5-6 8 0s6 6 10 0" opacity=".5"/></>,
  headphones: <><path d="M4 14v-2a8 8 0 0 1 16 0v2M4 13h4v8H5a3 3 0 0 1-3-3v-3a2 2 0 0 1 2-2m16 0h-4v8h3a3 3 0 0 0 3-3v-3a2 2 0 0 0-2-2"/></>,
  check: <path d="m5 12 5 5L19 6"/>,
  retry: <><path d="M4 10a8 8 0 1 1 1 7"/><path d="M4 4v6h6"/></>,
};
export function Icon({ name, size = 20, ...props }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}>{paths[name]}</svg>;
}
