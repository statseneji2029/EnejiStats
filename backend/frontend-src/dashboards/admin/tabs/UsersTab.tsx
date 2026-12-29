/** Users — every account-related queue in one place: all accounts, pending applications, background checks, deletion requests and staff. */
import Views from '../components/Views';
import { useAdmin } from '../state/useAdmin';
import AllUsers from './users/AllUsers';
import Approvals from './users/Approvals';
import BackgroundChecks from './users/BackgroundChecks';
import DeletionRequests from './users/DeletionRequests';
import Staff from './users/Staff';

export default function UsersTab({ active }: { active: boolean }) {
  const { queue } = useAdmin();
  return (
    <Views tab="users" tabActive={active} label="User sections" views={[
      { id: 'all', label: 'All users', icon: 'fa-users', render: (on) => <AllUsers active={on} /> },
      { id: 'approvals', label: 'Pending approvals', icon: 'fa-user-check', badge: queue.approvals, badgeTone: 'amber', render: (on) => <Approvals active={on} /> },
      { id: 'background', label: 'Background checks', icon: 'fa-shield-halved', badge: queue.background, badgeTone: 'amber', render: (on) => <BackgroundChecks active={on} /> },
      { id: 'deletions', label: 'Deletion requests', icon: 'fa-user-xmark', badge: queue.deletions, badgeTone: 'red', render: (on) => <DeletionRequests active={on} /> },
      { id: 'staff', label: 'Staff & access', icon: 'fa-user-shield', render: (on) => <Staff active={on} /> },
    ]} />
  );
}
