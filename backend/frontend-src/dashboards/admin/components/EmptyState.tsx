/**
 * EmptyState — an honest "nothing here" or "could not load" panel.
 * Never substitutes sample data: it says what happened and, when a retry
 * handler is supplied, offers one clear next step.
 */
import type { ComponentChildren } from 'preact';

export interface EmptyStateProps {
  icon?: string;
  title: string;
  hint?: string;
  tone?: 'empty' | 'error';
  compact?: boolean;
  onRetry?: () => void;
  retryLabel?: string;
  children?: ComponentChildren;
}

export default function EmptyState({ icon, title, hint, tone = 'empty', compact, onRetry, retryLabel = 'Try again', children }: EmptyStateProps) {
  const glyph = icon ?? (tone === 'error' ? 'fa-triangle-exclamation' : 'fa-inbox');
  const iconClass = glyph.includes('fab ') ? glyph : `fas ${glyph}`;
  return (
    <div class={`empty-state${tone === 'error' ? ' empty-state--error' : ''}`} style={compact ? 'padding:1rem;' : undefined} role={tone === 'error' ? 'alert' : undefined}>
      <i class={iconClass} aria-hidden="true"></i>
      <div>{title}</div>
      {hint ? <div class="empty-state__hint">{hint}</div> : null}
      {children}
      {onRetry ? (
        <button type="button" class="btn btn-outline btn-sm empty-state__retry" onClick={onRetry}>
          <i class="fas fa-rotate-right" aria-hidden="true"></i> {retryLabel}
        </button>
      ) : null}
    </div>
  );
}
