/** CareerTab — agent contracts, competitions & trials, and highlight media. */
import { useEffect, useState } from 'preact/hooks';
import SubTabs from '../components/SubTabs';
import { useDashboard } from '../state/usePlayerDashboard';
import Competitions from './career/Competitions';
import Contracts from './career/Contracts';
import Media from './career/Media';

type CareerSection = 'contracts' | 'competitions' | 'media';
const SECTIONS: CareerSection[] = ['contracts', 'competitions', 'media'];

export default function CareerTab({ active }: { active: boolean }) {
  const { requestedSubTab } = useDashboard();
  const [section, setSection] = useState<CareerSection>('contracts');

  useEffect(() => {
    if (active && requestedSubTab && (SECTIONS as string[]).includes(requestedSubTab)) setSection(requestedSubTab as CareerSection);
  }, [active, requestedSubTab]);

  return (
    <>
      <SubTabs label="Career sections" maxWidth={560} active={section} onChange={setSection} items={[
        { id: 'contracts', label: 'Contracts', icon: 'fa-file-contract' },
        { id: 'competitions', label: 'Competitions & Trials', icon: 'fa-trophy' },
        { id: 'media', label: 'Media', icon: 'fa-video' },
      ]} />
      {section === 'contracts' ? <Contracts /> : null}
      {section === 'competitions' ? <Competitions /> : null}
      {section === 'media' ? <Media /> : null}
    </>
  );
}
