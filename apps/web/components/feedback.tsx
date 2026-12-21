'use client';

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/* ------------------------------------------------------------------ toasts */

interface Toast {
  id: number;
  text: string;
  tone: 'good' | 'bad';
  action?: { label: string; run: () => void };
}

const ToastContext = createContext<((text: string, opts?: { tone?: 'good' | 'bad'; action?: Toast['action'] }) => void) | null>(null);

/**
 * Short messages at the bottom right (full width on phones). They go by themselves after
 * five seconds, ten when they offer Undo, so an old message never sits on the page.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const show = useCallback(
    (text: string, opts: { tone?: 'good' | 'bad'; action?: Toast['action'] } = {}) => {
      const id = next.current++;
      setToasts((t) => [...t.slice(-2), { id, text, tone: opts.tone ?? 'good', action: opts.action }]);
      window.setTimeout(() => dismiss(id), opts.action ? 10_000 : opts.tone === 'bad' ? 8_000 : 5_000);
    },
    [dismiss],
  );
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast${t.tone === 'bad' ? ' bad' : ''}`}>
            <span className="toast-dot" aria-hidden="true" />
            <span className="grow">{t.text}</span>
            {t.action && (
              <button
                onClick={() => {
                  t.action!.run();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
            <button aria-label="Dismiss" onClick={() => dismiss(t.id)}>
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const show = useContext(ToastContext);
  if (!show) throw new Error('useToast must be used inside ToastProvider');
  return show;
}

/* ------------------------------------------------------------------ dialogs */

/**
 * A modal dialog. Focus moves into it, Tab stays inside it, Escape and the backdrop close
 * it, and focus goes back to whatever opened it.
 */
export function Dialog({ title, children, onClose, wide, labelledBy }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean; labelledBy?: string }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const focusables = () =>
      Array.from(box.current?.querySelectorAll<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href]') ?? []);
    (focusables()[0] ?? box.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      }
      if (e.key === 'Tab') {
        const list = focusables();
        if (!list.length) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    document.body.classList.add('no-scroll');
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.classList.remove('no-scroll');
      opener?.focus?.();
    };
  }, []);

  return createPortal(
    <div className="dialog-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`dialog${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy ?? id} tabIndex={-1}>
        <h2 id={labelledBy ?? id}>{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export interface ConfirmOptions {
  title: string;
  body: ReactNode;
  confirm: string;
  cancel?: string;
  danger?: boolean;
  /** The person must type this (such as the scraper's name) before the button works. */
  typeToConfirm?: string;
}

const ConfirmContext = createContext<((o: ConfirmOptions) => Promise<boolean>) | null>(null);

/** Our own confirm box, used everywhere instead of the browser's window.confirm. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const [typed, setTyped] = useState('');
  const ask = useCallback(
    (o: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setTyped('');
        setOpen({ ...o, resolve });
      }),
    [],
  );
  const finish = (ok: boolean) => {
    open?.resolve(ok);
    setOpen(null);
  };
  const ready = !open?.typeToConfirm || typed.trim() === open.typeToConfirm.trim();
  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {open && (
        <Dialog title={open.title} onClose={() => finish(false)}>
          <div className="dialog-body">{typeof open.body === 'string' ? <p>{open.body}</p> : open.body}</div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (ready) finish(true);
            }}
          >
            {open.typeToConfirm && (
              <div className="field typed-confirm">
                <label htmlFor="typed-confirm">
                  Type <strong>{open.typeToConfirm}</strong> to confirm
                </label>
                <input id="typed-confirm" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
              </div>
            )}
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => finish(false)}>
                {open.cancel ?? 'Cancel'}
              </button>
              <button type="submit" className={open.danger ? 'btn btn-danger-solid' : 'btn btn-primary'} disabled={!ready}>
                {open.confirm}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error('useConfirm must be used inside ConfirmProvider');
  return ask;
}

/* ------------------------------------------------------------------ menus */

export interface MenuEntry {
  label: string;
  hint?: string;
  href?: string;
  download?: boolean;
  onSelect?: () => void;
  danger?: boolean;
  divider?: boolean;
}

/**
 * A button that opens a short list of actions. Arrow keys move through it, Escape and a
 * click outside close it. On phones it opens as a sheet at the bottom of the screen.
 */
export function Menu({ label, entries, buttonClass = 'btn', ariaLabel }: { label: ReactNode; entries: MenuEntry[]; buttonClass?: string; ariaLabel?: string }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const items = () => Array.from(wrap.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    items()[0]?.focus();
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      const list = items();
      const at = list.indexOf(document.activeElement as HTMLElement);
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        list[(at + 1) % list.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        list[(at - 1 + list.length) % list.length]?.focus();
      } else if (e.key === 'Tab') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={wrap}>
      <button ref={button} type="button" className={buttonClass} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={ariaLabel} onClick={() => setOpen((o) => !o)}>
        {label}
      </button>
      {open && (
        <div className="popover" role="menu" id={id}>
          {entries.map((e, i) =>
            e.divider ? (
              <hr key={i} />
            ) : e.href ? (
              <a key={i} role="menuitem" href={e.href} download={e.download || undefined} className={e.danger ? 'danger' : undefined} onClick={() => setOpen(false)}>
                {e.label}
                {e.hint && <small>{e.hint}</small>}
              </a>
            ) : (
              <button
                key={i}
                type="button"
                role="menuitem"
                className={e.danger ? 'danger' : undefined}
                onClick={() => {
                  setOpen(false);
                  e.onSelect?.();
                }}
              >
                {e.label}
                {e.hint && <small>{e.hint}</small>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ unsaved changes */

/**
 * Warns before leaving a form with unsaved changes: the browser's own prompt for closing
 * the tab or reloading, and our dialog for links inside the app.
 */
export function useUnsavedGuard(dirty: boolean) {
  const confirm = useContext(ConfirmContext);
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const onClick = async (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download') || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      const leave = confirm
        ? await confirm({ title: 'Leave without saving?', body: 'You have changes here that are not saved yet.', confirm: 'Leave and lose them', cancel: 'Stay', danger: true })
        : true;
      if (leave) {
        window.removeEventListener('beforeunload', onUnload);
        window.location.assign(url.toString());
      }
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty, confirm]);
}
