/**
 * EnejiStats Admin Dashboard — TypeScript interfaces.
 *
 * Field names mirror what backend/app/admin_dashboard_routes.py,
 * pricing_routes.py and match_centre_routes.py return. Records are stored in
 * MongoDB without a fixed schema, so every record type extends Dict and only
 * the fields the dashboard reads are named.
 */
export type Dict<T = any> = Record<string, T>;

export interface BootstrapContext {
  dashboard: string;
  apiBase: string;
  loginUrl: string;
  brandLogo: string;
}

export interface AdminUser extends Dict {
  admin_id?: string; user_id?: string; _id?: string;
  name?: string; full_name?: string; email?: string; role?: string;
}

export interface PlatformUser extends Dict {
  uid: string; role: string; name?: string; email?: string;
  is_active?: boolean; is_verified?: boolean; status?: string; created_at?: string; token_balance?: number;
}

export interface PaymentIntent extends Dict {
  tx_ref?: string; reference?: string; intent_id?: string;
  payment_type?: string; plan?: string; tokens?: number; amount?: number; currency?: string;
  user_id?: string; role?: string; user_name?: string; user_email?: string;
  status?: string; method?: string; receipt_url?: string;
  created_at?: string; submitted_at?: string; expires_at?: string; approved_at?: string; rejected_at?: string;
  rejection_reason?: string; admin_note?: string; settlement?: Dict;
}

export interface Paged<T> { rows: T[]; total: number; }

export type ToastType = 'info' | 'success' | 'error' | 'warning';
export type ToastFn = (message: string, type?: ToastType, durationMs?: number) => void;

export type TabId = 'overview' | 'users' | 'finance' | 'operations' | 'match-centre' | 'messages' | 'settings';

/** Work waiting for an administrator, shown as badges in the menu. */
export interface WorkQueue {
  payments: number; approvals: number; payouts: number; tickets: number; background: number; deletions: number;
}

export interface PricingSettings extends Dict {
  token_packages: Dict<Dict<Dict[]>>;
  subscription_pricing: Dict;
  token_costs: Dict;
  registration_costs: Dict<Dict<number>>;
  bio_update_costs: Dict<Dict<number>>;
  dco_rates: Dict<Dict<number>>;
  supervisor_rates: Dict<Dict<number>>;
  flutterwave: Dict<string>;
  opay: Dict;
  platform_fee_percent: number;
}
