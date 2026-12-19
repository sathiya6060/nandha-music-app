// get-audio-url action=preview requires track=<slug>.mp3 (it derives
// previews/<slug>-preview.mp3); a track UUID is refused 403 track_not_allowed.
export function previewMintTrack(track) {
  const slug = track && typeof track.slug === 'string' ? track.slug.trim() : '';
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? `${slug}.mp3` : '';
}
