/** Operations — stats requests, field assignments and DCO tiers. */
import Views from '../components/Views';
import Assignments from './operations/Assignments';
import DcoTiers from './operations/DcoTiers';
import StatsRequests from './operations/StatsRequests';

export default function OperationsTab({ active }: { active: boolean }) {
  return (
    <Views tab="operations" tabActive={active} label="Operations sections" views={[
      { id: 'stats', label: 'Stats requests', icon: 'fa-chart-bar', render: (on) => <StatsRequests active={on} /> },
      { id: 'assignments', label: 'Assignments', icon: 'fa-list-check', render: (on) => <Assignments active={on} /> },
      { id: 'tiers', label: 'DCO tiers', icon: 'fa-layer-group', render: (on) => <DcoTiers active={on} /> },
    ]} />
  );
}
