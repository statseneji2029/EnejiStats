/** Register a venue on site (POST /api/dco/register-venue) and list the venues this officer has registered. */
import { useState } from 'preact/hooks';
import { registrationApi } from '../../api';
import EmptyState from '../../components/EmptyState';
import { errorText, formatDate, text } from '../../lib/format';
import { useDco } from '../../state/useDco';
import { useLoad } from '../../state/useLoad';
import type { Dict } from '../../types';
import { EMPTY_PLACE, Field, GpsCapture, ImagePicker, PlaceFields, type Gps, type Place } from './fields';

const TYPES = ['Stadium', 'Training Ground', 'School Field', 'Community Pitch', 'Sports Complex', 'Other'];
const SURFACES = ['Natural Grass', 'Artificial Turf', 'Hybrid', 'Sand / Clay', 'Other'];
const BLANK = { venue_name: '', venue_type: '', full_address: '', city: '', capacity: '', surface_type: '', contact_phone: '', notes: '' };
const MAX_VIDEO_MB = 60;

export default function VenueForm({ onRegistered }: { onRegistered: () => void }) {
  const { toast, data } = useDco();
  const mine = useLoad((signal) => registrationApi.myVenues(signal), []);
  const [form, setForm] = useState(BLANK);
  const [place, setPlace] = useState<Place>(EMPTY_PLACE);
  const [gps, setGps] = useState<Gps | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [errors, setErrors] = useState<Dict>({});
  const [busy, setBusy] = useState(false);
  const input = (key: keyof typeof BLANK) => (event: Event) => setForm((current) => ({ ...current, [key]: (event.currentTarget as HTMLInputElement).value }));

  const pickVideo = (event: Event) => {
    const file = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    if (file && !file.type.startsWith('video/')) { setErrors((e) => ({ ...e, video: 'Choose a video file.' })); setVideo(null); return; }
    if (file && file.size > MAX_VIDEO_MB * 1024 * 1024) { setErrors((e) => ({ ...e, video: `The video must be ${MAX_VIDEO_MB} MB or smaller.` })); setVideo(null); return; }
    setErrors((e) => ({ ...e, video: '' })); setVideo(file);
  };
  const submit = async (event: Event) => {
    event.preventDefault();
    if (busy) return;
    const e: Dict = {};
    if (!form.venue_name.trim()) e.venue_name = 'Enter the venue name.';
    if (!form.venue_type) e.venue_type = 'Choose the venue type.';
    if (!form.full_address.trim()) e.full_address = 'Enter the full address.';
    if (!place.country) e.country = 'Choose the country.'; if (!place.state) e.state = 'Choose the state or region.'; if (!place.lga) e.lga = 'Choose the local area.';
    if (!gps) e.gps = 'Capture the location while you are at the venue.';
    if (!video) e.video = 'Record a short video of the venue.';
    if (form.capacity && !/^\d{1,6}$/.test(form.capacity)) e.capacity = 'Enter a whole number.';
    setErrors(e);
    if (Object.values(e).some(Boolean)) { toast('Please complete the highlighted fields.', 'warning'); return; }
    const body = new FormData();
    Object.entries(form).forEach(([key, value]) => { if (text(value)) body.append(key, text(value)); });
    body.append('country', place.country); body.append('country_code', place.country_code); body.append('state', place.state); body.append('lga', place.lga);
    body.append('gps_lat', String(gps!.lat)); body.append('gps_lng', String(gps!.lng)); body.append('gps_accuracy', String(gps!.accuracy));
    body.append('registered_by_dco_name', text(data.user?.full_name));
    body.append('video', video!);
    if (photo) body.append('photo', photo);
    setBusy(true);
    try {
      const result = await registrationApi.registerVenue(body);
      toast(`${form.venue_name} registered${result.venue?.venue_id ? ` · ${result.venue.venue_id}` : ''}.`, 'success', 7000);
      setForm(BLANK); setGps(null); setVideo(null); setPhoto(null); setErrors({});
      (event.currentTarget as HTMLFormElement).reset();
      mine.reload(); onRegistered();
    } catch (error) { toast(errorText(error, 'The venue could not be registered.'), 'error', 8000); } finally { setBusy(false); }
  };

  const venues: Dict[] = mine.data?.venues ?? [];
  return (
    <div>
      <form class="card rg-form" onSubmit={submit} noValidate>
        <div class="card-title"><i class="fas fa-location-dot" aria-hidden="true"></i> Register a Venue</div>
        <p class="info-note"><i class="fas fa-circle-info" aria-hidden="true"></i> Register a venue while you are standing at it: its location is used to confirm that officers are present on match day.</p>
        <div class="form-row rg-row-3">
          <Field id="rv-name" label="Venue name" required error={errors.venue_name}><input id="rv-name" value={form.venue_name} maxLength={120} onInput={input('venue_name')} /></Field>
          <Field id="rv-type" label="Venue type" required error={errors.venue_type}><select id="rv-type" class="dc-select" value={form.venue_type} onChange={input('venue_type')}><option value="">Select…</option>{TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select></Field>
          <Field id="rv-surface" label="Playing surface"><select id="rv-surface" class="dc-select" value={form.surface_type} onChange={input('surface_type')}><option value="">Select…</option>{SURFACES.map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
        </div>
        <PlaceFields idPrefix="rv" value={place} onChange={setPlace} errors={errors} />
        <div class="form-row">
          <Field id="rv-address" label="Full address" required error={errors.full_address}><input id="rv-address" value={form.full_address} maxLength={200} onInput={input('full_address')} /></Field>
          <Field id="rv-city" label="City / District"><input id="rv-city" value={form.city} maxLength={80} onInput={input('city')} /></Field>
        </div>
        <div class="form-row">
          <Field id="rv-capacity" label="Capacity" error={errors.capacity}><input id="rv-capacity" inputMode="numeric" value={form.capacity} maxLength={6} onInput={input('capacity')} /></Field>
          <Field id="rv-phone" label="Venue contact phone"><input id="rv-phone" type="tel" inputMode="tel" value={form.contact_phone} maxLength={30} onInput={input('contact_phone')} /></Field>
        </div>
        <GpsCapture label="Venue location" value={gps} onChange={setGps} error={errors.gps} />
        <div class="form-row">
          <Field id="rv-video" label={`Venue video (up to ${MAX_VIDEO_MB} MB)`} required error={errors.video} hint={video ? `${video.name} · ${(video.size / 1024 / 1024).toFixed(1)} MB` : 'A short walk-around of the pitch and stands.'}>
            <input id="rv-video" type="file" accept="video/*" capture="environment" onChange={pickVideo} />
          </Field>
          <ImagePicker id="rv-photo" label="Venue photo (optional)" file={photo} onChange={setPhoto} maxMb={8} hint="JPG, PNG or WEBP · up to 8 MB" />
        </div>
        <Field id="rv-notes" label="Notes"><textarea id="rv-notes" rows={2} maxLength={500} value={form.notes} onInput={input('notes')}></textarea></Field>
        <button type="submit" class="btn btn-primary btn-block" disabled={busy}>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Uploading…</> : <><i class="fas fa-location-dot" aria-hidden="true"></i> Register venue</>}</button>
      </form>

      <div class="card">
        <div class="card-title"><i class="fas fa-map-location-dot" aria-hidden="true"></i> Venues You Registered</div>
        {mine.error && !mine.data ? <EmptyState tone="error" compact title="Your venues could not be loaded" onRetry={mine.reload} />
          : venues.length === 0 ? <EmptyState compact icon="fa-map" title={mine.loading ? 'Loading…' : 'No venues registered yet'} />
          : venues.map((v) => (
            <div key={text(v.venue_id || v._id)} class="dc-row">
              <span class="dc-kind dc-kind--club"><i class="fas fa-location-dot" aria-hidden="true"></i></span>
              <div class="dc-row__main"><div class="dc-row__title">{text(v.venue_name || v.name)}</div><div class="dc-muted">{[text(v.venue_type), text(v.full_address), text(v.lga), text(v.state)].filter(Boolean).join(' · ')}</div></div>
              <span class="dc-mono dc-muted">{text(v.venue_id)}</span>
              <span class="dc-muted">{formatDate(v.created_at)}</span>
            </div>
          ))}
      </div>
    </div>
  );
}
