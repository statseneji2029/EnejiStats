/** Small pieces every supervisor tab uses: status chips, officer identity, contacts and section headers. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { initials, text, timeAgo } from '../lib/format';
import type { Officer, Presence, WorkStatus } from '../types';

export const STATUS: Record<WorkStatus, { label: string; tone: string; icon: string }> = {
  awaiting_officer: { label: 'Needs an officer', tone: 'red', icon: 'fa-user-plus' },
  assigned: { label: 'Awaiting acceptance', tone: 'amber', icon: 'fa-hourglass-half' },
  accepted: { label: 'Accepted', tone: 'blue', icon: 'fa-circle-check' },
  in_progress: { label: 'Tracking now', tone: 'live', icon: 'fa-satellite-dish' },
  pending_approval: { label: 'Awaiting review', tone: 'violet', icon: 'fa-clipboard-check' },
  returned: { label: 'Sent back', tone: 'amber', icon: 'fa-rotate-left' },
  completed: { label: 'Approved', tone: 'green', icon: 'fa-check-double' },
  declined: { label: 'Declined', tone: 'red', icon: 'fa-ban' },
  cancelled: { label: 'Cancelled', tone: 'grey', icon: 'fa-xmark' },
  expired: { label: 'Expired', tone: 'grey', icon: 'fa-calendar-xmark' },
};

export function StatusChip({ status }: { status: WorkStatus }) {
  const meta = STATUS[status] ?? { label: status, tone: 'grey', icon: 'fa-circle' };
  return <span class={`sv-tag sv-tag--${meta.tone}`}><i class={`fas ${meta.icon}`} aria-hidden="true"></i> {meta.label}</span>;
}

export function Tag({ tone = 'grey', icon, children }: { tone?: string; icon?: string; children: ComponentChildren }) {
  return <span class={`sv-tag sv-tag--${tone}`}>{icon ? <i class={`fas ${icon}`} aria-hidden="true"></i> : null} {children}</span>;
}

const PRESENCE_LABEL = { online: 'Online', idle: 'Signal lost', offline: 'Offline' } as const;

export function PresenceLabel({ presence, now }: { presence: Presence | null | undefined; now?: number }) {
  const state = presence?.state ?? 'offline';
  const seen = presence?.last_seen && state !== 'online' ? timeAgo(presence.last_seen, now) : '';
  return (
    <span class={`sv-presence sv-presence--${state}`}>
      <span class="sv-presence__dot" aria-hidden="true"></span>
      {PRESENCE_LABEL[state]}{seen ? ` · seen ${seen}` : ''}
    </span>
  );
}

export function Avatar({ name, photo, presence, size = 44 }: { name: string; photo?: string; presence?: Presence | null; size?: number }) {
  const [broken, setBroken] = useState('');
  return (
    <span class="sv-person" style={`width:${size}px;height:${size}px;`}>
      {text(photo) && broken !== photo
        ? <img src={photo} alt="" decoding="async" onError={() => setBroken(photo ?? '')} />
        : <span class="sv-person__initials" aria-hidden="true">{initials(name)}</span>}
      {presence ? <span class={`sv-person__dot sv-person__dot--${presence.state}`} aria-hidden="true"></span> : null}
    </span>
  );
}

export function Contacts({ officer }: { officer: Officer }) {
  const phone = text(officer.phone);
  const whatsapp = text(officer.whatsapp || officer.phone).replace(/\D/g, '');
  const email = text(officer.email);
  if (!phone && !email) return null;
  return (
    <span class="sv-contacts">
      {phone ? <a class="contact-icon-btn contact-icon-phone" href={`tel:${phone}`} aria-label={`Call ${officer.name}`} title={phone}><i class="fas fa-phone" aria-hidden="true"></i></a> : null}
      {whatsapp ? <a class="contact-icon-btn contact-icon-whatsapp" href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${officer.name}`}><i class="fab fa-whatsapp" aria-hidden="true"></i></a> : null}
      {email ? <a class="contact-icon-btn contact-icon-email" href={`mailto:${email}`} aria-label={`Email ${officer.name}`} title={email}><i class="fas fa-envelope" aria-hidden="true"></i></a> : null}
    </span>
  );
}

export function SectionHead({ title, icon, note, children }: { title: string; icon: string; note?: ComponentChildren; children?: ComponentChildren }) {
  return (
    <div class="sv-head">
      <div>
        <h2 class="sv-head__title"><i class={`fas ${icon}`} aria-hidden="true"></i> {title}</h2>
        {note ? <p class="sv-head__note">{note}</p> : null}
      </div>
      {children ? <div class="sv-head__actions">{children}</div> : null}
    </div>
  );
}

export function Metric({ label, value, icon, hint, tone, onClick }: { label: string; value: ComponentChildren; icon: string; hint?: string; tone?: 'alert' | 'live' | 'good'; onClick?: () => void }) {
  const body = (
    <>
      <i class={`fas ${icon} sv-metric__icon`} aria-hidden="true"></i>
      <div class="metric-val">{value}</div>
      <div class="metric-lbl">{label}</div>
      {hint ? <div class="sv-metric__hint">{hint}</div> : null}
    </>
  );
  const cls = `metric-card sv-metric ${tone ? `sv-metric--${tone}` : ''}`;
  return onClick ? <button type="button" class={cls} onClick={onClick}>{body}</button> : <div class={cls}>{body}</div>;
}

export function Stale({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div class="sv-stale" role="alert">
      <i class="fas fa-triangle-exclamation" aria-hidden="true"></i>
      <span>{error} You are seeing the last information received.</span>
      <button type="button" class="sv-link" onClick={onRetry}>Retry</button>
    </div>
  );
}
