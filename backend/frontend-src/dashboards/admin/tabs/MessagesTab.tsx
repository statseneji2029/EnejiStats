/** Messages — the support inbox, the admin's notifications and broadcasts to groups of users. */
import Views from '../components/Views';
import { useAdmin } from '../state/useAdmin';
import Broadcasts from './messages/Broadcasts';
import Notifications from './messages/Notifications';
import Support from './messages/Support';

export default function MessagesTab({ active }: { active: boolean }) {
  const { queue } = useAdmin();
  return (
    <Views tab="messages" tabActive={active} label="Message sections" views={[
      { id: 'support', label: 'Support inbox', icon: 'fa-headset', badge: queue.tickets, render: (on) => <Support active={on} /> },
      { id: 'notifications', label: 'Notifications', icon: 'fa-bell', render: () => <Notifications /> },
      { id: 'broadcasts', label: 'Broadcasts', icon: 'fa-bullhorn', render: (on) => <Broadcasts active={on} /> },
    ]} />
  );
}
