/**
 * ModalDrawer — accessible dialog used for every pop-up in the dashboard.
 *
 * Keyboard: Escape closes, Tab stays inside, focus returns to the control
 * that opened it. On phones it docks to the bottom edge like a drawer.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

export interface ModalDrawerProps {
  title: ComponentChildren;
  onClose: () => void;
  children: ComponentChildren;
  /** Max width of the dialog in px (default 560). */
  width?: number;
  /** Remove the body padding, e.g. for an embedded video. */
  flush?: boolean;
  /** Clicking the backdrop closes the dialog (default true). */
  dismissOnBackdrop?: boolean;
  labelId?: string;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
let openCount = 0;
/** Each dialog gets its own number: a unique title id, and a layer above every dialog opened before it. */
let serial = 0;

export default function ModalDrawer({ title, onClose, children, width = 560, flush, dismissOnBackdrop = true, labelId }: ModalDrawerProps) {
  const [order] = useState(() => { serial += 1; return serial; });
  const titleId = `${labelId || 'cc-modal-title'}-${order}`;
  const boxRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    openCount += 1;
    document.body.classList.add('modal-open');
    const box = boxRef.current;
    (box?.querySelector<HTMLElement>('[data-autofocus]') ?? box?.querySelector<HTMLElement>(FOCUSABLE) ?? box)?.focus();

    const onKey = (event: KeyboardEvent) => {
      // Only the top-most dialog answers the keyboard when dialogs are stacked.
      const layers = Array.from(document.querySelectorAll<HTMLElement>('.modal-overlay'));
      const top = layers.sort((a, b) => Number(a.dataset.order) - Number(b.dataset.order)).pop();
      if (top && box && !top.contains(box)) return;
      if (event.key === 'Escape') { event.stopPropagation(); closeRef.current(); return; }
      if (event.key !== 'Tab' || !box) return;
      const items = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (!items.length) { event.preventDefault(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      openCount = Math.max(0, openCount - 1);
      if (!openCount) document.body.classList.remove('modal-open');
      opener?.focus?.();
    };
  }, []);

  return (
    <div class="modal-overlay" data-order={order} style={`z-index:${2000 + order};`} onMouseDown={(event) => { if (dismissOnBackdrop && event.target === event.currentTarget) onClose(); }}>
      <div class="modal-box" ref={boxRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} style={`max-width:${width}px;`}>
        <div class="modal-header">
          <h3 id={titleId}>{title}</h3>
          <button type="button" class="modal-close" aria-label="Close dialog" onClick={onClose}><i class="fas fa-times" aria-hidden="true"></i></button>
        </div>
        <div class="modal-body" style={flush ? 'padding:0;' : undefined}>{children}</div>
      </div>
    </div>
  );
}
