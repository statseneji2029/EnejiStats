/**
 * AccountTab — laid out like the player Account tab: one "Account Settings"
 * card with Edit Profile (badge, contact details, bio), Management Team,
 * Security (password), Account Information and the Danger Zone (account
 * deletion request, logout). The support desk sits on its own sub-tab.
 *
 * Identity set at registration (club name, level, club ID, sign-in email, CAC
 * number, location) is read-only for the club.
 */
import { useEffect, useState } from 'preact/hooks';
import { ApiError, clubApi } from '../api';
import EmptyState from '../components/EmptyState';
import ManagementModal from '../components/ManagementModal';
import SubTabs from '../components/SubTabs';
import { badgeFallback, clubBadge, clubEmail, clubLevel, clubName, clubNickname, clubPhone, clubUid, fmtDate, imageFallback } from '../lib/format';
import { useDashboard } from '../state/useClubDashboard';
import { useManagement } from '../state/useManagement';
import ContentManagers from './account/ContentManagers';
import DangerZone from './account/DangerZone';
import SecurityModal from './account/SecurityModal';
import SupportPanel from './account/SupportPanel';

const MAX_BADGE_BYTES = 5 * 1024 * 1024;   // enforced by POST /club/{uid}/logo
type Section = 'settings' | 'manager' | 'support';
interface EditForm { club_nickname: string; phone: string; whatsapp: string; club_email: string; website: string; jersey_color: string; bio: string; }

export default function AccountTab({ active }: { active: boolean }) {
  const { data, uid, toast, patch, reload, requestedSubTab } = useDashboard();
  const { club, tokens } = data;
  const mgmt = useManagement();
  const [section, setSection] = useState<Section>('settings');
  const [form, setForm] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [badgeFile, setBadgeFile] = useState<File | null>(null);
  const [badgePreview, setBadgePreview] = useState<string | null>(null);
  const [securityOpen, setSecurityOpen] = useState(false);

  const name = clubName(club);
  const startEdit = () => setForm({
    club_nickname: clubNickname(club), phone: clubPhone(club), whatsapp: String(club?.whatsapp || ''), club_email: String(club?.club_email || ''),
    website: String(club?.website || ''), jersey_color: String(club?.jersey_color || ''), bio: String(club?.bio || ''),
  });

  useEffect(() => {
    if (!active) return;
    if (requestedSubTab === 'support' || requestedSubTab === 'manager') setSection(requestedSubTab);
    else if (requestedSubTab === 'edit') { setSection('settings'); startEdit(); }
    else if (requestedSubTab === 'security') { setSection('settings'); setSecurityOpen(true); }
  }, [active, requestedSubTab]);
  useEffect(() => () => { if (badgePreview) URL.revokeObjectURL(badgePreview); }, [badgePreview]);

  const set = (key: keyof EditForm) => (event: Event) => {
    const value = (event.currentTarget as HTMLInputElement | HTMLTextAreaElement).value;
    setForm((current) => (current ? { ...current, [key]: value } : current));
  };

  const selectBadge = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast('Choose an image file for the club badge.', 'warning'); return; }
    if (file.size > MAX_BADGE_BYTES) { toast('The badge image must be 5 MB or smaller.', 'warning'); return; }
    setBadgeFile(file);
    setBadgePreview(URL.createObjectURL(file));
  };
  const clearBadge = () => { setBadgeFile(null); setBadgePreview(null); };
  const cancelEdit = () => { setForm(null); clearBadge(); };

  /** Saves the details, then the badge when a new image was chosen (POST /club/{uid}/logo is a separate upload). */
  const save = async (event: Event) => {
    event.preventDefault();
    if (!form || saving) return;
    setSaving(true);
    try {
      const changes = Object.fromEntries((Object.keys(form) as Array<keyof EditForm>).map((key) => [key, form[key].trim()]));
      const result = await clubApi.updateProfile(uid, changes);
      if (result?.club) patch((current) => ({ club: { ...current.club, ...result.club } }));
      else await reload(['profile']);
      let badgeSaved = true;
      if (badgeFile) {
        try {
          const upload = await clubApi.uploadBadge(uid, badgeFile);
          if (upload?.photo_url) patch((current) => ({ club: current.club ? { ...current.club, photo_url: upload.photo_url } : current.club }));
          else await reload(['profile']);
        } catch { badgeSaved = false; }
      }
      if (badgeSaved) { toast('Club profile updated!', 'success'); cancelEdit(); }
      else { toast('Your details were saved, but the badge could not be uploaded. Please try the badge again.', 'warning', 7000); }
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Your changes could not be saved. Please try again.', 'error');
    } finally { setSaving(false); }
  };

  return (
    <div>
      <SubTabs label="Account sections" active={section} onChange={setSection} items={[
        { id: 'settings', label: 'Settings', icon: 'fa-gear' },
        { id: 'manager', label: 'Content Manager', icon: 'fa-user-tie' },
        { id: 'support', label: 'Support', icon: 'fa-headset' },
      ]} />

      {mgmt.target !== null ? <ManagementModal key={String(mgmt.target)} person={mgmt.person} busy={mgmt.busy} onSave={mgmt.save} onDelete={mgmt.remove} onClose={mgmt.close} /> : null}
      {securityOpen ? <SecurityModal onClose={() => setSecurityOpen(false)} /> : null}

      {section === 'settings' ? (
        <div class="card">
          <div class="card-title"><i class="fas fa-gear" aria-hidden="true"></i> Account Settings</div>

          <div class="settings-section">
            <h4>Edit Profile</h4>
            <p class="settings-section__hint">Update your badge, nickname, contact details, website, default jersey colour and club bio. These appear on your Club Profile and pre-fill your match and stats requests.</p>
            {form ? (
              <form onSubmit={save}>
                <div class="form-group">
                  <span class="form-label">Club Badge / Photo</span>
                  <div class="badge-edit-row">
                    <img class="badge-edit-img" src={badgePreview || clubBadge(club)} alt={`${name} badge preview`} onError={imageFallback(badgeFallback(name))} />
                    <label class="btn btn-outline btn-sm file-btn"><i class="fas fa-camera" aria-hidden="true"></i> Change Badge<input type="file" accept="image/*" onChange={selectBadge} /></label>
                    {badgePreview ? <button type="button" class="btn btn-ghost btn-sm" disabled={saving} onClick={clearBadge}>Remove</button> : null}
                  </div>
                </div>
                <div class="form-row">
                  <div class="form-group"><label for="cd-edit-nick">Nickname</label><input id="cd-edit-nick" type="text" maxLength={80} value={form.club_nickname} onInput={set('club_nickname')} placeholder="e.g. The Lions" /></div>
                  <div class="form-group"><label for="cd-edit-jersey">Default Jersey Colour</label><input id="cd-edit-jersey" type="text" maxLength={60} value={form.jersey_color} onInput={set('jersey_color')} placeholder="e.g. Blue and White" /></div>
                </div>
                <div class="form-row">
                  <div class="form-group"><label for="cd-edit-phone">Phone</label><input id="cd-edit-phone" type="tel" autocomplete="tel" maxLength={24} value={form.phone} onInput={set('phone')} placeholder="+234..." /></div>
                  <div class="form-group"><label for="cd-edit-whatsapp">WhatsApp</label><input id="cd-edit-whatsapp" type="tel" maxLength={24} value={form.whatsapp} onInput={set('whatsapp')} placeholder="+234..." /></div>
                </div>
                <div class="form-row">
                  <div class="form-group"><label for="cd-edit-email">Public Club Email</label><input id="cd-edit-email" type="email" maxLength={160} value={form.club_email} onInput={set('club_email')} placeholder="contact@yourclub.com" /></div>
                  <div class="form-group"><label for="cd-edit-website">Website</label><input id="cd-edit-website" type="url" maxLength={200} value={form.website} onInput={set('website')} placeholder="https://..." /></div>
                </div>
                <div class="form-group"><label for="cd-edit-bio">Club History &amp; Bio</label><textarea id="cd-edit-bio" rows={5} maxLength={3000} value={form.bio} onInput={set('bio')} placeholder="Tell players, scouts and other clubs about your club..."></textarea></div>
                <div class="btn-row">
                  <button type="button" class="btn btn-outline btn-sm" onClick={cancelEdit} disabled={saving}>Cancel</button>
                  <button type="submit" class="btn btn-primary" disabled={saving}>{saving ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Saving…</> : <><i class="fas fa-save" aria-hidden="true"></i> Save Changes</>}</button>
                </div>
              </form>
            ) : (
              <div class="badge-edit-row">
                <img class="badge-edit-img" src={clubBadge(club)} alt={`${name} badge`} onError={imageFallback(badgeFallback(name))} />
                <button type="button" class="btn btn-primary" onClick={startEdit}><i class="fas fa-edit" aria-hidden="true"></i> Edit Profile</button>
              </div>
            )}
          </div>

          <div class="section-divider"></div>

          <div class="settings-section">
            <h4>Management Team</h4>
            <p class="settings-section__hint">The people who run the club, shown on your Club Profile.</p>
            {mgmt.team.length === 0 ? <EmptyState compact icon="fa-users-slash" title="No management personnel added yet" />
              : mgmt.team.map((person, index) => (
                <div key={`${person.position}-${person.name}-${index}`} class="mgmt-person-row">
                  <span class="mgmt-pos-chip">{person.position}</span>
                  <span class="mgmt-name">{person.name}</span>
                  <button type="button" class="mgmt-edit-btn" onClick={() => mgmt.edit(index)}><i class="fas fa-pen" aria-hidden="true"></i> Edit</button>
                </div>
              ))}
            <button type="button" class="btn btn-outline btn-sm settings-section__action" onClick={mgmt.add}><i class="fas fa-plus" aria-hidden="true"></i> Add Personnel</button>
          </div>

          <div class="section-divider"></div>

          <div class="settings-section">
            <h4>Security</h4>
            <p class="settings-section__hint">Change the password you use to sign in.</p>
            <button type="button" class="settings-open-btn" onClick={() => setSecurityOpen(true)}><i class="fas fa-sliders" aria-hidden="true"></i> Open Settings</button>
          </div>

          <div class="section-divider"></div>

          <div class="settings-section">
            <h4>Account Information</h4>
            <dl class="kv-grid" style="max-width:520px;">
              <dt class="kv-k">Club ID</dt><dd class="kv-v cd-mono">{clubUid(club) || uid}</dd>
              <dt class="kv-k">Club Name</dt><dd class="kv-v">{name}</dd>
              <dt class="kv-k">Sign-in Email</dt><dd class="kv-v kv-v--raw">{club?.email || clubEmail(club) || '—'}</dd>
              <dt class="kv-k">Category</dt><dd class="kv-v">{clubLevel(club) || '—'}</dd>
              <dt class="kv-k">Country</dt><dd class="kv-v">{club?.country || '—'}</dd>
              <dt class="kv-k">Verification</dt><dd class="kv-v">{club?.is_verified ? 'Verified' : 'Not yet verified'}</dd>
              <dt class="kv-k">Token Balance</dt><dd class="kv-v">{tokens.balance ?? 0} tokens{tokens.locked ? ` · ${tokens.locked} reserved` : ''}</dd>
              {club?.created_at ? <><dt class="kv-k">Member Since</dt><dd class="kv-v">{fmtDate(club.created_at)}</dd></> : null}
            </dl>
          </div>

          <div class="section-divider"></div>

          <DangerZone active={active && section === 'settings'} accountName={`the ${name} club account`} />
        </div>
      ) : section === 'manager' ? <ContentManagers active={active} /> : <SupportPanel active={active && section === 'support'} />}
    </div>
  );
}
