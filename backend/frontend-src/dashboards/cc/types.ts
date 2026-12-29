/** Shapes returned by backend/app/customer_care.py. */
export type Dict = Record<string, any>;
export interface BootstrapContext { dashboard: string; apiBase: string; loginUrl: string; brandLogo: string; }
export type ToastType = 'success' | 'error' | 'warning' | 'info';
export type ToastFn = (message: string, type?: ToastType, duration?: number) => void;
export type PaymentKind = 'TOKEN_PURCHASE' | 'SUBSCRIPTION';

export type Availability = 'online' | 'away' | 'offline';
export interface AgentStats { waiting: number; active: number; closed_today: number; closed_total: number; escalated: number; average_handling_seconds: number; average_handling: string; }
export interface AgentProfile { id: string; name: string; email: string; phone: string; photo: string; status: Availability; status_changed_at: string | null; stats: AgentStats; }
export interface Customer { id: string; name: string; role: string; email: string; phone: string; photo: string; country: string; state: string; }
export type TicketState = 'waiting' | 'active' | 'resolved' | 'escalated';
export interface Ticket {
  ticket_id: string; state: TicketState; status: string; topic: string; reason: string; user_type: string; user_name: string; customer: Customer | null;
  agent_id: string; agent_name: string; last_message: string; opened_at: string | null; accepted_at: string | null; updated_at: string | null;
  closed_at: string | null; duration: string; resolution_notes: string; internal_notes: { note: string; by: string; at: string | null }[];
}
export interface ChatMessage { id: string; text: string; from: 'me' | 'staff' | 'customer'; sender_name: string; sender_role: string; created_at: string | null; }
