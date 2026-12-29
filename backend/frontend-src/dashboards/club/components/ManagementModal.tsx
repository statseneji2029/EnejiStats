/** ManagementModal — add, edit or remove one member of the club's management team. */
import { useState } from 'preact/hooks';
import type { ManagementPerson } from '../types';
import ModalDrawer from './ModalDrawer';

export const MGMT_POSITIONS = ['Director', 'General Manager', 'Team Manager', 'Head Coach', 'Assistant Coach', 'Goalkeeper Coach', 'Fitness Coach', 'Kit Manager', 'Club Secretary'];
export const COACH_POSITIONS = ['Head Coach', 'Assistant Coach', 'Goalkeeper Coach', 'Fitness Coach'];

export interface ManagementModalProps {
  person: ManagementPerson | null;
  busy?: boolean;
  onSave: (person: ManagementPerson) => void;
  onDelete: () => void;
  onClose: () => void;
}

export default function ManagementModal({ person, busy, onSave, onDelete, onClose }: ManagementModalProps) {
  const [position, setPosition] = useState(person ? person.position : MGMT_POSITIONS[0]);
  const [name, setName] = useState(person ? person.name : '');
  const positions = person && !MGMT_POSITIONS.includes(person.position) ? [...MGMT_POSITIONS, person.position] : MGMT_POSITIONS;
  const submit = (event: Event) => { event.preventDefault(); if (name.trim() && !busy) onSave({ position, name: name.trim() }); };
  return (
    <ModalDrawer title={<><i class="fas fa-user-edit" aria-hidden="true"></i> {person ? 'Edit' : 'Add'} Personnel</>} onClose={onClose} width={400} labelId="cd-mgmt-title">
      <form onSubmit={submit}>
        <div class="form-group">
          <label for="cd-mgmt-position">Position / Role</label>
          <select id="cd-mgmt-position" value={position} onChange={(event) => setPosition(event.currentTarget.value)}>
            {positions.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <div class="form-group">
          <label for="cd-mgmt-name">Full Name</label>
          <input id="cd-mgmt-name" type="text" value={name} maxLength={120} data-autofocus onInput={(event) => setName(event.currentTarget.value)} placeholder="Enter full name..." />
        </div>
        <div class="btn-row">
          <button type="submit" class="btn btn-primary" style="flex:1;" disabled={!name.trim() || busy}>
            {busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Saving…</> : <><i class="fas fa-check" aria-hidden="true"></i> {person ? 'Save' : 'Add'}</>}
          </button>
          {person ? <button type="button" class="btn btn-danger" aria-label="Remove from management team" disabled={busy} onClick={onDelete}><i class="fas fa-trash" aria-hidden="true"></i></button> : null}
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </ModalDrawer>
  );
}

/** Shared add / edit / delete logic for the Profile and Account tabs: nothing is shown as saved until the server confirms it. */
export function nextManagement(team: ManagementPerson[], target: number, person: ManagementPerson | null): ManagementPerson[] {
  if (person === null) return team.filter((_, index) => index !== target);
  return target < 0 ? [...team, person] : team.map((item, index) => (index === target ? person : item));
}
