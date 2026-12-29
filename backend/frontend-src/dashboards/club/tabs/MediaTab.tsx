/** MediaTab — the club's YouTube videos and photo gallery. Both are stored with the club, so they show on every device. */
import { useState } from 'preact/hooks';
import { ApiError, clubApi } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import ModalDrawer from '../components/ModalDrawer';
import SubTabs from '../components/SubTabs';
import { extractYouTubeId, hideOnError } from '../lib/format';
import { useDashboard } from '../state/useClubDashboard';
import type { ClubPhoto, YouTubeVideo } from '../types';

const MAX_GALLERY_BYTES = 10 * 1024 * 1024;   // enforced by POST /club/{uid}/media/photos
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
type Section = 'videos' | 'photos';
const videoId = (v: YouTubeVideo) => String(v.youtube_id || v.id || '');

export default function MediaTab() {
  const { data, uid, toast, patch } = useDashboard();
  const { ytVideos, photos } = data;
  const [section, setSection] = useState<Section>('videos');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [playing, setPlaying] = useState<YouTubeVideo | null>(null);
  const [viewing, setViewing] = useState<ClubPhoto | null>(null);
  const [removal, setRemoval] = useState<{ kind: 'video' | 'photo'; id: string; label: string } | null>(null);
  const [removing, setRemoving] = useState(false);

  const used = photos.reduce((total, p) => total + (Number(p.size) || 0), 0);
  const pct = Math.min(100, (used / MAX_GALLERY_BYTES) * 100);
  const barColor = pct > 90 ? '#ef4444' : pct > 70 ? '#f59e0b' : 'var(--primary)';
  const id = extractYouTubeId(url);

  const addVideo = async (event: Event) => {
    event.preventDefault();
    if (adding) return;
    if (!id) { toast('Enter a valid YouTube link (youtube.com/watch?v=… or youtu.be/…).', 'warning'); return; }
    if (ytVideos.some((v) => videoId(v) === id)) { toast('That video is already in your club media.', 'info'); return; }
    setAdding(true);
    try {
      const result = await clubApi.addYouTubeVideo(uid, url.trim(), title.trim() || 'Club Video');
      const video: YouTubeVideo = result.video || { id, youtube_id: id, title: title.trim() || 'Club Video', url: url.trim() };
      patch((current) => ({ ytVideos: [...current.ytVideos, video] }));
      setUrl(''); setTitle('');
      toast('Video added!', 'success');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'The video could not be added. Please try again.', 'error');
    } finally { setAdding(false); }
  };

  const addPhotos = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    let total = used;
    for (const file of files) {
      if (!file.type.startsWith('image/')) { toast(`${file.name} is not an image.`, 'warning'); continue; }
      if (file.size > MAX_PHOTO_BYTES) { toast(`${file.name} is larger than 5 MB.`, 'warning'); continue; }
      if (total + file.size > MAX_GALLERY_BYTES) { toast('10 MB photo limit reached. Remove a photo to add more.', 'error'); break; }
      setUploading((n) => n + 1);
      try {
        const result = await clubApi.addPhoto(uid, file);
        total += file.size;
        patch((current) => ({ photos: [...current.photos, result.photo] }));
      } catch (error) {
        toast(error instanceof ApiError ? error.message : `${file.name} could not be uploaded.`, 'error');
      } finally { setUploading((n) => n - 1); }
    }
  };

  const confirmRemoval = async () => {
    if (!removal) return;
    setRemoving(true);
    try {
      if (removal.kind === 'video') {
        await clubApi.deleteYouTubeVideo(uid, removal.id);
        patch((current) => ({ ytVideos: current.ytVideos.filter((v) => videoId(v) !== removal.id) }));
      } else {
        await clubApi.deletePhoto(uid, removal.id);
        patch((current) => ({ photos: current.photos.filter((p) => p.id !== removal.id) }));
      }
      toast(removal.kind === 'video' ? 'Video removed.' : 'Photo removed.', 'success');
      setRemoval(null);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'It could not be removed. Please try again.', 'error');
    } finally { setRemoving(false); }
  };

  return (
    <div>
      <SubTabs label="Media sections" active={section} onChange={setSection} items={[
        { id: 'videos', label: 'Videos', icon: 'fab fa-youtube', badge: 0 },
        { id: 'photos', label: 'Photos', icon: 'fa-images', badge: 0 },
      ]} />

      {section === 'videos' ? (
        <div class="card">
          <div class="card-title"><i class="fab fa-youtube" style="color:#f00;" aria-hidden="true"></i> YouTube Videos</div>
          <form class="yt-add-form" onSubmit={addVideo}>
            <div class="yt-add-title"><i class="fas fa-plus-circle" aria-hidden="true"></i> Add YouTube Video</div>
            <div class="form-row">
              <div class="form-group" style="margin-bottom:.5rem;"><label for="cd-yt-url">YouTube URL</label><input id="cd-yt-url" type="url" value={url} onInput={(event) => setUrl(event.currentTarget.value)} placeholder="https://www.youtube.com/watch?v=..." /></div>
              <div class="form-group" style="margin-bottom:.5rem;"><label for="cd-yt-title">Title (optional)</label><input id="cd-yt-title" type="text" maxLength={120} value={title} onInput={(event) => setTitle(event.currentTarget.value)} placeholder="Match highlight title" /></div>
            </div>
            <button type="submit" class="btn btn-primary btn-sm" disabled={!url.trim() || adding}>
              {adding ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Adding…</> : <><i class="fab fa-youtube" aria-hidden="true"></i> Add Video</>}
            </button>
          </form>
          {ytVideos.length === 0 ? <EmptyState icon="fab fa-youtube" title="No videos added yet" hint="Add match highlights from YouTube to showcase your club." /> : (
            <div class="video-grid">
              {ytVideos.map((v) => {
                const vid = videoId(v);
                return (
                  <div key={vid} class="yt-video-card">
                    <button type="button" class="yt-video-thumb" aria-label={`Play ${v.title || 'club video'}`} onClick={() => setPlaying(v)}>
                      <img src={`https://img.youtube.com/vi/${vid}/mqdefault.jpg`} alt="" loading="lazy" decoding="async" onError={hideOnError} />
                      <div class="yt-play-btn"><i class="fab fa-youtube" aria-hidden="true"></i></div>
                    </button>
                    <div class="video-info">
                      <div class="video-title">{v.title || 'Club Video'}</div>
                      <div class="video-actions">
                        <button type="button" class="btn btn-primary btn-sm" onClick={() => setPlaying(v)}><i class="fas fa-play" aria-hidden="true"></i> Watch</button>
                        <button type="button" class="btn btn-danger btn-sm" aria-label="Delete video" onClick={() => setRemoval({ kind: 'video', id: vid, label: v.title || 'this video' })}><i class="fas fa-trash" aria-hidden="true"></i></button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div class="card">
          <div class="card-title" style="justify-content:space-between;">
            <span><i class="fas fa-images" aria-hidden="true"></i> Club Photos</span>
            <span style="font-size:.75rem;color:var(--text-light);text-transform:none;">{(used / 1024 / 1024).toFixed(2)} MB / 10 MB</span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="Gallery storage used"><div class="progress-fill" style={`width:${pct}%;background:${barColor};`}></div></div>
          <label class={`btn btn-primary btn-sm file-btn${uploading ? ' is-busy' : ''}`} style="margin-bottom:.9rem;">
            {uploading ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Uploading…</> : <><i class="fas fa-plus" aria-hidden="true"></i> Add Photos</>}
            <input type="file" accept="image/*" multiple disabled={uploading > 0} onChange={(event) => { void addPhotos(event); }} />
          </label>
          {photos.length === 0 ? <EmptyState icon="fa-camera" title="No photos yet" hint="Photos are saved to your club and visible from any device." /> : (
            <div class="photos-grid">
              {photos.map((p) => (
                <div key={p.id} class="photo-item">
                  <button type="button" class="photo-item-open" aria-label={`View ${p.name || 'photo'}`} onClick={() => setViewing(p)}><img src={p.url} alt={p.name || 'Club photo'} loading="lazy" decoding="async" /></button>
                  <button type="button" class="photo-item-del" aria-label="Delete photo" onClick={() => setRemoval({ kind: 'photo', id: p.id, label: p.name || 'this photo' })}><i class="fas fa-times" aria-hidden="true"></i></button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {playing ? (
        <ModalDrawer title={<><i class="fab fa-youtube" style="color:#f00;" aria-hidden="true"></i> {playing.title || 'Club Video'}</>} onClose={() => setPlaying(null)} width={860} flush labelId="cd-video-title">
          <div class="video-frame"><iframe src={`https://www.youtube-nocookie.com/embed/${videoId(playing)}?autoplay=1&rel=0`} title={playing.title || 'Club video'} allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowFullScreen></iframe></div>
        </ModalDrawer>
      ) : null}
      {viewing ? (
        <ModalDrawer title={<><i class="fas fa-image" aria-hidden="true"></i> {viewing.name || 'Club photo'}</>} onClose={() => setViewing(null)} width={900} flush labelId="cd-photo-title">
          <img class="photo-full" src={viewing.url} alt={viewing.name || 'Club photo'} />
        </ModalDrawer>
      ) : null}
      {removal ? (
        <ConfirmDialog danger icon="fa-trash" title={removal.kind === 'video' ? 'Remove video' : 'Remove photo'} message={`Remove ${removal.label} from your club media?`}
          confirmLabel="Remove" busy={removing} onConfirm={() => { void confirmRemoval(); }} onCancel={() => setRemoval(null)} />
      ) : null}
    </div>
  );
}
