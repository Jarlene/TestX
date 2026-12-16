import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icons';

export function Dialog({ open, title, close, children, className = '' }: { open: boolean; title: string; close: () => void; children: ReactNode; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current) return;
    if (open && !dialog.current.open) { dialog.current.showModal(); document.body.classList.add('modal-open'); if (window.matchMedia('(max-width: 767px)').matches) { const side = document.querySelector('.sidebar'); side?.classList.add('open'); } }
    if (!open && dialog.current.open) { dialog.current.close(); if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open'); document.querySelector('.sidebar')?.classList.remove('open'); }
  }, [open]);
  useEffect(() => { const body = document.body; return () => { if (dialog.current?.open) { dialog.current.close(); body.classList.remove('modal-open'); } }; }, []);
  return <dialog ref={dialog} className={`dialog ${className}`} aria-label={title} onCancel={event => { event.preventDefault(); close(); }} onClose={() => { if (open) close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="dialog-head"><h2>{title}</h2><button className="icon-btn" aria-label={`关闭${title}`} onClick={close}><Icon name="close" size={21}/></button></div>
    <div className="dialog-body">{children}</div>
  </dialog>;
}
