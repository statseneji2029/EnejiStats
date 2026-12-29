/** useManagement — opens the management modal and persists the team through PUT /club/{uid}/management. */
import { useState } from 'preact/hooks';
import { ApiError, clubApi } from '../api';
import { nextManagement } from '../components/ManagementModal';
import type { ManagementPerson } from '../types';
import { useDashboard } from './useClubDashboard';

export function useManagement() {
  const { data, uid, toast, patch } = useDashboard();
  /** -1 adds a person, an index edits that person, null means the modal is closed. */
  const [target, setTarget] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const team = data.management;

  const persist = async (person: ManagementPerson | null) => {
    if (target === null || busy) return;
    const updated = nextManagement(team, target, person);
    setBusy(true);
    try {
      await clubApi.saveManagement(uid, updated);
      patch((current) => ({ management: updated, club: current.club ? { ...current.club, management: updated } : current.club }));
      toast(person ? 'Management team updated' : 'Personnel removed', 'success');
      setTarget(null);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'The management team could not be saved. Please try again.', 'error');
    } finally { setBusy(false); }
  };

  return {
    team, target, busy,
    person: target !== null && target >= 0 ? team[target] ?? null : null,
    add: () => setTarget(-1),
    edit: (index: number) => setTarget(index),
    close: () => { if (!busy) setTarget(null); },
    save: (person: ManagementPerson) => { void persist(person); },
    remove: () => { void persist(null); },
  };
}
