/**
 * Media — YouTube highlight videos (saved to the player's profile on the
 * server) and a personal photo board kept in this browser only.
 */
import { useMemo, useState } from 'preact/hooks';
import { ApiError, playerApi } from '../../api';
import EmptyState from '../../components/EmptyState';
import ModalDrawer from '../../components/ModalDrawer';
import SubTabs from '../../components/SubTabs';
import { extractYouTubeId, hideOnError } from '../../lib/format';
import { useDashboard } from '../../state/usePlayerDashboard';
import type { YouTubeVideo } from '../../types';

const MEDIA_PHOTOS_KEY = '__enejistats_media_photos__';
const MAX_PHOTOS_BYTES = 10 * 1024 * 1024;

interface LocalPhoto { id: number; dataUrl: string; size: number; name: string; uploaded: string; }

const videoId = (video: YouTubeVideo) => String(video.youtube_id || video.video_id || video.id || '');
const readPhotos = (): LocalPhoto[] => {
  try { const value = JSON.parse(localStorage.getItem(MEDIA_PHOTOS_KEY) || '[]'); return Array.isArray(value) ? value : []; } catch { return []; }
};
const readFile = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

export default function Media() {
  const { data, uid, toast, patch, reload } = useDashboard();
  const { ytVideos } = data;
  const [view, setView] = useState<'videos' | 'photos'>('videos');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [playing, setPlaying] = useState<YouTubeVideo | null>(null);
  const [photos, setPhotos] = useState<LocalPhoto[]>(readPhotos);

  const photosSize = useMemo(() => photos.reduce((total, photo) => total + (photo.size || 0), 0), [photos]);
  const photosPct = Math.min(100, (photosSize / MAX_PHOTOS_BYTES) * 100);

  const addVideo = async (event: Event) => {
    event.preventDefault();
    const id = extractYouTubeId(url);
    if (!id) { toast('Invalid YouTube URL', 'error'); return; }
    if (ytVideos.some((video) => videoId(video) === id)) { toast('That video is already on your profile.', 'info'); return; }
    setSaving(true);
    try {
      const videoTitle = title.trim() || 'YouTube Video';
      const result = await playerApi.addYouTubeVideo(uid, url.trim(), videoTitle);
      const savedId = result?.youtube_id || id;
      patch((current) => ({ ytVideos: [...current.ytVideos, { youtube_id: savedId, id: savedId, title: videoTitle, url: url.trim() }] }));
      setUrl(''); setTitle('');
      toast('YouTube video added!', 'success');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'The video could not be saved. Please try again.', 'error');
    } finally { setSaving(false); }
  };

  const removeVideo = async (video: YouTubeVideo) => {
    const id = videoId(video);
    setRemoving(id);
    try {
      await playerApi.deleteYouTubeVideo(uid, id);
      patch((current) => ({ ytVideos: current.ytVideos.filter((item) => videoId(item) !== id) }));
      toast('Video removed.', 'info');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'The video could not be removed.', 'error');
      void reload(['profile']);
    } finally { setRemoving(null); }
  };

  const savePhotos = (next: LocalPhoto[]): boolean => {
    try { localStorage.setItem(MEDIA_PHOTOS_KEY, JSON.stringify(next)); setPhotos(next); return true; }
    catch { toast('This browser has no storage space left for more photos.', 'error'); return false; }
  };

  const addPhotos = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    let next = photos;
    for (const file of files) {
      if (!file.type.startsWith('image/')) { toast('Only image files allowed', 'warning'); continue; }
      const total = next.reduce((sum, photo) => sum + (photo.size || 0), 0) + file.size;
      if (total > MAX_PHOTOS_BYTES) { toast('10MB combined photo limit reached', 'error'); break; }
      try {
        const candidate = [...next, { id: Date.now() + Math.random(), dataUrl: await readFile(file), size: file.size, name: file.name, uploaded: new Date().toISOString() }];
        if (!savePhotos(candidate)) break;
        next = candidate;
      } catch { toast(`"${file.name}" could not be read.`, 'error'); }
    }
  };

  return (
    <div>
      <SubTabs label="Media type" maxWidth={300} active={view} onChange={setView} items={[
        { id: 'videos', label: 'Videos', icon: 'fab fa-youtube' },
        { id: 'photos', label: 'Photos', icon: 'fa-images' },
      ]} />

      {view === 'videos' ? (
        <div>
          <div class="card">
            <div class="card-title"><i class="fab fa-youtube" style="color:#ff0000;" aria-hidden="true"></i> YouTube Highlight Videos</div>
            <form class="yt-add-form" onSubmit={addVideo}>
              <div class="yt-add-form__title"><i class="fas fa-plus-circle" aria-hidden="true"></i> Add YouTube Video</div>
              <div class="form-row">
                <div class="form-group" style="margin-bottom:0.5rem;"><label for="yt-url">YouTube URL</label><input id="yt-url" type="url" inputMode="url" value={url} onInput={(event) => setUrl(event.currentTarget.value)} placeholder="https://www.youtube.com/watch?v=..." /></div>
                <div class="form-group" style="margin-bottom:0.5rem;"><label for="yt-title">Title (optional)</label><input id="yt-title" type="text" maxLength={120} value={title} onInput={(event) => setTitle(event.currentTarget.value)} placeholder="e.g. Goals vs FC United" /></div>
              </div>
              <div class="btn-row" style="justify-content:flex-start;margin-top:0.5rem;">
                <button type="submit" class="btn btn-primary btn-sm" disabled={!url.trim() || saving}>
                  {saving ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Saving…</> : <><i class="fab fa-youtube" aria-hidden="true"></i> Add Video</>}
                </button>
              </div>
            </form>
            {ytVideos.length === 0
              ? <EmptyState compact icon="fab fa-youtube" title="No YouTube videos added yet" hint="Paste a YouTube link above to add your highlight videos" />
              : (
                <div class="video-grid">
                  {ytVideos.map((video) => {
                    const id = videoId(video);
                    return (
                      <div key={id} class="yt-video-card">
                        <button type="button" class="yt-video-thumb" aria-label={`Play ${video.title || 'video'}`} onClick={() => setPlaying(video)}>
                          <img src={`https://img.youtube.com/vi/${id}/mqdefault.jpg`} alt="" loading="lazy" onError={hideOnError} />
                          <div class="yt-play-btn"><i class="fab fa-youtube" aria-hidden="true"></i></div>
                        </button>
                        <div class="video-info">
                          <div class="video-title">{video.title || 'YouTube Video'}</div>
                          <div style="display:flex;gap:0.5rem;margin-top:0.35rem;">
                            <button type="button" class="btn btn-primary btn-sm" onClick={() => setPlaying(video)}><i class="fas fa-play" aria-hidden="true"></i> Watch</button>
                            <button type="button" class="btn btn-danger btn-sm" aria-label={`Remove ${video.title || 'video'}`} disabled={removing === id} onClick={() => { void removeVideo(video); }}><i class="fas fa-trash" aria-hidden="true"></i></button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
          </div>
          <div class="coming-soon-banner">
            <i class="fas fa-cloud-upload-alt" aria-hidden="true"></i>
            <div class="coming-soon-title">EnejiStats Video Uploads — Coming Soon</div>
            <div class="coming-soon-sub">Upload and store your highlight videos directly on the EnejiStats database. This feature is currently in development and will be available soon.</div>
          </div>
        </div>
      ) : (
        <div class="card">
          <div class="card-title" style="justify-content:space-between;">
            <span><i class="fas fa-images" aria-hidden="true"></i> My Photos</span>
            <span style="font-size:0.75rem;color:#64748b;">{(photosSize / 1024 / 1024).toFixed(2)} MB / 10 MB</span>
          </div>
          <div class="photo-storage-bar-wrap" role="progressbar" aria-label="Photo storage used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(photosPct)}>
            <div class="photo-storage-bar" style={`width:${photosPct}%;background:${photosPct > 90 ? '#ef4444' : photosPct > 70 ? '#f59e0b' : 'var(--primary)'};`}></div>
          </div>
          <p style="font-size:0.8rem;color:#64748b;margin-bottom:0.85rem;"><i class="fas fa-info-circle" aria-hidden="true"></i> Photos are stored locally in your browser. Combined limit: 10MB.</p>
          <div class="btn-row" style="justify-content:flex-start;margin-bottom:0.85rem;">
            <label class="btn btn-primary btn-sm" style="cursor:pointer;">
              <i class="fas fa-plus" aria-hidden="true"></i> Add Photos
              <input type="file" accept="image/*" multiple class="sr-only" onChange={(event) => { void addPhotos(event); }} />
            </label>
          </div>
          {photos.length === 0
            ? <EmptyState icon="fa-camera" title="No photos yet" hint="Upload photos of your matches and training sessions" />
            : (
              <div class="photos-grid">
                {photos.map((photo) => (
                  <div key={photo.id} class="photo-item">
                    <img src={photo.dataUrl} alt={photo.name || 'Photo'} loading="lazy" />
                    <button type="button" class="photo-item-del" aria-label={`Delete ${photo.name || 'photo'}`} onClick={() => savePhotos(photos.filter((item) => item.id !== photo.id))}><i class="fas fa-times" aria-hidden="true"></i></button>
                  </div>
                ))}
              </div>
            )}
        </div>
      )}

      {playing ? (
        <ModalDrawer flush width={720} labelId="pd-video-title" onClose={() => setPlaying(null)}
          title={<><i class="fab fa-youtube" style="color:#ff0000;" aria-hidden="true"></i> {playing.title || 'Video'}</>}>
          <div class="yt-embed-wrap" style="border-radius:0 0 var(--radius) var(--radius);">
            {/* Third-party player boundary: YouTube only renders inside its own frame. */}
            <iframe src={`https://www.youtube-nocookie.com/embed/${videoId(playing)}?autoplay=1&rel=0&modestbranding=1`} title={playing.title || 'Video'}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
          </div>
        </ModalDrawer>
      ) : null}
    </div>
  );
}
