/** Register a club on its behalf (POST /api/auth/register, role=club). The home ground must be a registered venue. */
import { useState } from 'preact/hooks';
import { authApi, registrationApi } from '../../api';
import { errorText, text } from '../../lib/format';
import { useDco } from '../../state/useDco';
import type { Dict } from '../../types';
import { DirectorySearch, EMAIL, EMPTY_PLACE, EmailField, Field, GpsCapture, ImagePicker, LegalConsent, PasswordFields, PlaceFields, legalRecord, passwordProblems, type Gps, type Place } from './fields';
import CataloguePicker from '../../components/CataloguePicker';

const BLANK = {
  club_level: '', club_name: '', club_nickname: '', founded: '', full_name: '', city: '', email: '', phone: '', whatsapp: '', club_email: '', club_phone: '',
  website: '', is_registered: false, cac_number: '', password: '', confirm_password: '',
};
const venueLabel = (v: Dict) => ({ title: text(v.venue_name || v.name), detail: [text(v.full_address || v.address), text(v.lga), text(v.state)].filter(Boolean).join(' · ') });

export default function ClubForm({ onRegistered, onNeedVenue }: { onRegistered: () => void; onNeedVenue: () => void }) {
  const { toast, reload } = useDco();
  const [form, setForm] = useState(BLANK);
  const [place, setPlace] = useState<Place>(EMPTY_PLACE);
  const [office, setOffice] = useState<Gps | null>(null);
  const [ground, setGround] = useState<Dict | null>(null);
  const [second, setSecond] = useState<Dict | null>(null);
  const [logo, setLogo] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [emailFree, setEmailFree] = useState<boolean | null>(null);
  const [errors, setErrors] = useState<Dict>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Dict | null>(null);
  const set = <K extends keyof typeof BLANK>(key: K, value: (typeof BLANK)[K]) => setForm((current) => ({ ...current, [key]: value }));
  const input = (key: keyof typeof BLANK) => (event: Event) => set(key, (event.currentTarget as HTMLInputElement).value as never);
  const searchVenues = (q: string, signal: AbortSignal) => registrationApi.venues({ q, country: place.country_code }, signal).then((r) => (r.venues ?? r.results ?? []) as Dict[]);

  const validate = (): Dict => {
    const e: Dict = {};
    if (!form.club_name.trim()) e.club_name = 'Enter the club name.';
    if (!form.club_level) e.club_level = 'Choose the club level.';
    if (!form.city.trim()) e.city = 'Enter the city or district.';
    if (!form.full_name.trim()) e.full_name = 'Enter the name of the club official.';
    if (form.founded && (!/^\d{4}$/.test(form.founded) || Number(form.founded) > new Date().getFullYear() || Number(form.founded) < 1850)) e.founded = 'Enter a valid year.';
    if (!ground) e.ground = 'Choose the home ground from the registered venues.';
    if (!EMAIL.test(form.email.trim())) e.email = 'Enter a valid email address.'; else if (emailFree === false) e.email = 'This email is already registered.';
    if (form.club_email && !EMAIL.test(form.club_email.trim())) e.club_email = 'Enter a valid email address.';
    if (form.is_registered && !form.cac_number.trim()) e.cac_number = 'Enter the registration (CAC) number.';
    if (!place.country) e.country = 'Choose the country.'; if (!place.state) e.state = 'Choose the state or region.'; if (!place.lga) e.lga = 'Choose the local area.';
    const weak = passwordProblems(form.password);
    if (weak) e.password = weak;
    if (form.password !== form.confirm_password) e.confirm_password = 'The passwords do not match.';
    if (!consent) e.consent = 'A club official must accept the terms before you register the club.';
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
    data.append('role', 'club'); data.append('registered_by', 'dco');
    (['club_level', 'club_name', 'club_nickname', 'founded', 'full_name', 'city', 'phone', 'whatsapp', 'club_phone', 'website', 'password', 'confirm_password'] as const).forEach((key) => add(key, form[key]));
    add('email', form.email.trim().toLowerCase()); add('club_email', form.club_email.trim().toLowerCase());
    data.append('is_registered', String(form.is_registered)); if (form.is_registered) add('cac_number', form.cac_number);
    add('country', place.country); add('country_code', place.country_code); add('state', place.state); add('lga', place.lga);
    if (office) { data.append('club_office_gps_lat', String(office.lat)); data.append('club_office_gps_lng', String(office.lng)); data.append('club_office_gps_acc', String(office.accuracy)); }
    const g = ground!;
    add('primary_ground_id', g.venue_id || g.id); add('stadium', g.venue_name || g.name); add('stadium_address', g.full_address || g.address);
    add('stadium_gps_lat', g.gps_lat ?? g.venue_gps_lat); add('stadium_gps_lng', g.gps_lng ?? g.venue_gps_lng);
    data.append('has_secondary_stadium', String(!!second));
    if (second) { add('secondary_ground_id', second.venue_id || second.id); add('stadium2', second.venue_name || second.name); add('stadium2_address', second.full_address || second.address); add('stadium_gps2_lat', second.gps_lat ?? second.venue_gps_lat); add('stadium_gps2_lng', second.gps_lng ?? second.venue_gps_lng); }
    data.append('privacy_accepted', 'true'); data.append('terms_accepted', 'true'); data.append('terms_accepted_at', new Date().toISOString()); data.append('legal_acceptance', legalRecord());
    if (logo) data.append('logo', logo);
    setBusy(true);
    try {
      const result = await authApi.register(data);
      setDone({ ...result, name: form.club_name, email: form.email.trim().toLowerCase() });
      setForm(BLANK); setGround(null); setSecond(null); setLogo(null); setConsent(false); setOffice(null); setErrors({});
      void reload(['metrics']); onRegistered();
      toast('Club registered.', 'success');
    } catch (error) { toast(errorText(error, 'The club could not be registered.'), 'error', 8000); } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div class="card rg-done" role="status">
        <i class="fas fa-circle-check" aria-hidden="true"></i>
        <h3>{done.name} is registered</h3>
        <p>Club ID <strong class="dc-mono">{text(done.club_id || done.unique_id || done.user_id) || 'will be issued on approval'}</strong> · sign-in email <strong>{done.email}</strong></p>
        {text(done.message) ? <p class="dc-muted">{text(done.message)}</p> : null}
        <button type="button" class="btn btn-primary" onClick={() => setDone(null)}><i class="fas fa-shield-halved" aria-hidden="true"></i> Register another club</button>
      </div>
    );
  }

  return (
    <form class="card rg-form" onSubmit={submit} noValidate>
      <div class="card-title"><i class="fas fa-shield-halved" aria-hidden="true"></i> Register a Club</div>

      <h4 class="rg-section">Club</h4>
      <div class="form-row rg-row-3">
        <Field id="rc-name" label="Club name" required error={errors.club_name}><input id="rc-name" value={form.club_name} maxLength={100} onInput={input('club_name')} autocomplete="off" /></Field>
        <Field id="rc-nick" label="Nickname"><input id="rc-nick" value={form.club_nickname} maxLength={60} onInput={input('club_nickname')} /></Field>
        <Field id="rc-level" label="Club level" required error={errors.club_level}><CataloguePicker kind="level" appliesTo="club" id="rc-level" required value={form.club_level} placeholder="Search and select the level" onPick={(name) => set('club_level', name)} /></Field>
      </div>
      <div class="form-row rg-row-3">
        <Field id="rc-founded" label="Year founded" error={errors.founded}><input id="rc-founded" inputMode="numeric" maxLength={4} value={form.founded} onInput={input('founded')} /></Field>
        <Field id="rc-web" label="Website"><input id="rc-web" type="url" inputMode="url" value={form.website} maxLength={150} placeholder="https://" onInput={input('website')} /></Field>
        <ImagePicker id="rc-logo" label="Club badge" file={logo} onChange={setLogo} hint="JPG, PNG or WEBP · up to 5 MB" />
      </div>
      <label class="rg-check"><input type="checkbox" checked={form.is_registered} onChange={(event) => set('is_registered', event.currentTarget.checked)} /> <span>The club is a registered organisation</span></label>
      {form.is_registered ? <Field id="rc-cac" label="Registration (CAC) number" required error={errors.cac_number}><input id="rc-cac" value={form.cac_number} maxLength={40} onInput={input('cac_number')} /></Field> : null}

      <h4 class="rg-section">Location</h4>
      <PlaceFields idPrefix="rc" value={place} onChange={(next) => { setPlace(next); if (next.country_code !== place.country_code) { setGround(null); setSecond(null); } }} errors={errors} />
      <Field id="rc-city" label="City / District" required error={errors.city}><input id="rc-city" value={form.city} maxLength={80} onInput={input('city')} /></Field>
      <GpsCapture label="Club office location (optional)" value={office} onChange={setOffice} />

      <h4 class="rg-section">Home ground</h4>
      <DirectorySearch id="rc-ground" label="Primary home ground" required error={errors.ground} placeholder="Search registered venues…" selected={ground} onSelect={setGround} search={searchVenues} describe={venueLabel}
        hint="Only registered venues can be chosen, so matches at this ground can be verified." />
      {!ground ? <p class="rg-hint">Ground not listed? <button type="button" class="dc-link" onClick={onNeedVenue}>Register the venue first</button>.</p> : null}
      <DirectorySearch id="rc-ground2" label="Second ground (optional)" placeholder="Search registered venues…" selected={second} onSelect={setSecond} search={searchVenues} describe={venueLabel} />

      <h4 class="rg-section">Contact &amp; account</h4>
      <div class="form-row">
        <Field id="rc-official" label="Club official's full name" required error={errors.full_name}><input id="rc-official" value={form.full_name} maxLength={120} onInput={input('full_name')} /></Field>
        <EmailField id="rc-email" label="Sign-in email" value={form.email} onChange={(v) => set('email', v)} onAvailability={setEmailFree} error={errors.email} />
      </div>
      <div class="form-row">
        <Field id="rc-phone" label="Official's phone"><input id="rc-phone" type="tel" inputMode="tel" value={form.phone} maxLength={30} onInput={input('phone')} /></Field>
        <Field id="rc-wa" label="WhatsApp"><input id="rc-wa" type="tel" inputMode="tel" value={form.whatsapp} maxLength={30} onInput={input('whatsapp')} /></Field>
      </div>
      <div class="form-row">
        <Field id="rc-cemail" label="Club public email" error={errors.club_email}><input id="rc-cemail" type="email" inputMode="email" value={form.club_email} maxLength={120} onInput={input('club_email')} /></Field>
        <Field id="rc-cphone" label="Club public phone"><input id="rc-cphone" type="tel" inputMode="tel" value={form.club_phone} maxLength={30} onInput={input('club_phone')} /></Field>
      </div>
      <PasswordFields idPrefix="rc" password={form.password} confirm={form.confirm_password} onChange={(key, value) => set(key, value)} errors={errors} />
      <LegalConsent id="rc-consent" checked={consent} onChange={setConsent} subject="an authorised official of the club" error={errors.consent} />

      <button type="submit" class="btn btn-primary btn-block" disabled={busy}>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Registering…</> : <><i class="fas fa-shield-halved" aria-hidden="true"></i> Register club</>}</button>
    </form>
  );
}
