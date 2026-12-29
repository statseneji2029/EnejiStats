/** SettingsModal — date-of-birth visibility, notification preferences and password change. */
import { useState } from 'preact/hooks';
import { ApiError, playerApi } from '../../api';
import ModalDrawer from '../../components/ModalDrawer';
import { useDashboard } from '../../state/usePlayerDashboard';
import type { NotificationSettings } from '../../types';

const MIN_PASSWORD_LENGTH = 6; // enforced by POST /api/player/{uid}/change-password

const Toggle = ({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (value: boolean) => void }) => (
  <label class="toggle-row" style="cursor:pointer;">
    <span style="flex:1;">
      <span class="toggle-row__label">{label}</span>
      {hint ? <span class="toggle-row__hint">{hint}</span> : null}
    </span>
    <span class="toggle-switch"><input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.currentTarget.checked)} /><span class="toggle-slider"></span></span>
  </label>
);

export default function SettingsModal({ onClose }: { onClose: () => void }) {
  const { data, uid, toast, patch } = useDashboard();
  const { player } = data;
  const [dobVisible, setDobVisible] = useState(!!player?.dob_visible);
  const [notif, setNotif] = useState<NotificationSettings>({
    email_contract: player?.notif_email_contract !== false,
    email_token: player?.notif_email_token !== false,
    inapp_stats: player?.notif_inapp_stats !== false,
  });
  const [saving, setSaving] = useState(false);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [changing, setChanging] = useState(false);

  const saveSettings = async () => {
    setSaving(true);
    const payload = { dob_visible: dobVisible, notif_email_contract: notif.email_contract, notif_email_token: notif.email_token, notif_inapp_stats: notif.inapp_stats };
    try {
      await playerApi.updateSettings(uid, payload);
      patch((current) => ({ player: current.player ? { ...current.player, ...payload } : current.player }));
      toast('Settings saved successfully!', 'success');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Failed to save settings — please try again', 'error');
    } finally { setSaving(false); }
  };

  const changePassword = async (event: Event) => {
    event.preventDefault();
    if (!pw.current || !pw.next) { toast('Fill in all fields', 'warning'); return; }
    if (pw.next.length < MIN_PASSWORD_LENGTH) { toast(`Your new password must be at least ${MIN_PASSWORD_LENGTH} characters.`, 'warning'); return; }
    if (pw.next !== pw.confirm) { toast('Passwords do not match', 'error'); return; }
    setChanging(true);
    try {
      await playerApi.changePassword(uid, pw.current, pw.next);
      toast('Password changed!', 'success');
      setPw({ current: '', next: '', confirm: '' });
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Your password could not be changed.', 'error');
    } finally { setChanging(false); }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-sliders" aria-hidden="true"></i> Settings</>} onClose={onClose} width={640} labelId="pd-settings-title">
      <div class="settings-section">
        <h4><i class="fas fa-eye" style="color:var(--primary);margin-right:0.4rem;" aria-hidden="true"></i>Privacy Settings</h4>
        {!dobVisible ? (
          <div class="warning-note"><i class="fas fa-eye-slash" aria-hidden="true"></i> <strong>Date of Birth is currently hidden.</strong> Scouts, agents, clubs, content managers and your public profile only see your age range. Toggle below to make it visible.</div>
        ) : null}
        <Toggle label="Show my Date of Birth and Age" checked={dobVisible} onChange={setDobVisible}
          hint={dobVisible ? 'Currently visible to scouts, agents, clubs and on your public profile' : 'Currently hidden everywhere — only your age range is visible'} />
      </div>

      <div class="section-divider"></div>

      <div class="settings-section">
        <h4><i class="fas fa-bell" style="color:var(--primary);margin-right:0.4rem;" aria-hidden="true"></i>Notification Preferences</h4>
        <div style="display:flex;flex-direction:column;gap:0.5rem;font-size:0.85rem;">
          <Toggle label="Email notifications for contract requests" checked={notif.email_contract} onChange={(value) => setNotif((s) => ({ ...s, email_contract: value }))} />
          <Toggle label="Email notifications for token updates" checked={notif.email_token} onChange={(value) => setNotif((s) => ({ ...s, email_token: value }))} />
          <Toggle label="In-app notifications for stats updates" checked={notif.inapp_stats} onChange={(value) => setNotif((s) => ({ ...s, inapp_stats: value }))} />
        </div>
      </div>

      <div class="settings-save-row">
        <button type="button" class="btn btn-primary" style="min-width:160px;" onClick={() => { void saveSettings(); }} disabled={saving}>
          {saving ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Saving…</> : <><i class="fas fa-floppy-disk" aria-hidden="true"></i> Save Settings</>}
        </button>
        <span style="font-size:0.75rem;color:#64748b;">Saves privacy &amp; notification preferences</span>
      </div>

      <div class="section-divider"></div>

      <form class="settings-section" onSubmit={changePassword}>
        <h4><i class="fas fa-key" style="color:var(--primary);margin-right:0.4rem;" aria-hidden="true"></i>Change Password</h4>
        <div class="form-row">
          <div class="form-group"><label for="pw-current">Current Password</label><input id="pw-current" type="password" autocomplete="current-password" placeholder="Current password" value={pw.current} onInput={(event) => setPw({ ...pw, current: event.currentTarget.value })} /></div>
          <div class="form-group"><label for="pw-new">New Password</label><input id="pw-new" type="password" autocomplete="new-password" minLength={MIN_PASSWORD_LENGTH} placeholder="New password" value={pw.next} onInput={(event) => setPw({ ...pw, next: event.currentTarget.value })} /></div>
        </div>
        <div class="form-group" style="max-width:280px;"><label for="pw-confirm">Confirm New Password</label><input id="pw-confirm" type="password" autocomplete="new-password" placeholder="Confirm new password" value={pw.confirm} onInput={(event) => setPw({ ...pw, confirm: event.currentTarget.value })} /></div>
        <div style="display:flex;gap:0.75rem;align-items:center;flex-wrap:wrap;margin-top:0.5rem;">
          <button type="submit" class="btn btn-primary" disabled={changing}>
            {changing ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Updating…</> : <><i class="fas fa-key" aria-hidden="true"></i> Change Password</>}
          </button>
          <button type="button" class="btn btn-outline btn-sm" onClick={onClose}>Close</button>
        </div>
      </form>
    </ModalDrawer>
  );
}
