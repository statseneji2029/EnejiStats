/** Player helpers shared by the roster, discovery and contract views. */
import { formatDate, parse, text, titleCase } from './format';
import type { AgentPlayer, ContractStatus } from '../types';
import type { Tone } from '../components/ui';

export const CONTRACT: Record<string, { label: string; tone: Tone; icon: string }> = {
  active: { label: 'Under contract', tone: 'green', icon: 'fa-file-signature' },
  expiring_soon: { label: 'Expiring soon', tone: 'amber', icon: 'fa-hourglass-half' },
  expired: { label: 'Contract expired', tone: 'red', icon: 'fa-calendar-xmark' },
  none: { label: 'Free agent', tone: 'blue', icon: 'fa-user-check' },
};
export const contractMeta = (status: ContractStatus) => CONTRACT[status] ?? { label: titleCase(status) || 'Unknown', tone: 'grey' as Tone, icon: 'fa-circle' };

export const PROPOSAL: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Awaiting player', tone: 'amber' },
  active: { label: 'Active', tone: 'green' }, accepted: { label: 'Accepted', tone: 'green' }, signed: { label: 'Signed', tone: 'green' },
  declined: { label: 'Declined', tone: 'red' }, rejected: { label: 'Declined', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'grey' }, expired: { label: 'Expired', tone: 'grey' },
  expiring_soon: { label: 'Expiring soon', tone: 'amber' }, none: { label: 'No contract', tone: 'grey' },
};
export const proposalMeta = (status: string) => PROPOSAL[text(status).toLowerCase()] ?? { label: titleCase(status) || 'Unknown', tone: 'grey' as Tone };

/** True when the player switched their date of birth off in Privacy Settings (the server has already removed it). */
export const ageHidden = (player: Pick<AgentPlayer, 'dob_visible'>): boolean => player.dob_visible === false;

/** What the age line shows: the exact age, or the age range of a player who hides their date of birth. */
export const ageLabel = (player: Pick<AgentPlayer, 'age' | 'dob' | 'dob_visible' | 'age_range'>): string => {
  if (ageHidden(player)) return player.age_range ? `Age ${player.age_range}` : '';
  const age = ageOf(player);
  return age !== null ? `${age} yrs` : '';
};

export const ageOf = (player: Pick<AgentPlayer, 'age' | 'dob' | 'dob_visible'>): number | null => {
  if (player.dob_visible === false) return null;
  if (typeof player.age === 'number') return player.age;
  const born = parse(player.dob);
  if (!born) return null;
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  if (now.getMonth() < born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() < born.getDate())) age -= 1;
  return age >= 0 && age < 100 ? age : null;
};

export const locationOf = (player: AgentPlayer): string =>
  [player.city, player.lga, player.state, player.country || player.nationality].map(text).filter((part, index, all) => part && all.indexOf(part) === index).join(', ');

export const contractWindow = (contract: { startDate?: string | null; endDate?: string | null } | null | undefined): string => {
  if (!contract || (!contract.startDate && !contract.endDate)) return '';
  return `${contract.startDate ? formatDate(contract.startDate) : 'Start not set'} → ${contract.endDate ? formatDate(contract.endDate) : 'End not set'}`;
};

export const daysLeft = (end: string | null | undefined): number | null => {
  const date = parse(end);
  return date ? Math.ceil((date.getTime() - Date.now()) / 86400000) : null;
};

export const money = (value: unknown): string => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return '';
  return `₦${amount.toLocaleString('en-NG', { maximumFractionDigits: 0 })}`;
};

/** ISO date (YYYY-MM-DD) `days` from today, for date inputs. */
export const isoDay = (days = 0): string => {
  const date = new Date(Date.now() + days * 86400000);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
