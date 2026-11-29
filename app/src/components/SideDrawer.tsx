import { useEffect, useRef, type ReactNode } from 'react';

export interface DrawerStep { readonly label: string }

/** Numbered progress for multi-step drawer forms. Completed steps show a tick as well as colour. */
export function Stepper({ steps, current, stepWord }: { steps: readonly DrawerStep[]; current: number; stepWord: string }) {
  return <ol className="drawer-stepper" aria-label={stepWord}>
    {steps.map((step, index) => {
      const state = index < current ? 'done' : index === current ? 'current' : 'todo';
      return <li key={step.label} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
        <span className="step-dot" aria-hidden="true">{state === 'done'
          ? <svg viewBox="0 0 24 24"><path d="m6 12.5 4 4 8-9" /></svg>
          : <span>{index + 1}</span>}</span>
        <span className="step-text"><small>{stepWord} {index + 1}</small>{step.label}</span>
      </li>;
    })}
  </ol>;
}

/**
 * Right-side form panel. It is non-modal so Antara and the page stay usable beside it;
 * Escape or the close button dismisses it, and focus moves to its title when it opens.
 */
export function SideDrawer({ title, subtitle, closeLabel, backLabel, onClose, steps, current = 0, stepWord = '', companion, children, footer, wide = false, variant = 'drawer' }: {
  title: string; subtitle?: string | undefined; closeLabel: string; onClose: () => void;
  steps?: readonly DrawerStep[] | undefined; current?: number; stepWord?: string | undefined;
  companion?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean;
  backLabel?: string | undefined; variant?: 'drawer'|'page';
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => { heading.current?.focus(); }, [title]);
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if ((event.target as Element | null)?.closest?.('dialog[open],details[open]')) return;
      close.current();
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, []);
  if(variant==='page')return <article className="record-form-page" aria-labelledby="record-form-page-title" data-testid="record-form-page">
    <header className="record-form-page-head"><button type="button" className="record-form-page-back" onClick={onClose} aria-label={backLabel??closeLabel}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 4-6 6 6 6"/></svg><span>{backLabel??closeLabel}</span></button>
      <div><h1 id="record-form-page-title" tabIndex={-1} ref={heading}>{title}</h1>{subtitle&&<p>{subtitle}</p>}</div>
    </header>
    {steps&&<Stepper steps={steps} current={current} stepWord={stepWord}/>}
    <div className="record-form-page-body">{children}</div>
    {footer&&<footer className="record-form-page-foot">{footer}</footer>}
  </article>;
  return <aside className="side-drawer" data-wide={wide} role="dialog" aria-modal="false" aria-labelledby="side-drawer-title" data-testid="side-drawer">
    <header className="side-drawer-head">
      <div><h2 id="side-drawer-title" tabIndex={-1} ref={heading}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
      <button type="button" className="drawer-close" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </header>
    {companion}
    {steps && <Stepper steps={steps} current={current} stepWord={stepWord} />}
    <div className="side-drawer-body">{children}</div>
    {footer && <footer className="side-drawer-foot">{footer}</footer>}
  </aside>;
}
