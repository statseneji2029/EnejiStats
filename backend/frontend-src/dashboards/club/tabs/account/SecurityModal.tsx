/** SecurityModal — change the club's sign-in password (POST /club/{uid}/change-password). */
import { useState } from 'preact/hooks';
import { ApiError, clubApi } from '../../api';
import ModalDrawer from '../../components/ModalDrawer';
import { useDashboard } from '../../state/useClubDashboard';

const MIN_PASSWORD_LENGTH = 6; // enforced by POST /club/{uid}/change-password

export default function SecurityModal({ onClose }: { onClose: () => void }) {
  const { uid, toast } = useDashboard();
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [changing, setChanging] = useState(false);

  const changePassword = async (event: Event) => {
    event.preventDefault();
    if (changing) return;
    if (!pw.current || !pw.next || !pw.confirm) { toast('Fill in all fields', 'warning'); return; }
    if (pw.next.length < MIN_PASSWORD_LENGTH) { toast(`Your new password must be at least ${MIN_PASSWORD_LENGTH} characters.`, 'warning'); return; }
    if (pw.next !== pw.confirm) { toast('Passwords do not match', 'error'); return; }
    setChanging(true);
    try {
      await clubApi.changePassword(uid, pw.current, pw.next);
      toast('Password changed!', 'success');
      setPw({ current: '', next: '', confirm: '' });
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Your password could not be changed.', 'error');
    } finally { setChanging(false); }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-sliders" aria-hidden="true"></i> Settings</>} onClose={onClose} width={640} labelId="cd-security-title">
      <form class="settings-section" onSubmit={changePassword}>
        <h4><i class="fas fa-key" style="color:var(--primary);margin-right:0.4rem;" aria-hidden="true"></i>Change Password</h4>
        <div class="form-row">
          <div class="form-group"><label for="cd-pw-current">Current Password</label><input id="cd-pw-current" type="password" autocomplete="current-password" data-autofocus placeholder="Current password" value={pw.current} onInput={(event) => setPw({ ...pw, current: event.currentTarget.value })} /></div>
          <div class="form-group"><label for="cd-pw-new">New Password</label><input id="cd-pw-new" type="password" autocomplete="new-password" minLength={MIN_PASSWORD_LENGTH} placeholder="New password" value={pw.next} onInput={(event) => setPw({ ...pw, next: event.currentTarget.value })} /></div>
        </div>
        <div class="form-group" style="max-width:280px;"><label for="cd-pw-confirm">Confirm New Password</label><input id="cd-pw-confirm" type="password" autocomplete="new-password" placeholder="Confirm new password" value={pw.confirm} onInput={(event) => setPw({ ...pw, confirm: event.currentTarget.value })} /></div>
        <div class="btn-row">
          <button type="submit" class="btn btn-primary" disabled={changing}>
            {changing ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Updating…</> : <><i class="fas fa-key" aria-hidden="true"></i> Change Password</>}
          </button>
          <button type="button" class="btn btn-outline btn-sm" onClick={onClose}>Close</button>
        </div>
      </form>
    </ModalDrawer>
  );
}
