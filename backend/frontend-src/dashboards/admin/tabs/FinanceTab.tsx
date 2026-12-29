/** Finance — payments (intent + receipt in one card), subscriptions and trials, payouts and the token economy. */
import Views from '../components/Views';
import { useAdmin } from '../state/useAdmin';
import Payments from './finance/Payments';
import Payouts from './finance/Payouts';
import Subscriptions from './finance/Subscriptions';
import Tokens from './finance/Tokens';

export default function FinanceTab({ active }: { active: boolean }) {
  const { queue } = useAdmin();
  return (
    <Views tab="finance" tabActive={active} label="Finance sections" views={[
      { id: 'payments', label: 'Payments', icon: 'fa-receipt', badge: queue.payments, render: (on) => <Payments active={on} /> },
      { id: 'subscriptions', label: 'Subscriptions & trials', icon: 'fa-crown', render: (on) => <Subscriptions active={on} /> },
      { id: 'payouts', label: 'Payouts', icon: 'fa-money-bill-transfer', badge: queue.payouts, badgeTone: 'amber', render: (on) => <Payouts active={on} /> },
      { id: 'tokens', label: 'Tokens', icon: 'fa-coins', render: (on) => <Tokens active={on} /> },
    ]} />
  );
}
