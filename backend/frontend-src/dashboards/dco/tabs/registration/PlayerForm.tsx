/** Register a player on their behalf (POST /api/auth/register, role=player). */
import { useState } from 'preact/hooks';
import { authApi, registrationApi } from '../../api';
import { errorText, text } from '../../lib/format';
import { useDco } from '../../state/useDco';
import { POSITION_GROUPS, formatPositions, positionCategory, positionName } from '../../lib/positions';
import type { Dict } from '../../types';
import { DirectorySearch, EMAIL, EMPTY_PLACE, EmailField, Field, GpsCapture, ImagePicker, LegalConsent, PasswordFields, PlaceFields, legalRecord, passwordProblems, type Gps, type Place } from './fields';
import CataloguePicker from '../../components/CataloguePicker';

const BLANK = {
  player_level: '', first_name: '', middle_name: '', last_name: '', dob: '', dob_visible: true, gender: '', height: '', weight: '', nationality: 'Nigerian',
  dominant_foot: '', preferred_position: '', secondary_positions: [] as string[], current_club: '', detailed_address: '',
  email: '', phone: '', whatsapp: '', password: '', confirm_password: '',
};

export default function PlayerForm({ onRegistered }: { onRegistered: () => void }) {
  const { toast, reload } = useDco();
  const [form, setForm] = useState(BLANK);
  const [place, setPlace] = useState<Place>(EMPTY_PLACE);
  const [gps, setGps] = useState<Gps | null>(null);
  const [club, setClub] = useState<Dict | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [emailFree, setEmailFree] = useState<boolean | null>(null);
  const [errors, setErrors] = useState<Dict>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Dict | null>(null);
  const set = <K extends keyof typeof BLANK>(key: K, value: (typeof BLANK)[K]) => setForm((current) => ({ ...current, [key]: value }));
  const input = (key: keyof typeof BLANK) => (event: Event) => set(key, (event.currentTarget as HTMLInputElement).value as never);

  // One primary position; the category is read from it and can never disagree with it.
  const category = positionCategory(form.preferred_position);
  const secondary = form.secondary_positions.filter((code) => code !== form.preferred_position);
  const choosePrimary = (code: string) => setForm((current) => ({ ...current, preferred_position: code, secondary_positions: current.secondary_positions.filter((p) => p !== code) }));
  const toggleSecondary = (code: string) => set('secondary_positions', form.secondary_positions.includes(code) ? form.secondary_positions.filter((p) => p !== code) : [...form.secondary_positions, code]);

  const validate = (): Dict => {
    const e: Dict = {};
    const need = (key: keyof typeof BLANK, message: string) => { if (!text(form[key])) e[key] = message; };
    need('player_level', 'Choose the player level.'); need('first_name', 'Enter the first name.'); need('last_name', 'Enter the last name.');
    need('dob', 'Enter the date of birth.'); need('gender', 'Choose the gender.'); need('dominant_foot', 'Choose the dominant foot.');
    need('preferred_position', 'Choose the one primary position.'); need('detailed_address', 'Enter the street address.');
    if (form.dob && new Date(form.dob) > new Date()) e.dob = 'The date of birth cannot be in the future.';
    if (!EMAIL.test(form.email.trim())) e.email = 'Enter a valid email address.'; else if (emailFree === false) e.email = 'This email is already registered.';
    if (!place.country) e.country = 'Choose the country.'; if (!place.state) e.state = 'Choose the state or region.'; if (!place.lga) e.lga = 'Choose the local area.';
    const weak = passwordProblems(form.password);
    if (weak) e.password = weak;
    if (form.password !== form.confirm_password) e.confirm_password = 'The passwords do not match.';
    if (!consent) e.consent = 'The player must accept the terms before you register them.';
    return e;
  };

  const submit = async (event: Event) => {
    event.preventDefault();
    if (busy) return;
    const problems = validate();
    setErrors(problems);
    if (Object.keys(problems).length) { toast('Please complete the highlighted fields.', 'warning'); document.querySelector<HTMLElement>('.rg-form .has-error input, .rg-form .has-error select')?.focus(); return; }
    const data = new FormData();
    const add = (key: string, value: unknown) => { const s = text(value); if (s) data.append(key, s); };
    data.append('role', 'player'); data.append('registered_by', 'dco');
    (['player_level', 'first_name', 'middle_name', 'last_name', 'dob', 'gender', 'height', 'weight', 'nationality', 'dominant_foot', 'preferred_position', 'detailed_address', 'phone', 'whatsapp', 'password', 'confirm_password'] as const).forEach((key) => add(key, form[key]));
    add('email', form.email.trim().toLowerCase());
    data.append('dob_visible', String(form.dob_visible));
    data.append('secondary_positions', JSON.stringify(secondary));
    add('position_category', category);
    add('current_club', club ? club.club_name || club.name : form.current_club); add('club_id', club?.club_id);
    add('country', place.country); add('country_code', place.country_code); add('state', place.state); add('lga', place.lga);
    if (gps) { data.append('gps_lat', String(gps.lat)); data.append('gps_lng', String(gps.lng)); data.append('gps_acc', String(gps.accuracy)); }
    data.append('privacy_accepted', 'true'); data.append('terms_accepted', 'true'); data.append('terms_accepted_at', new Date().toISOString()); data.append('legal_acceptance', legalRecord());
    if (photo) data.append('photo', photo);
    setBusy(true);
    try {
      const result = await authApi.register(data);
      setDone({ ...result, name: `${form.first_name} ${form.last_name}`, email: form.email.trim().toLowerCase() });
      setForm(BLANK); setClub(null); setPhoto(null); setConsent(false); setGps(null); setErrors({});
      void reload(['metrics']); onRegistered();
      toast('Player registered.', 'success');
    } catch (error) { toast(errorText(error, 'The player could not be registered.'), 'error', 8000); } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div class="card rg-done" role="status">
        <i class="fas fa-circle-check" aria-hidden="true"></i>
        <h3>{done.name} is registered</h3>
        <p>Player ID <strong class="dc-mono">{text(done.player_id || done.unique_id || done.user_id) || 'will be issued on approval'}</strong> · sign-in email <strong>{done.email}</strong></p>
        {text(done.message) ? <p class="dc-muted">{text(done.message)}</p> : null}
        <button type="button" class="btn btn-primary" onClick={() => setDone(null)}><i class="fas fa-user-plus" aria-hidden="true"></i> Register another player</button>
      </div>
    );
  }

  return (
    <form class="card rg-form" onSubmit={submit} noValidate>
      <div class="card-title"><i class="fas fa-person-running" aria-hidden="true"></i> Register a Player</div>

      <h4 class="rg-section">Identity</h4>
      <div class="form-row rg-row-3">
        <Field id="rp-first" label="First name" required error={errors.first_name}><input id="rp-first" value={form.first_name} maxLength={60} onInput={input('first_name')} autocomplete="off" /></Field>
        <Field id="rp-middle" label="Middle name"><input id="rp-middle" value={form.middle_name} maxLength={60} onInput={input('middle_name')} autocomplete="off" /></Field>
        <Field id="rp-last" label="Last name" required error={errors.last_name}><input id="rp-last" value={form.last_name} maxLength={60} onInput={input('last_name')} autocomplete="off" /></Field>
      </div>
      <div class="form-row rg-row-3">
        <Field id="rp-dob" label="Date of birth" required error={errors.dob}><input id="rp-dob" type="date" value={form.dob} max={new Date().toISOString().slice(0, 10)} onInput={input('dob')} /></Field>
        <Field id="rp-gender" label="Gender" required error={errors.gender}><select id="rp-gender" class="dc-select" value={form.gender} onChange={input('gender')}><option value="">Select…</option><option value="Male">Male</option><option value="Female">Female</option></select></Field>
        <Field id="rp-nat" label="Nationality"><input id="rp-nat" value={form.nationality} maxLength={60} onInput={input('nationality')} /></Field>
      </div>
      <label class="rg-check"><input type="checkbox" checked={form.dob_visible} onChange={(event) => set('dob_visible', event.currentTarget.checked)} /> <span>Show the date of birth on the public profile</span></label>

      <h4 class="rg-section">Football profile</h4>
      <div class="form-row rg-row-3">
        <Field id="rp-level" label="Player level" required error={errors.player_level}>
          <CataloguePicker kind="level" appliesTo="player" id="rp-level" required value={form.player_level} placeholder="Search and select the level" onPick={(name) => set('player_level', name)} />
        </Field>
        <Field id="rp-pos" label="Primary position" required error={errors.preferred_position} hint="One position only — where the player plays most.">
          <select id="rp-pos" class="dc-select" value={form.preferred_position} onChange={(event) => choosePrimary(event.currentTarget.value)}>
            <option value="">Select…</option>
            {POSITION_GROUPS.map(([group, codes]) => <optgroup key={group} label={`${group}s`}>{codes.map((code) => <option key={code} value={code}>{code} — {positionName(code)}</option>)}</optgroup>)}
          </select>
        </Field>
        <Field id="rp-cat" label="Position category" hint="Set automatically from the primary position.">
          <output id="rp-cat" class={`rg-derived ${category ? 'is-set' : ''}`}>{category || 'Choose the primary position'}</output>
        </Field>
      </div>
      <fieldset class="rg-positions" disabled={!form.preferred_position}>
        <legend>Secondary positions <span class="dc-muted">(optional — select every other position the player can play)</span></legend>
        {POSITION_GROUPS.map(([group, codes]) => (
          <div key={group} class="rg-positions__group">
            <span class="rg-positions__label">{group}s</span>
            <div class="rg-chips">
              {codes.filter((code) => code !== form.preferred_position).map((code) => (
                <label key={code} class={`rg-chip ${form.secondary_positions.includes(code) ? 'is-on' : ''}`} title={positionName(code)}>
                  <input type="checkbox" checked={form.secondary_positions.includes(code)} onChange={() => toggleSecondary(code)} /> {code}
                </label>
              ))}
            </div>
          </div>
        ))}
      </fieldset>
      {form.preferred_position ? <p class="rg-position-preview" role="status"><i class="fas fa-shirt" aria-hidden="true"></i> Shown on the player card as <strong>{formatPositions(form.preferred_position, secondary)}</strong></p> : null}
      <div class="form-row rg-row-3">
        <Field id="rp-foot" label="Dominant foot" required error={errors.dominant_foot}><select id="rp-foot" class="dc-select" value={form.dominant_foot} onChange={input('dominant_foot')}><option value="">Select…</option><option value="Right">Right</option><option value="Left">Left</option><option value="Both">Both</option></select></Field>
        <Field id="rp-height" label="Height (cm)"><input id="rp-height" type="number" inputMode="numeric" min="100" max="230" value={form.height} onInput={input('height')} /></Field>
        <Field id="rp-weight" label="Weight (kg)"><input id="rp-weight" type="number" inputMode="numeric" min="30" max="150" value={form.weight} onInput={input('weight')} /></Field>
      </div>
      <DirectorySearch id="rp-club" label="Current club" placeholder="Search registered clubs…" selected={club} onSelect={setClub} hint="Leave empty for a player without a club."
        search={(q, signal) => registrationApi.clubs(q, signal).then((r) => (r.clubs ?? r.results ?? []) as Dict[])}
        describe={(c) => ({ title: text(c.club_name || c.name), detail: [text(c.club_id), text(c.city), text(c.state)].filter(Boolean).join(' · ') })} />
      {!club ? <Field id="rp-club-free" label="Or type the club name (if it is not registered)"><input id="rp-club-free" value={form.current_club} maxLength={100} onInput={input('current_club')} /></Field> : null}

      <h4 class="rg-section">Location</h4>
      <PlaceFields idPrefix="rp" value={place} onChange={setPlace} errors={errors} />
      <Field id="rp-address" label="Street / detailed address" required error={errors.detailed_address}><input id="rp-address" value={form.detailed_address} maxLength={200} onInput={input('detailed_address')} /></Field>
      <GpsCapture label="Location where the player is being registered (optional)" value={gps} onChange={setGps} />

      <h4 class="rg-section">Account</h4>
      <div class="form-row">
        <EmailField id="rp-email" label="Player's email" value={form.email} onChange={(v) => set('email', v)} onAvailability={setEmailFree} error={errors.email} />
        <Field id="rp-phone" label="Phone"><input id="rp-phone" type="tel" inputMode="tel" value={form.phone} maxLength={30} onInput={input('phone')} /></Field>
      </div>
      <div class="form-row">
        <Field id="rp-wa" label="WhatsApp"><input id="rp-wa" type="tel" inputMode="tel" value={form.whatsapp} maxLength={30} onInput={input('whatsapp')} /></Field>
        <ImagePicker id="rp-photo" label="Profile photo" file={photo} onChange={setPhoto} hint="JPG, PNG or WEBP · up to 5 MB" />
      </div>
      <PasswordFields idPrefix="rp" password={form.password} confirm={form.confirm_password} onChange={(key, value) => set(key, value)} errors={errors} />
      <LegalConsent id="rp-consent" checked={consent} onChange={setConsent} subject="the player (or their guardian)" error={errors.consent} />

      <button type="submit" class="btn btn-primary btn-block" disabled={busy}>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Registering…</> : <><i class="fas fa-user-plus" aria-hidden="true"></i> Register player</>}</button>
    </form>
  );
}
