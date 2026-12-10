# Lyrics visualizer platform

[Project overview](../README.md) · [Lyrics](lyrics.md) · [Development](development.md)

The fullscreen lyrics window has a view switcher (top right): **Lyrics** and one entry per registered
visualization. Choosing a visualization crossfades the whole window into a canvas; header and footer
stay as near-transparent controls and wake on pointer movement, touch or keyboard.

## Boundary

The platform owns everything that is the same for every visualization; a visualization owns what it
draws and nothing else.

| Platform (`templates/player/viz/engine.js`) | Visualization |
| --- | --- |
| Web Audio tap, adaptive gain, 31-band spectrum, held peaks, spectrogram ring, triggered scope buffer | Reads the buffers it wants |
| Onset detection, tempo estimate, beat-phase PLL (`pulse`, `phase`, `beatIndex`, `bar`) | Decides how motion follows the beat |
| Playback clock (interpolated, seek-aware), line index, predicted line end | Decides what a line looks like |
| Track metadata, album art, palette derived from the cover, per-track seeded RNG | Uses or ignores it |
| Canvas sizing, DPR cap, 60 fps cap, pause when hidden, adaptive quality (`f.quality`) | Scales its own detail with `f.quality` |
| Lifecycle and error isolation (a throwing scene is dropped, playback is untouched) | Allocation-free `frame()` |

A visualization is an ES module-style script that registers itself:

```js
FurumiViz.register({
    id: 'my-scene',
    name: { en: 'My scene', ru: 'Моя сцена' },
    create(env) {                       // env: { canvas, util, tap }
        return {
            resize(w, h, dpr, f) {},    // CSS pixels
            onTrack(f) {},              // optional: new track or cover/palette ready
            frame(ctx, f) {},           // 2D context, already scaled to CSS pixels
            stats() { return ''; },     // optional: shown by ?vizdebug=1
            dispose() {},
        };
    },
});
```

Add the file under `templates/player/viz/` and include it in `templates/player/viz_scripts.html`. The
switcher lists every registered scene automatically. Adding one means a rebuild; there is no scripting
sandbox, Rhai or WASM.

## Frame input

All values are normalised 0..1 unless noted. The object is reused every frame.

- `f.t`, `f.dt`, `f.n`, `f.w`, `f.h`, `f.dpr`, `f.quality` (0.35..1), `f.reduced`, `f.rand()`
- `f.stage.top` and `f.stage.bottom` bound the space between player controls in canvas CSS pixels.
  When the view menu is open, `f.stage.menu` gives its rectangle as `{x, y, w, h}`.
- `f.audio.bands[31]` (40 Hz–16 kHz, log), `peaks[31]`, `spectrum[256]` (linear FFT), `wave[256]`
  (auto-scaled, zero-crossing triggered), `hist` ring (`HIST` × 31, newest at `histHead`)
- `f.audio.bass lowMid mid highMid treble energy level rms peak centroid flux`
- `f.audio.beat` (decaying onset pulse), `pulse` (phase-locked, smooth), `phase`, `beatIndex`, `bar`,
  `swing`, `bpm` (0 until confident), `period`, `confidence`, `onset`, `live`
- `f.track` `{ key, title, artist, release, duration, art, palette }`
- `f.playback` `{ position, duration, progress, playing }`
- `f.lyrics` `{ has, lines, index, line, prev, next, start, end, progress, changed }` — `end` is the next
  line's start, so a scene can schedule exits before the line changes.

When no analyser is available (denied, not yet started, still waiting for a gesture) the same fields are
driven by a synthetic signal (`f.audio.live === false`), so scenes never need a separate code path.

## Audio and iOS

Analysis uses `createMediaElementSource` on the player's `<audio>`. Once an element is routed through an
`AudioContext`, it is silent if the context is not running, so the graph is created only inside a user
gesture (the click that picks the view) and a `statechange` handler resumes a suspended or interrupted
context while the element is playing. Opening the window with a saved visualization choice therefore
starts synthetic and switches to the live analyser at the first tap or key press. Leaving the
visualization disconnects the analyser; the element keeps its pass-through route. Element volume scales
the analysed signal, so the platform normalises with a slow adaptive gain.

## Performance rules

- One `requestAnimationFrame` loop, capped at 60 fps (30 under `prefers-reduced-motion` or low quality).
- Nothing is allocated per frame in the platform; scenes should batch paths and avoid `shadowBlur`,
  `filter` and per-frame string building.
- Frame pacing is measured; sustained slow frames lower `f.quality` and the canvas backing scale, and
  recover when there is headroom. Use `?vizdebug=1` (or `localStorage['furumi.viz.debug']='1'`) for the
  HUD with fps, draw cost, quality, tempo and analyser mode.

## Local stand

```bash
FURU_PODCAST_RENDER_FIXTURE=1 cargo test renders_podcast_navigation_and_views
python3 tests/visualizer-demo/serve.py        # http://localhost:8765/?vizdebug=1
```

The stand serves the real rendered player page with a mock API, a synthesized 124 BPM track, a generated
cover and timed lyrics. "Own audio" plays any local file instead.
