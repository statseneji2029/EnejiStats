/** Shapes returned by backend/app/communications_officer.py. */
export type Dict = Record<string, any>;
export interface BootstrapContext { dashboard: string; apiBase: string; loginUrl: string; brandLogo: string; }
export type ToastType = 'success' | 'error' | 'warning' | 'info';
export type ToastFn = (message: string, type?: ToastType, duration?: number) => void;
export type PaymentKind = 'TOKEN_PURCHASE' | 'SUBSCRIPTION';

export interface Overview { pagesLastUpdated: string; activeCompetitions: number; totalCompetitions: number; careToday: number; carePending: number; }
export interface Activity { id: string; type: string; desc: string; time: string; }
export interface Section { key: string; label: string; type: string; value: string; }
export interface PageContent { slug: string; label?: string; sections: Section[]; updated_at?: string; }

export interface CustomField { id: string; label: string; key: string; type: string; placeholder?: string; required?: boolean; options?: string[]; order?: number; }
export interface Competition {
  id: string; name: string; category: string; status: string; startDate: string; endDate: string; deadline: string;
  participants: number; maxTeams: number; registeredTeams: number; maxBookingSlots: number; bookedTeams: number; availableSlots?: number | null;
  region: string; country: string; state: string; lga: string; city: string; detailedAddress: string; venue: string; venueId?: string;
  latitude?: number | null; longitude?: number | null; organiserPhone: string; organiserName: string; registration_fee: number;
  customFields: CustomField[]; description: string; prize: string; contact: string; rules: string; eligibleTypes: string; eligibleClubs: string;
  ageGroup: string; regLink: string;
  /** Catalogue identity derived from the name (catalogue_routes.py); one per competition. */
  canonicalId?: string; duplicateOf?: string;
}
export interface Ticket { ticketId: string; userName: string; userType: string; agent: string; category: string; startTime: string; endTime: string; duration: string; status: string; notes: string; }
export interface TicketMessage { id: string; sender: string; text: string; time: string; }
export interface Announcement { id: string; title: string; body: string; target: string; type: string; dateSent: string; sentCount: number; }
export interface Analytics {
  pages: { page: string; views: number }[]; competitions: { name: string; views: number; regs: number }[];
  support: { total: number; resolved: number; unresolved: number; escalated: number; avgDuration: string; byCategory: { cat: string; count: number }[] };
}
