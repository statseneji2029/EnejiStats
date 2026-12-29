/**
 * AccountTab — editable contact details and photo, privacy & security
 * settings, read-only account information and the account deletion request.
 *
 * Identity fields set at registration (name, date of birth, position,
 * playing category, player ID, email) are read-only for the player.
 */
import { useEffect, useState } from 'preact/hooks';
import { ApiError, playerApi } from '../api';
import { imageFallback, initialsAvatar, playerCategory, playerPhoto, playerPositionCategory, playerPositionDisplay, playerShortName } from '../lib/format';
import { useDashboard } from '../state/usePlayerDashboard';
import DangerZone from './account/DangerZone';
import SettingsModal from './account/SettingsModal';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

interface EditForm { current_club: string; phone: string; whatsapp: string; instagram: string; twitter: string; }

export default function AccountTab({ active }: { active: boolean }) {
  const { data, uid, toast, patch, reload, requestedSubTab } = useDashboard();
  const { player } = data;
  const [form, setForm] = useState<EditForm | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => { if (active && requestedSubTab === 'settings') setSettingsOpen(true); }, [active, requestedSubTab]);
  useEffect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview); }, [photoPreview]);

  const photoUrl = playerPhoto(player);
  const fallback = initialsAvatar(playerShortName(player), 96);
  const playerId = String(player?.player_id || player?.user_id || player?._id || uid);
  const positionDisplay = playerPositionDisplay(player);

  const startEdit = () => setForm({
    current_club: player?.current_club || player?.club || '', phone: player?.phone || '', whatsapp: player?.whatsapp || '',
    instagram: player?.instagram || '', twitter: player?.twitter || '',
  });
  const clearPhoto = () => { setPhotoFile(null); setPhotoPreview(null); };
  const cancelEdit = () => { setForm(null); clearPhoto(); };
  const set = (key: keyof EditForm) => (event: Event) => {
    const value = (event.currentTarget as HTMLInputElement).value;
    setForm((current) => (current ? { ...current, [key]: value } : current));
  };

  const selectPhoto = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast('Choose an image file for your profile photo.', 'warning'); return; }
    if (file.size > MAX_PHOTO_BYTES) { toast('Profile photos must be 5 MB or smaller.', 'warning'); return; }
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
  };

  const save = async (event: Event) => {
    event.preventDefault();
    if (!form || saving) return;
    setSaving(true);
    try {
      const body = new FormData();
      (Object.keys(form) as Array<keyof EditForm>).forEach((key) => body.append(key, form[key].trim()));
      if (photoFile) body.append('photo', photoFile);
      const result = await playerApi.updateProfile(uid, body);
      if (result?.player) patch((current) => ({ player: { ...current.player, ...result.player } }));
      else await reload(['profile']);
      void reload(['contactCard']);
      if (result?.photo_uploaded === false) toast('Your details were saved, but the photo could not be uploaded. Please try the photo again.', 'warning', 7000);
      else toast('Profile updated!', 'success');
      cancelEdit();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Your changes could not be saved. Please try again.', 'error');
    } finally { setSaving(false); }
  };

  return (
    <div>
      <div class="card">
        <div class="card-title"><i class="fas fa-gear" aria-hidden="true"></i> Account Settings</div>

        <div class="settings-section">
          <h4>Edit Profile</h4>
          <p class="settings-section__hint">Update your photo, club, and contact details.</p>
          {form ? (
            <form onSubmit={save}>
              <div class="form-group">
                <span class="form-label">Profile Photo</span>
                <div style="display:flex;align-items:center;gap:0.85rem;flex-wrap:wrap;">
                  <img class="edit-photo-preview" src={photoPreview || photoUrl} alt="Profile photo preview" onError={imageFallback(fallback)} />
                  <label class="btn btn-outline btn-sm" style="cursor:pointer;">
                    <i class="fas fa-camera" aria-hidden="true"></i> Change Photo
                    <input type="file" accept="image/*" class="sr-only" onChange={selectPhoto} />
                  </label>
                  {photoPreview ? <button type="button" class="btn btn-sm btn-outline btn-outline-danger" onClick={clearPhoto}>Remove</button> : null}
                </div>
              </div>
              <div class="form-row">
                <div class="form-group"><label for="edit-club">Current Club</label><input id="edit-club" type="text" maxLength={120} value={form.current_club} onInput={set('current_club')} placeholder="Club name..." /></div>
                <div class="form-group"><label for="edit-phone">Phone</label><input id="edit-phone" type="tel" autocomplete="tel" maxLength={24} value={form.phone} onInput={set('phone')} placeholder="+234..." /></div>
              </div>
              <div class="form-row">
                <div class="form-group"><label for="edit-whatsapp">WhatsApp</label><input id="edit-whatsapp" type="tel" maxLength={24} value={form.whatsapp} onInput={set('whatsapp')} placeholder="+234..." /></div>
                <div class="form-group"><label for="edit-instagram">Instagram</label><input id="edit-instagram" type="text" maxLength={60} value={form.instagram} onInput={set('instagram')} placeholder="@username" /></div>
              </div>
              <div class="form-group"><label for="edit-twitter">Twitter / X</label><input id="edit-twitter" type="text" maxLength={60} value={form.twitter} onInput={set('twitter')} placeholder="@username" /></div>
              <div class="btn-row">
                <button type="button" class="btn btn-outline btn-sm" onClick={cancelEdit} disabled={saving}>Cancel</button>
                <button type="submit" class="btn btn-primary" disabled={saving}>
                  {saving ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Saving…</> : <><i class="fas fa-save" aria-hidden="true"></i> Save Changes</>}
                </button>
              </div>
            </form>
          ) : (
            <button type="button" class="btn btn-primary" onClick={startEdit}><i class="fas fa-edit" aria-hidden="true"></i> Edit Profile</button>
          )}
        </div>

        <div class="section-divider"></div>

        <div class="settings-section">
          <h4>Privacy &amp; Security</h4>
          <p class="settings-section__hint">Manage your date of birth visibility, notification preferences, and password.</p>
          <button type="button" class="settings-open-btn" onClick={() => setSettingsOpen(true)}><i class="fas fa-sliders" aria-hidden="true"></i> Open Settings</button>
        </div>

        <div class="section-divider"></div>

        <div class="settings-section">
          <h4>Account Information</h4>
          <dl class="kv-grid" style="max-width:400px;">
            <dt class="kv-k">Player ID</dt><dd class="kv-v">{playerId}</dd>
            <dt class="kv-k">Email</dt><dd class="kv-v" style="font-size:0.85rem;">{player?.email || '—'}</dd>
            <dt class="kv-k">Category</dt><dd class="kv-v">{playerCategory(player) || '—'}</dd>
            <dt class="kv-k">Position</dt><dd class="kv-v">{positionDisplay}</dd>
            <dt class="kv-k">Position category</dt><dd class="kv-v">{playerPositionCategory(player) || '—'}</dd>
            <dt class="kv-k">Verification</dt><dd class="kv-v">{player?.is_verified ? 'Verified' : 'Not yet verified'}</dd>
          </dl>
        </div>

        <div class="section-divider"></div>

        <DangerZone active={active} accountName={`the account of ${playerShortName(player) || 'this player'}`} />
      </div>

      {settingsOpen ? <SettingsModal onClose={() => setSettingsOpen(false)} /> : null}
    </div>
  );
}
