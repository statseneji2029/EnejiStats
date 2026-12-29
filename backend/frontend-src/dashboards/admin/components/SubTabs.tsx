/** SubTabs — keyboard-friendly tab strip used inside a dashboard tab. */
import type { ComponentChildren } from 'preact';

export interface SubTabItem<T extends string> {
  id: T;
  label: ComponentChildren;
  icon?: string;
  badge?: number;
  badgeTone?: 'red' | 'amber';
}

export interface SubTabsProps<T extends string> {
  items: SubTabItem<T>[];
  active: T;
  onChange: (id: T) => void;
  label: string;
  maxWidth?: number;
  className?: string;
}

export default function SubTabs<T extends string>({ items, active, onChange, label, maxWidth, className = '' }: SubTabsProps<T>) {
  const move = (event: KeyboardEvent, index: number) => {
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = items[(index + delta + items.length) % items.length];
    onChange(next.id);
    const strip = (event.currentTarget as HTMLElement).parentElement;
    window.requestAnimationFrame(() => strip?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  };
  return (
    <div class={`sub-tabs ${className}`.trim()} role="tablist" aria-label={label} style={maxWidth ? `max-width:${maxWidth}px;` : undefined}>
      {items.map((item, index) => {
        const selected = item.id === active;
        const iconClass = item.icon ? (item.icon.includes('fab ') ? item.icon : `fas ${item.icon}`) : '';
        return (
          <button key={item.id} type="button" role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1}
            class={`sub-tab-btn ${selected ? 'active' : ''}`} onClick={() => onChange(item.id)} onKeyDown={(event) => move(event, index)}>
            {iconClass ? <><i class={iconClass} aria-hidden="true"></i>{' '}</> : null}{item.label}
            {item.badge ? <span class={`sub-tab-badge sub-tab-badge--${item.badgeTone ?? 'red'}`}>{item.badge}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
