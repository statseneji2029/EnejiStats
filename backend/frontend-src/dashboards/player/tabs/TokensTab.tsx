/** TokensTab — subscription entry point, token wallet and the live package price list. */
import EmptyState from '../components/EmptyState';
import PendingPayments from '../components/PendingPayments';
import { formatMoney } from '../lib/format';
import { useDashboard } from '../state/usePlayerDashboard';

const TOKEN_USES: Array<[icon: string, title: string, description: string]> = [
  ['fa-chart-bar', 'Stats Tracking', 'Request a data scout to track your match performance'],
  ['fa-bolt', 'Profile Boost', 'Increase visibility to scouts and agents'],
  ['fa-list-ol', 'Priority Listing', 'Get featured in scout search results'],
];

export default function TokensTab() {
  const { data, openWizard, failed, reload, toast } = useDashboard();
  const { tokens, tokenPackages } = data;
  const balance = tokens.balance ?? 0;
  const locked = tokens.locked ?? 0;

  return (
    <div>
      {/* Payments started and not finished: continue or cancel them here. */}
      <PendingPayments onResume={openWizard} toast={toast} onChanged={() => { void reload(['tokens', 'transactions', 'notifications']); }} />
      <div class="pw-sub-card">
        <div class="pw-sub-card-title"><i class="fas fa-crown" aria-hidden="true"></i> Subscription Plans</div>
        <div class="pw-sub-card-desc">Unlock premium features, priority listings, and verified status with a subscription.</div>
        <button type="button" class="btn pw-sub-card-btn" onClick={() => openWizard('SUBSCRIPTION')}><i class="fas fa-crown" aria-hidden="true"></i> View Subscription Plans</button>
      </div>

      <div class="card">
        <div class="card-title"><i class="fas fa-coins" aria-hidden="true"></i> Token Balance</div>
        {failed.includes('tokens') ? <EmptyState tone="error" compact title="Your token balance could not be loaded" onRetry={() => { void reload(['tokens']); }} /> : (
          <div class="token-balance-card">
            <div class="token-balance-amount">{balance}</div>
            <div class="token-balance-label">Total Tokens</div>
            {locked > 0 ? <div class="token-locked-indicator"><i class="fas fa-lock" aria-hidden="true"></i> {locked} locked for pending requests</div> : null}
            <div style="font-size:0.85rem;opacity:0.85;margin-bottom:0.75rem;">Available: <strong>{balance - locked}</strong> tokens</div>
            <button type="button" class="btn btn-gold" onClick={() => openWizard('TOKEN_PURCHASE')}><i class="fas fa-plus" aria-hidden="true"></i> Top Up Tokens</button>
          </div>
        )}
        <div class="token-uses">
          {TOKEN_USES.map(([icon, title, description]) => (
            <div key={title} class="token-use">
              <div class="token-use__icon"><i class={`fas ${icon}`} aria-hidden="true"></i></div>
              <div class="token-use__title">{title}</div>
              <div class="token-use__text">{description}</div>
            </div>
          ))}
        </div>
      </div>

      <div class="card">
        <div class="card-title"><i class="fas fa-crown" aria-hidden="true"></i> Token Packages</div>
        {tokenPackages.length ? (
          <div class="token-packages">
            {tokenPackages.map((pkg) => (
              <div key={pkg.tokens} class="token-pkg token-pkg--static">
                <div class="pkg-tokens">{pkg.tokens} Token{pkg.tokens > 1 ? 's' : ''}</div>
                <div class="pkg-price">{formatMoney(pkg.price ?? pkg.amount ?? 0)}</div>
                {pkg.bonus ? <div class="pkg-value">{pkg.bonus}</div> : null}
              </div>
            ))}
          </div>
        ) : (
          <EmptyState compact tone={failed.includes('tokenCosts') ? 'error' : 'empty'} icon="fa-tags"
            title={failed.includes('tokenCosts') ? 'Token prices could not be loaded' : 'No token packages are available right now'}
            hint="Prices are set by the platform and shown here as soon as they are available."
            onRetry={() => { void reload(['tokenCosts']); }} />
        )}
        <div style="margin-top:0.75rem;">
          <button type="button" class="btn btn-primary" style="width:100%;" onClick={() => openWizard('TOKEN_PURCHASE')}><i class="fas fa-wallet" aria-hidden="true"></i> Choose Payment Method</button>
        </div>
      </div>
    </div>
  );
}
