/** Registration — register players, clubs and venues in the field, and update a player's or a club's bio and achievements. */
import { useEffect, useState } from 'preact/hooks';
import SubTabs from '../components/SubTabs';
import { useDco } from '../state/useDco';
import BioForm from './registration/BioForm';
import ClubForm from './registration/ClubForm';
import PlayerForm from './registration/PlayerForm';
import VenueForm from './registration/VenueForm';
import './registration/registration.css';

type View = 'player' | 'club' | 'venue' | 'bio' | 'club-bio';
const VIEWS: View[] = ['player', 'club', 'venue', 'bio', 'club-bio'];

export default function RegistrationTab({ active }: { active: boolean }) {
  const { requestedSubTab } = useDco();
  const [view, setView] = useState<View>('player');
  useEffect(() => { if (active && requestedSubTab && (VIEWS as string[]).includes(requestedSubTab)) setView(requestedSubTab as View); }, [active, requestedSubTab]);
  const noop = () => undefined;
  return (
    <div>
      <SubTabs label="Registration sections" maxWidth={820} active={view} onChange={setView} items={[
        { id: 'player', label: 'Player', icon: 'fa-person-running' },
        { id: 'club', label: 'Club', icon: 'fa-shield-halved' },
        { id: 'venue', label: 'Venue', icon: 'fa-location-dot' },
        { id: 'bio', label: 'Player Bio', icon: 'fa-user-pen' },
        { id: 'club-bio', label: 'Club Bio', icon: 'fa-pen-to-square' },
      ]} />
      {/* Forms stay mounted so a half-filled form survives a look at another section. */}
      <div hidden={view !== 'player'}><PlayerForm onRegistered={noop} /></div>
      <div hidden={view !== 'club'}><ClubForm onRegistered={noop} onNeedVenue={() => setView('venue')} /></div>
      <div hidden={view !== 'venue'}><VenueForm onRegistered={noop} /></div>
      <div hidden={view !== 'bio'}><BioForm kind="player" /></div>
      <div hidden={view !== 'club-bio'}><BioForm kind="club" /></div>
    </div>
  );
}
