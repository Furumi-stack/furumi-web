# Lyrics visualizer platform

[Project overview](../README.md) · [Lyrics](lyrics.md) · [Development](development.md)

The fullscreen lyrics window has a view switcher (top right): **Lyrics** and one entry per registered
visualization. Choosing a visualization crossfades the whole window into a canvas; header and footer
stay as near-transparent controls and wake on pointer movement, touch or keyboard.

The full-screen button hides the controls in either view. Tap to reveal them, then use the same
button to exit. Escape also returns to the player. Browsers without element fullscreen use the
available viewport.

**Cinema** cuts between a rainy intersection, a vending machine outside a ramen bar,
a railway platform, a record shop and a rooftop. A track key selects the order of the
locations, vehicle colours and crowd details. The playhead drives the camera, traffic
lights, trains and character animation so that seeking restores the scene. The shot
sequence changes on subsequent 80-second reels. Reduced motion holds a still shot.

Timed lyrics appear on the asphalt, in subtitles and on animated billboards alongside
the current title, artist and artwork. The record label and sleeves also use album art.
Tracks without artwork get a procedural record design. Audio levels and beat pulses
drive meters, lighting and the camera's slight change in focal length.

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

Add the scene under `templates/player/viz/`, serve its script together with the engine as a same-origin
asset, and add its id, translated names and URL to the catalog in `templates/player/viz_scripts.html`.
Include the asset in the offline worker's player assets. The switcher reads only the catalog.
Selecting a scene loads its bundle in a fresh iframe and creates a new host canvas. Changing scenes,
returning to lyrics or closing the dialog disconnects the analyser, cancels the frame loop and
disposes the iframe. The player owns the media element's audio output across these transitions.

WebGL scenes create the renderer in `create(env)` and return its context as `scene.gl`.
The runner passes this context to `frame`, caps the drawing buffer at 0.95 megapixels on
coarse pointers and 1.8 megapixels elsewhere, and puts the debug HUD on a separate canvas.
Cinema draws only the current set. The crossing uses instanced vehicles and pedestrians.
A reduced-resolution mirror pass supplies wet reflections, with quarter-resolution bloom
and a full-resolution composite for rain, grain and captions. Signs and buildings share
a procedural atlas. No physics, shadow maps or downloaded scenery are required. The player
returns to Lyrics if WebGL is unavailable or the context is lost.

The Cinema bundle includes the local OGL 1.0.11 subset in `src/player/vendor` (Unlicense).
To regenerate it, bundle `export { Renderer, Program, Texture, Geometry } from 'ogl';` with
esbuild 0.27.3 using `--bundle --minify --format=iife --global-name=OGL --target=es2019`.

## Frame input

All values are normalised 0..1 unless noted. The object is reused every frame.

- `f.t`, `f.dt`, `f.n`, `f.w`, `f.h`, `f.dpr`, `f.quality` (0.35..1), `f.reduced`, `f.rand()`
- `f.stage.top` and `f.stage.bottom` bound the space between player controls in canvas CSS pixels.
  When the view menu is open, `f.stage.menu` gives its rectangle as `{x, y, w, h}`.
- `f.audio.bands[31]` (40 Hz–16 kHz, log), `peaks[31]`, `spectrum[256]` (linear FFT), `wave[256]`
  (auto-scaled, zero-crossing triggered), `hist` ring (`HIST` × 31, newest at `histHead`).
  Analysis and history update at up to 30 Hz. `histCount` advances on each sample, while band smoothing,
  beat phase and animation follow the render cadence.
- `f.audio.bass lowMid mid highMid treble energy level rms peak centroid flux`
- `f.audio.beat` (decaying onset pulse), `pulse` (phase-locked, smooth), `phase`, `beatIndex`, `bar`,
  `swing`, `bpm` (0 until confident), `period`, `confidence`, `onset`, `live`
- `f.track` `{ key, title, artist, release, duration, art, palette }`
- `f.playback` `{ position, duration, progress, playing, remote }`. On a controller, position comes from
  the active device's playback snapshot and advances locally between updates. A jam playing audio on
  this device uses its own media clock and analyser.
- `f.lyrics` `{ has, lines, index, line, prev, next, start, end, progress, changed }` — `end` is the next
  line's start, so a scene can schedule exits before the line changes.

Local playback uses a synthetic signal while the analyser is unavailable. In controller mode
(`f.playback.remote`), the platform skips audio analysis and provides a decorative pulse. Typeset
keeps timed lyrics, artwork, metadata, progress and an animated sun. It omits the spectrum,
oscilloscope and spectrogram, including the spectrum along the bottom edge.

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
cover and timed lyrics. Open [Cinema](http://localhost:8765/?view=viz:cinema) and press **Start demo**.
The next-track button switches to a second arrangement without lyrics or cover art.
**Own audio** plays a local file instead.
