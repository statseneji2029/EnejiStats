/** CompetitionForm — create or edit a competition: schedule, places, location, fee and registration questions. */
import { useEffect, useState } from 'preact/hooks';
import { ApiError, competitionApi, locationApi } from '../api';
import { errorText, text } from '../lib/format';
import { useDash } from '../state/useDash';
import type { Competition, CustomField, Dict } from '../types';
import ModalDrawer from './ModalDrawer';
import { BusyButton, Field } from './ui';

const STATUSES = ['Draft', 'Published', 'Ongoing', 'Completed', 'Cancelled'];
const CATEGORIES = ['Tournament', 'League', 'Cup', 'Trial', 'Showcase', 'Academy Event', 'Friendly Series'];
const FIELD_TYPES: [string, string][] = [['text', 'Short text'], ['textarea', 'Long text'], ['number', 'Number'], ['date', 'Date'], ['url', 'Link'], ['email', 'Email'], ['select', 'Dropdown'], ['checkbox', 'Checkbox']];
const names = (list: unknown): string[] => (Array.isArray(list) ? list.map((item) => (typeof item === 'string' ? item : String((item as Dict)?.name ?? ''))).filter(Boolean) : []);
const day = (value: unknown): string => text(value).slice(0, 10);
const slugKey = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

const blank = {
  name: '', category: 'Tournament', status: 'Draft', startDate: '', endDate: '', deadline: '', maxTeams: '', maxBookingSlots: '', registration_fee: '',
  country: '', state: '', lga: '', city: '', detailedAddress: '', venue: '', organiserName: '', organiserPhone: '', contact: '',
  description: '', prize: '', rules: '', eligibleTypes: '', eligibleClubs: '', ageGroup: '', regLink: '',
};
type Form = typeof blank;

export default function CompetitionForm({ competition, onClose, onSaved }: { competition: Competition | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useDash();
  const [form, setForm] = useState<Form>(() => (competition ? {
    name: text(competition.name), category: text(competition.category) || 'Tournament', status: text(competition.status) || 'Draft',
    startDate: day(competition.startDate), endDate: day(competition.endDate), deadline: day(competition.deadline),
    maxTeams: competition.maxTeams || competition.participants ? String(competition.maxTeams || competition.participants) : '',
    maxBookingSlots: competition.maxBookingSlots ? String(competition.maxBookingSlots) : '', registration_fee: competition.registration_fee ? String(competition.registration_fee) : '',
    country: text(competition.country), state: text(competition.state), lga: text(competition.lga), city: text(competition.city),
    detailedAddress: text(competition.detailedAddress), venue: text(competition.venue), organiserName: text(competition.organiserName),
    organiserPhone: text(competition.organiserPhone), contact: text(competition.contact), description: text(competition.description), prize: text(competition.prize),
    rules: text(competition.rules), eligibleTypes: text(competition.eligibleTypes), eligibleClubs: text(competition.eligibleClubs), ageGroup: text(competition.ageGroup), regLink: text(competition.regLink),
  } : blank));
  const [fields, setFields] = useState<CustomField[]>(() => (competition?.customFields ?? []).map((field, index) => ({ ...field, id: field.id || `cf_${index}` })));
  const [countries, setCountries] = useState<{ value: string; label: string }[]>([]);
  const [regions, setRegions] = useState<string[]>([]);
  const [subregions, setSubregions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tried, setTried] = useState(false);
  const set = (key: keyof Form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));

  // The stored country may be a name or a code; the lists are keyed by code.
  const countryCode = countries.find((item) => item.value === form.country || item.label === form.country)?.value ?? '';
  useEffect(() => {
    const controller = new AbortController();
    locationApi.countries(controller.signal).then((data) => setCountries(((data.countries || []) as Dict[]).map((item) => ({ value: String(item.code), label: String(item.name) })).sort((a, b) => a.label.localeCompare(b.label)))).catch(() => undefined);
    return () => controller.abort();
  }, []);
  useEffect(() => {
    setRegions([]);
    if (!countryCode) return undefined;
    const controller = new AbortController();
    locationApi.regions(countryCode, controller.signal).then((data) => setRegions(names(data.regions))).catch(() => undefined);
    return () => controller.abort();
  }, [countryCode]);
  useEffect(() => {
    setSubregions([]);
    if (!countryCode || !form.state) return undefined;
    const controller = new AbortController();
    locationApi.subregions(countryCode, form.state, controller.signal).then((data) => setSubregions(names(data.subregions))).catch(() => undefined);
    return () => controller.abort();
  }, [countryCode, form.state]);

  const errors: Partial<Record<keyof Form, string>> = {};
  if (form.name.trim().length < 3) errors.name = 'Give the competition a name (at least 3 characters).';
  if (form.startDate && form.endDate && form.endDate < form.startDate) errors.endDate = 'The end date is before the start date.';
  if (form.deadline && form.startDate && form.deadline > form.startDate) errors.deadline = 'The registration deadline must not be after the start date.';
  if (form.maxTeams && (!Number.isInteger(Number(form.maxTeams)) || Number(form.maxTeams) < 1)) errors.maxTeams = 'Enter a whole number of at least 1.';
  if (form.maxBookingSlots && Number(form.maxBookingSlots) > Number(form.maxTeams || 0)) errors.maxBookingSlots = 'Booking holds cannot exceed the registration places.';
  if (form.registration_fee && Number(form.registration_fee) < 0) errors.registration_fee = 'The fee cannot be negative.';
  if (form.status !== 'Draft' && !form.startDate) errors.startDate = 'A published competition needs a start date.';
  if (form.regLink && !/^(https?:\/\/|\/)/i.test(form.regLink)) errors.regLink = 'Start the link with https:// or /';
  const fieldProblem = fields.some((field) => !field.label.trim() || (field.type === 'select' && !(field.options ?? []).length));
  const valid = !Object.keys(errors).length && !fieldProblem;
  const show = (key: keyof Form) => (tried || form[key] ? errors[key] : undefined);

  const [similar, setSimilar] = useState(false);
  const [distinct, setDistinct] = useState(false);

  const submit = async (event: Event) => {
    event.preventDefault();
    setTried(true);
    if (!valid || busy) return;
    setBusy(true);
    setError('');
    const seen = new Set<string>();
    const customFields = fields.map((field, index) => {
      let key = field.key || slugKey(field.label) || `custom_field_${index + 1}`;
      while (seen.has(key)) key = `${key}_${index + 1}`;
      seen.add(key);
      return { ...field, key, label: field.label.trim(), order: index };
    });
    const country = countries.find((item) => item.value === countryCode)?.label ?? form.country;
    const body: Dict = {
      ...form, name: form.name.trim(), country, region: form.state,
      maxTeams: form.maxTeams ? Number(form.maxTeams) : 0, participants: form.maxTeams ? Number(form.maxTeams) : 0,
      maxBookingSlots: form.maxBookingSlots ? Number(form.maxBookingSlots) : 0, registration_fee: form.registration_fee ? Number(form.registration_fee) : 0, customFields,
      confirmDistinct: distinct,
    };
    try {
      if (competition) await competitionApi.update(competition.id, body); else await competitionApi.create(body);
      toast(competition ? 'Competition updated.' : 'Competition created.', 'success');
      onSaved();
    } catch (failure) {
      // The server refuses a name that is already registered and asks before saving a similar one.
      const detail = failure instanceof ApiError && failure.data?.detail && typeof failure.data.detail === 'object' ? failure.data.detail as Dict : {};
      setSimilar(detail.code === 'similar');
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  const any = (label: string, values: string[], current: string) => [{ value: '', label }, ...Array.from(new Set([...values, ...(current && !values.includes(current) ? [current] : [])])).map((value) => ({ value, label: value }))];
  const setFieldAt = (index: number, patch: Partial<CustomField>) => setFields((current) => current.map((field, position) => (position === index ? { ...field, ...patch } : field)));

  return (
    <ModalDrawer title={<><i class="fas fa-trophy" aria-hidden="true"></i> {competition ? 'Edit competition' : 'New competition'}</>} onClose={onClose} width={780} labelId="co-comp" dismissOnBackdrop={false}>
      <form onSubmit={submit} noValidate>
        <fieldset class="co-formgroup"><legend>Basics</legend>
          <Field label="Competition name" value={form.name} onInput={set('name')} required maxLength={140} error={show('name')} />
          <div class="form-row">
            <Field label="Type" value={form.category} onInput={set('category')} options={any('Select type', CATEGORIES, form.category)} />
            <Field label="Status" value={form.status} onInput={set('status')} options={STATUSES} hint="Only Published and Ongoing competitions accept registrations." />
            <Field label="Age group" value={form.ageGroup} onInput={set('ageGroup')} maxLength={60} placeholder="e.g. U17, Open" />
          </div>
          <Field label="Description" value={form.description} onInput={set('description')} rows={4} maxLength={4000} />
        </fieldset>
        <fieldset class="co-formgroup"><legend>Schedule and places</legend>
          <div class="form-row">
            <Field label="Start date" type="date" value={form.startDate} onInput={set('startDate')} error={show('startDate')} />
            <Field label="End date" type="date" value={form.endDate} onInput={set('endDate')} min={form.startDate} error={show('endDate')} />
            <Field label="Registration deadline" type="date" value={form.deadline} onInput={set('deadline')} max={form.startDate} error={show('deadline')} />
          </div>
          <div class="form-row">
            <Field label="Registration places" type="number" value={form.maxTeams} onInput={set('maxTeams')} min={1} inputMode="numeric" error={show('maxTeams')} hint="Leave empty for no limit." />
            <Field label="Booking holds" type="number" value={form.maxBookingSlots} onInput={set('maxBookingSlots')} min={0} inputMode="numeric" error={show('maxBookingSlots')} hint="Teams that may reserve a place before paying." />
            <Field label="Registration fee (₦)" type="number" value={form.registration_fee} onInput={set('registration_fee')} min={0} inputMode="decimal" error={show('registration_fee')} hint="Leave empty if free." />
          </div>
        </fieldset>
        <fieldset class="co-formgroup"><legend>Location</legend>
          <div class="form-row">
            <Field label="Country" value={countryCode} onInput={(value) => setForm((c) => ({ ...c, country: value, state: '', lga: '' }))} options={[{ value: '', label: 'Select country' }, ...countries]} />
            <Field label="State / region" value={form.state} onInput={(value) => setForm((c) => ({ ...c, state: value, lga: '' }))} options={any('Select', regions, form.state)} disabled={!regions.length && !form.state} />
            <Field label="LGA / district" value={form.lga} onInput={set('lga')} options={any('Select', subregions, form.lga)} disabled={!subregions.length && !form.lga} />
          </div>
          <div class="form-row">
            <Field label="City / town" value={form.city} onInput={set('city')} maxLength={80} />
            <Field label="Venue" value={form.venue} onInput={set('venue')} maxLength={140} />
          </div>
          <Field label="Address" value={form.detailedAddress} onInput={set('detailedAddress')} maxLength={250} />
        </fieldset>
        <fieldset class="co-formgroup"><legend>Eligibility, prize and contact</legend>
          <div class="form-row">
            <Field label="Who can enter" value={form.eligibleTypes} onInput={set('eligibleTypes')} maxLength={160} placeholder="e.g. Clubs, academies" />
            <Field label="Eligible clubs" value={form.eligibleClubs} onInput={set('eligibleClubs')} maxLength={200} placeholder="e.g. Grassroots clubs in Lagos" />
          </div>
          <Field label="Prize" value={form.prize} onInput={set('prize')} maxLength={300} />
          <Field label="Rules" value={form.rules} onInput={set('rules')} rows={3} maxLength={4000} />
          <div class="form-row">
            <Field label="Organiser" value={form.organiserName} onInput={set('organiserName')} maxLength={120} />
            <Field label="Organiser phone" type="tel" value={form.organiserPhone} onInput={set('organiserPhone')} maxLength={30} />
            <Field label="Contact email or note" value={form.contact} onInput={set('contact')} maxLength={160} />
          </div>
          <Field label="External registration link" value={form.regLink} onInput={set('regLink')} maxLength={300} error={show('regLink')} hint="Optional. Leave empty to register teams on EnejiStats." />
        </fieldset>
        <fieldset class="co-formgroup"><legend>Extra registration questions</legend>
          {fields.length ? fields.map((field, index) => (
            <div key={field.id}>
              <div class="co-cf">
                <input type="text" value={field.label} placeholder="Question" aria-label={`Question ${index + 1}`} aria-invalid={!field.label.trim()} onInput={(event) => setFieldAt(index, { label: event.currentTarget.value })} />
                <select value={field.type} aria-label={`Answer type ${index + 1}`} onChange={(event) => setFieldAt(index, { type: event.currentTarget.value })}>
                  {FIELD_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <label class="co-check"><input type="checkbox" checked={!!field.required} onChange={(event) => setFieldAt(index, { required: event.currentTarget.checked })} /> Required</label>
                <button type="button" class="co-icon-btn" aria-label={`Remove question ${index + 1}`} onClick={() => setFields((current) => current.filter((_, position) => position !== index))}><i class="fas fa-trash" aria-hidden="true"></i></button>
              </div>
              {field.type === 'select' ? <input type="text" style="width:100%;padding:.45rem .6rem;border:1.5px solid var(--border);border-radius:8px;font-size:.82rem;margin-bottom:.5rem;" aria-label={`Choices for question ${index + 1}`} placeholder="Choices, separated by commas" value={(field.options ?? []).join(', ')} onInput={(event) => setFieldAt(index, { options: event.currentTarget.value.split(',').map((option) => option.trim()).filter(Boolean) })} /> : null}
            </div>
          )) : <p class="co-muted" style="margin-bottom:.5rem;">Teams are always asked for their name, contact person, phone, email and location. Add anything else you need here.</p>}
          {tried && fieldProblem ? <p class="co-field__error" role="alert">Every question needs a label, and dropdowns need at least one choice.</p> : null}
          <button type="button" class="btn btn-outline btn-sm" onClick={() => setFields((current) => [...current, { id: `cf_${Date.now()}`, label: '', key: '', type: 'text', required: false, options: [] }])}><i class="fas fa-plus" aria-hidden="true"></i> Add question</button>
        </fieldset>
        {error ? <p class="co-reason" role="alert">{error}</p> : null}
        {similar ? (
          <label class="co-distinct"><input type="checkbox" checked={distinct} onChange={(event) => setDistinct(event.currentTarget.checked)} /> <span>This is a different competition from the one(s) named above — save it as a new competition.</span></label>
        ) : null}
        <p class="co-catalogue-note">Every competition gets one catalogue ID from its name, so it cannot be registered twice. Only an administrator can delete a competition.</p>
        {tried && !valid ? <p class="co-reason" role="alert">Check the highlighted fields above.</p> : null}
        <div class="btn-row co-actions--sticky" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <BusyButton type="submit" busy={busy} busyLabel="Saving…">{competition ? 'Save changes' : 'Create competition'}</BusyButton>
        </div>
      </form>
    </ModalDrawer>
  );
}
