# Changelog

## v0.17.4 — 2026-12-21

- Cinema replaces Maze with a rainy night in the city, cutting between a busy crossing,
  a vending machine, a railway platform, a record shop and a rooftop.
- Animated billboards show album art, artist names and synchronized lyrics. The camera
  and street traffic follow playback, including when you seek.

## v0.17.3 — 2026-12-21

- Maze adds a first-person WebGL visualization with eight procedural worlds, rapid turns,
  animated lyrics on walls and floors, and music-reactive lighting.
- Maze loads on selection, works offline, adapts its rendering resolution and supports reduced motion.
- The catalog opens on For you with recent plays and personalized track suggestions.
- Lifetime listening totals survive history resets, and the admin dashboard distinguishes unavailable statistics from zero.

## v0.17.2 — 2026-12-10

- Typeset keeps a continuous, borderless progress rail, with compact timestamps and a larger clock that fills from left to right.
- Visualizations load on selection and release their execution context when switching views or closing lyrics.
- Full-screen lyrics and Typeset support tap-to-reveal controls. Controllers follow the active device's lyrics and show decorative motion when playing remotely.
- Cached background gradients, incremental spectrogram updates and independent audio sampling reduce rendering work.

## v0.17.1 — 2026-12-10

- Typeset shows album art more often and keeps one instance of each widget on screen.
  Widgets stay clear of playback controls and the view menu as the window resizes or the phone rotates.
- Lyric cards that used a monospaced font now use proportional italic lettering on a translucent background.

## v0.17.0 — 2026-12-10

- Content-bound lyrics with alternative plain/LRC versions, an optional Frid
  protocol and HTTP APIs that leave existing audio/catalog clients compatible.
- Daily LRCLIB enrichment with durable positive/negative caching, metadata
  invalidation, throttling and retry cooldowns; enabled by default and separately
  configurable from stored lyrics support.
- Desktop/mobile lyrics view following playback, individual track previews,
  availability icons, and local version editing in the admin track editor.
- Lyrics window redesign: one icon set, stable header/footer grid, and a view switcher. A new
  canvas visualization platform (live Web Audio analysis, beat tracking, adaptive quality) ships
  with the "Typeset" lyric typography scene; see `docs/visualizer.md`.

## v0.16.10 — 2026-12-08

- Pinned playlists, artists and releases open directly from the iPad sidebar
  and the scrolling phone navigation. Editing shortcuts stays in place.
- Similar-track searches show each source recording above the results. Play a
  source, open its artist, or use its track actions.
- The current track's cover opens a compact player card with playback, likes,
  similar tracks, queue, playlist and sharing actions. Tap the cover again to
  enlarge it.
- Track selection shares the table header. Its count and actions stay in reach
  while scrolling. Release pages group playback and library actions together.

## v0.16.9 — 2026-12-08

- Admin → Settings → Agent lists models from the configured LLM server and
  shows their load status when available. Choose a model and save to switch.
- Reviews and newly imported artists, releases and tracks retain the model ID
  from the response that recognized each file, including after a retry.

## v0.16.8 — 2026-12-08

- The compact player keeps playback and seeking within reach on phones and
  tablets. The expanded player follows a downward swipe, and the volume
  control uses the same scale as Furumi TUI.
- The queue groups the current track, upcoming tracks and history. Playback
  advances through repeated tracks in order. Listeners can jump to the
  playing entry or undo a removal, including clearing the queue.
- Select tracks with the checkbox above a list or by holding a row on touch
  screens. Queue a selection, add it to a playlist, browse its details,
  share it, download a ZIP or start a radio mix from several tracks.
- The search field reopens the most recent results and scroll position.
  Back returns to the page that was open before the search.
- Opening the current artwork shows a large cover with track details and
  available source links. The expanded player shows the current synced lyric.
  Tapping the line opens the full lyrics at the current playback position.

## v0.16.7 — 2026-11-24

- Approving an upload in the admin panel now finds its audio in the inbox.
  An import with missing audio reports an error before adding the track.
- The review queue closes uploads that already have a verified copy in the
  library. Dismissing a review keeps its audio and prevents the same file
  from returning on the next scan. A replacement file can still be imported.
- Recording conflicts have a separate queue. An administrator can check edited
  metadata, keep a separate recording, or dismiss the upload.
- The account menu includes a Get App dialog for downloading the Furumi TUI.

## v0.16.6 — 2026-11-24

- Add music opens with file and folder upload, with torrent and YouTube forms
  alongside it. The form shows the latest transfer and a personal track and
  release count. File selection is available on demand.
- Upload history groups each submission into one entry. Checkboxes remove a
  selection across upload types while preserving the music and ongoing jobs.
- Settings and Add music share a dialog frame, title bar and close control.

## v0.16.5 — 2026-11-24

- Downloads opens with transfer activity across torrents, YouTube and local
  files. Filter by status or open a job to see its details.
- On phones, torrent file selection has a dedicated scrollable view with the
  download action in reach. Uploads awaiting review remain accessible from
  the same manager.

## v0.16.4 — 2026-11-24

- Artist, playlist and release pages immediately show the outline of the artwork
  and track list while opening. The catalog and initial search use matching
  placeholders as well.
- Expanding an artist's popular tracks scrolls to the section heading.
  Collapsing the list returns to the top of the artist page.
- A compact full-width offline banner shows whether the listener enabled the
  mode manually or the server is unreachable.
- Personal settings group language and Last.fm side by side and bring offline
  storage, the cache limit and saved music together in one compact panel.
- Connected devices use compact lists with counts, separate mobile tabs for
  browser sessions and trusted devices, and on-demand pairing and sync details.
- Artwork fades in over 100 ms after loading, including covers from the offline
  cache. Reduced-motion preferences skip the fade.

## v0.16.3 — 2026-11-24

- Furumi downloads the lyrics search model when indexing is enabled and reuses
  it from the audio models directory. This removes about 487 MB of uncompressed
  model files from the Docker image.
- Shared track details omit the uploader's name.
- The account menu opens and closes with a short animation on desktop and mobile
  and respects the device's reduced motion preference.

## v0.16.2 — 2026-11-24

- Saved tracks and their likes load when the browser loses its connection.
  Federation streams close while offline and reconnect when the server returns.
- Only the device already playing a saved track automatically continues offline.
  Remote controller tabs stay paused. The account menu explains offline mode,
  and a soft yellow label beside search shows when it is active.
- Collapsing popular tracks on an artist page returns the list to the position
  where it was expanded.
- The desktop sidebar now has a `#furumi` wordmark with an embedded monospace
  font and a subtle click animation that respects reduced motion. The build
  version beside it links to the project repository.

## v0.16.1 — 2026-11-24

- Artist pages show five distinct popular titles at first. Matching titles are
  grouped regardless of capitalization, with each recording available from its
  branch button. A slim control below the list quickly expands or collapses
  the top 50 and respects reduced-motion settings.
- The bottom player uses a shorter, responsive grid for playback, seeking and
  track actions on desktop and mobile.
- Saved music in account settings opens a searchable, sortable, paginated cache
  manager. It shows download and last-played dates, play counts, audio details
  and sizes. Cleanup by date previews the number of recordings and the space
  that removing them would free, including shared audio and artwork.
- The account menu shows cache usage against the configured limit and stays
  open when interacting with its controls. Unpin notifications can be dismissed early.
- Playlists and Liked songs have an in-list search by track title or artist.
  Matching rows animate into place and retain their original playback and edit positions.

## v0.16.0 — 2026-11-24

- Added opt-in offline listening to the web player. Starting a music track saves
  the recording on this device with its catalog entries, available artwork and lyrics.
  Saved music can be searched, played and browsed through artist and release pages.
- The account menu shows cache usage and switches the player to local playback.
  Server outages activate offline listening automatically until the instance returns.
- Cache management includes individual removal and a logarithmic size limit from
  100 MB to 512 GB, initially 3 GB. Downloads pause when the cache fills.

## v0.15.3 — 2026-11-24

- Listening by day can display a calendar heatmap shaded by daily play count.
  Select a day to open its history, or select the last 365 days for a full year.
  The player remembers the chart style in the browser.
- Fixed inflated listening time from older web clients. Existing affected plays
  are corrected on upgrade. Both daily charts now show play count and listening
  time together, and the selected day's history shows its total play count.
- Moved My listening into the account menu on desktop and mobile.
- Catalog now brings All music, Playlists and My uploads together. Personal
  playlists appear first, followed by available public playlists. Followed
  artists are accessible from the account menu.
- Playlist headers show release artwork as a collage and keep the pin on the
  right. Owners can rename inline, choose up to four images from the playlist,
  upload a cover, or restore the automatic collage. The artwork picker floats
  beside the cover and keeps the track list in place.
- Liked songs now keeps one entry when several catalog rows share the same
  audio. Existing duplicate likes are repaired on upgrade. Different recordings
  with the same title can still be liked separately.
- Track rows keep lyrics, popularity and playback controls aligned. The new
  actions menu includes sharing, playlists, queueing, track details, similarity
  search and downloading where available.

## v0.15.2 — 2026-11-24

- Reorder pinned sidebar shortcuts by dragging or using the arrow keys. The
  order is saved for the account on desktop and mobile.
- Unpin shortcuts directly from the menu. Each removal can be undone for ten
  seconds to restore the shortcut to its previous position.

## v0.15.1 — 2026-11-24

- My listening now finds local artist portraits for Cyrillic and other Unicode
  credits, including older catalog entries with different sort keys.
- A failed listening thumbnail falls back to the original image. A refreshed
  ranking row can display new artwork after an earlier image failed.

## v0.15.0 — 2026-11-23

- Desktop and mobile navigation now includes a personal music collection,
  account shortcuts and pins for artists, releases and playlists.
- My listening shows personal listening time, daily activity, rankings and a
  playable history that can be filtered by day.
- The lyrics preview keeps loading status in the header, offers one-click
  copying and lets listeners switch versions from the source names below the text.
- Double-clicking a track row starts playback without selecting the title.

## v0.14.0 — 2026-11-23

- Artist pages count guest appearances as tracks and include them in the Listen
  queue. A guest appearance leaves the artist's release count unchanged.
- The player can open an audio similarity search for the current library track.
  Hover over the cover to enlarge it, or click to pin it. On touchscreens, tap
  the cover in the expanded player.

## v0.13.3 — 2026-11-23

- Discover lyrics versions from federation peers by exact audio content ID.
- Show local lyrics immediately and append peer alternatives without changing
  the selected version. Save on listen makes peer lyrics available for further
  distribution alongside imported audio.
- Keep outbound lyrics streams alive until the response finishes sending.

## v0.13.2 — 2026-11-23

- Search brings local and federated artists, releases and tracks into the same
  ranked lists. A small green corner marks peer-only results as they arrive.
  A matching local copy supplies the artwork and links for a single result.
- Artist and release links work from search, track info and the queue.
  Opening a federated release link directly or after a refresh loads the
  matching local edition or retrieves the release from its peers.

## v0.10.6 — 2026-09-02

- Recover federation automatically after sleep, prolonged idle, or a degraded rendezvous transport.
