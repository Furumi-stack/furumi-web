/*
 * "Typeset": procedural lyric typography + audio-reactive widgets.
 *
 * Demonstrates the whole platform surface: line timing and prediction (a
 * line's tiles stay visible until the next line), the beat grid (spawn and
 * stagger times snap to beats), 31-band spectrum + history (spectrogram),
 * oscilloscope buffer, onset pulse, album-art palette and track metadata.
 * Everything is drawn on one canvas; per-frame work allocates nothing.
 */
(() => {
'use strict';
const { clamp, lerp, damp, smoothstep, easeOut, easeInOut, easeOutBack, easeOutBounce, hsl, NB, HIST } = FurumiViz.util;
const TAU = Math.PI * 2;

const LOOKS = [
    { id: 'impact',  family: 'Impact,"Haettenschweiler","Arial Narrow Bold","Helvetica Neue",sans-serif', weight: 400, upper: true,  track: 0,    lh: 1.0,  fill: 'solid',   enter: ['slide', 'zoom', 'drop'],  exit: ['slideOff', 'blast'] },
    { id: 'didone', latin: true,  family: '"Didot","Bodoni 72","Playfair Display","Times New Roman",serif',             weight: 700, italic: true,  track: 0,    lh: 1.08, fill: 'grad',    enter: ['wipe', 'rise', 'slide'],  exit: ['fade', 'wipeOut'] },
    { id: 'poster',  family: '"Avenir Next Condensed","Bahnschrift SemiCondensed","Trebuchet MS",system-ui,sans-serif', weight: 650, italic: true, track: 0, lh: 1.08, fill: 'glass', enter: ['rise', 'wipe'], exit: ['fade', 'slideOff'] },
    { id: 'rounded', family: '"Avenir Next Rounded","Nunito","Trebuchet MS","Verdana",sans-serif', weight: 900, track: 0, lh: 1.05, fill: 'solid', enter: ['drop', 'spin', 'zoom'], exit: ['fall', 'fade'] },
    { id: 'script', latin: true,  family: '"Snell Roundhand","Bradley Hand","Segoe Script","Comic Sans MS",cursive',     weight: 700, track: 0,    lh: 1.15, fill: 'solid',   enter: ['wipe', 'rise'],           exit: ['fade', 'slideOff'] },
    { id: 'wide',    family: '"Helvetica Neue",Arial,system-ui,sans-serif',                                 weight: 200, upper: true,  track: 0.2,  lh: 1.3,  fill: 'solid',   enter: ['rise', 'type'],           exit: ['fade', 'wipeOut'] },
    { id: 'slab',    family: 'Rockwell,"Roboto Slab","Courier New",Georgia,serif',                          weight: 800, track: 0,    lh: 1.05, fill: 'under',   enter: ['slide', 'flip'],          exit: ['slideOff', 'collapse'] },
    { id: 'futura',  family: '"Futura","Century Gothic","Avenir Next",system-ui,sans-serif',                weight: 800, upper: true,  track: 0.04, lh: 1.05, fill: 'outline', enter: ['zoom', 'slide', 'spin'],  exit: ['blast', 'slideOff'] },
    { id: 'heavy',   family: 'Georgia,"Times New Roman",serif',                                             weight: 900, italic: true,  track: 0,    lh: 1.02, fill: 'block',   enter: ['flip', 'drop'],           exit: ['collapse', 'fall'] },
    { id: 'cond',    family: '"Avenir Next Condensed","Arial Narrow","Helvetica Neue",system-ui,sans-serif', weight: 600, upper: true,  track: 0.09, lh: 1.1,  fill: 'grad',    enter: ['wipe', 'slide', 'rise'],  exit: ['wipeOut', 'slideOff'] },
];
const AMBIENT = ['art', 'title', 'spectrum', 'artist', 'scope', 'ring', 'spectrogram', 'release', 'marquee'];
const AUDIO_METERS = new Set(['spectrum', 'scope', 'spectrogram']);
const REMOTE_AMBIENT = AMBIENT.filter(kind => !AUDIO_METERS.has(kind));
const LABEL = { title: 'TRACK', artist: 'ARTIST', release: 'RELEASE' };
const MONO = '"SF Mono",Menlo,Consolas,"Courier New",monospace';

function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
const pick = (rand, list) => list[(rand() * list.length) | 0];
const clockText = seconds => {
    const minutes = Math.floor(seconds / 60), ss = String(seconds % 60).padStart(2, '0');
    return minutes < 60 ? minutes + ':' + ss : Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0') + ':' + ss;
};
const CLOCK_FONT = '650 64px "Avenir Next","Segoe UI",system-ui,sans-serif';

FurumiViz.register({
    id: 'typeset',
    name: { en: 'Typeset', ru: 'Типографика' },
    create(env) {
        const measure = document.createElement('canvas').getContext('2d');
        const clock = {second:-1, duration:-1, elapsed:'', total:'', width:0, since:0};
        let stageBottom = 0;
        const sky = document.createElement('canvas'), skyCtx = sky.getContext('2d', {alpha:false});
        const skyFrame = document.createElement('canvas'), skyFrameCtx = skyFrame.getContext('2d', {alpha:false});
        let nextSkyAt = 0;
        const widthCache = new Map();
        const tiles = [], pool = [];
        const rings = [];
        const lut = new Uint32Array(64);
        const spectro = { canvas: document.createElement('canvas'), ctx: null, image: null, view: null, count: -1 };
        spectro.canvas.width = HIST * 2; spectro.canvas.height = NB;
        spectro.ctx = spectro.canvas.getContext('2d');
        spectro.image = spectro.ctx.createImageData(HIST, NB);
        spectro.view = new Uint32Array(spectro.image.data.buffer);
        const sprites = new Float32Array(64 * 4);
        let W = 0, H = 0, top = 0, bottom = 0, cols = 24, rows = 14, cell = 60, rowHeight = 60, grid = new Int16Array(1);
        let lookBag = [], ambientBag = [], lastLook = -1;
        let lastIndex = -2, lastLines = null, remote = false, nextAmbientBeat = 0, lastBeatIndex = -1, lastRing = -9;
        let trackKey = null, nextCoverAt = 0;
        let hue = 200, hue2 = 340, bgCss = '#07090c', bgKey = -1, paletteKey = '';
        let bootLeft = 4;

        /* ---------------- helpers ---------------- */
        function rand(f) { return f.rand(); }
        function nextLook(f) {
            if (!lookBag.length) { lookBag = LOOKS.map((_, i) => i); for (let i = lookBag.length - 1; i > 0; i--) { const j = (f.rand() * (i + 1)) | 0; [lookBag[i], lookBag[j]] = [lookBag[j], lookBag[i]]; } if (lookBag[lookBag.length - 1] === lastLook) lookBag.unshift(lookBag.pop()); }
            lastLook = lookBag.pop();
            return LOOKS[lastLook];
        }
        function nextAmbient(f) {
            if (!ambientBag.length) { ambientBag = (remote ? REMOTE_AMBIENT : AMBIENT).slice(); for (let i = ambientBag.length - 1; i > 0; i--) { const j = (f.rand() * (i + 1)) | 0; [ambientBag[i], ambientBag[j]] = [ambientBag[j], ambientBag[i]]; } }
            return ambientBag.pop();
        }
        function resetAmbient(f) {
            bootLeft = 4; nextAmbientBeat = f.audio.beatIndex; lastBeatIndex = -1;
            ambientBag = ['artist', 'title', remote ? 'ring' : 'spectrum', 'art'];
        }
        const fontOf = (look, size) => `${look.italic ? 'italic ' : ''}${look.weight} ${size}px ${look.family}`;
        function wordWidth(look, word) {
            const key = look.id + '|' + word;
            let width = widthCache.get(key);
            if (width === undefined) {
                measure.font = fontOf(look, 100);
                width = measure.measureText(word).width + word.length * look.track * 100;
                if (widthCache.size > 4000) widthCache.clear();
                widthCache.set(key, width);
            }
            return width;
        }
        function wrap(look, words, widths, space, size, w) {
            const out = []; let line = '', lineW = 0;
            for (let i = 0; i < words.length; i++) {
                const ww = widths[i] * size / 100;
                if (ww > w) return null;
                if (!line) { line = words[i]; lineW = ww; }
                else if (lineW + space * size / 100 + ww <= w) { line += ' ' + words[i]; lineW += space * size / 100 + ww; }
                else { out.push({ text: line, width: lineW }); line = words[i]; lineW = ww; }
            }
            out.push({ text: line, width: lineW });
            return out;
        }
        /* Largest font size at which `text` fits the w×h zone, or null below minSize. */
        function fit(look, text, w, h, minSize, maxSize) {
            const words = (look.upper ? text.toUpperCase() : text).split(/\s+/).filter(Boolean);
            if (!words.length) return null;
            const widths = words.map(word => wordWidth(look, word)), space = wordWidth(look, ' ') - look.track * 100;
            let lo = minSize, hi = Math.min(maxSize, h), best = null;
            const test = size => { const lines = wrap(look, words, widths, space, size, w); return lines && lines.length * size * look.lh <= h ? lines : null; };
            best = test(lo);
            if (!best) return null;
            let bestSize = lo;
            for (let i = 0; i < 9 && hi - lo > 0.5; i++) {
                const mid = (lo + hi) / 2, lines = test(mid);
                if (lines) { lo = mid; best = lines; bestSize = mid; } else hi = mid;
            }
            return { size: bestSize, lines: best };
        }

        /* ---------------- occupancy grid ---------------- */
        function relayout(w, h, f) {
            if (w === W && h === H && top === f.stage.top && stageBottom === f.stage.bottom) return;
            const oldCols = cols, oldRows = rows, rotated = (w < h) !== (W < H);
            W = w; H = h; top = f.stage.top; stageBottom = f.stage.bottom;
            const available = stageBottom - top;
            bottom = stageBottom - Math.min(available * 0.35, clamp(available * 0.16, 48, 116));
            const skyScale = Math.min(1, 320 / Math.max(w, h));
            const skyW = Math.max(1, Math.round(w * skyScale)), skyH = Math.max(1, Math.round(h * skyScale));
            if (sky.width !== skyW || sky.height !== skyH) {
                sky.width = skyW; sky.height = skyH; nextSkyAt = 0;
            }
            cols = w > h * 1.1 ? 24 : w > h * 0.8 ? 16 : 10;
            cell = w / cols; rows = Math.max(1, Math.round((bottom - top) / cell));
            rowHeight = (bottom - top) / rows;
            grid = new Int16Array(cols * rows);
            for (let i = tiles.length - 1; i >= 0; i--) {
                const tile = tiles[i], zone = tile.zone;
                zone.cw = clamp(Math.round(zone.cw * cols / oldCols), 1, cols);
                zone.ch = clamp(Math.round(zone.ch * rows / oldRows), 1, rows);
                if (rotated && (tile.kind === 'art' || tile.kind === 'ring')) {
                    Object.assign(zone, squareSpan(tile.kind, tile.seed));
                }
                zone.cx = Math.min(cols - zone.cw, Math.round(zone.cx * cols / oldCols));
                zone.cy = Math.min(rows - zone.ch, Math.round(zone.cy * rows / oldRows));
                positionTile(tile);
                if (tile.kind === 'text' && !setText(tile, tile.text, tile.look)) {
                    if (tile.z === 1 && tile.life === Infinity) lastIndex = -2;
                    recycle(tiles.splice(i, 1)[0]);
                } else mark(zone, 1);
            }
        }
        function mark(zone, delta) {
            if (!zone) return;
            for (let y = zone.cy; y < Math.min(rows, zone.cy + zone.ch); y++) for (let x = zone.cx; x < Math.min(cols, zone.cx + zone.cw); x++) grid[y * cols + x] += delta;
        }
        function squareSpan(kind, variation) {
            const portrait = W < H;
            const fraction = kind === 'art' ? (portrait ? 0.45 : 0.2) * (0.8 + variation * 0.5)
                : (portrait ? 0.34 : 0.17) + variation * 0.12;
            const cw = Math.max(1, Math.min(Math.round(cols * fraction), Math.floor((bottom - top) * 0.7 / cell)));
            return {cw, ch: clamp(Math.ceil(cw * cell / (rowHeight || 1)), 1, rows)};
        }
        /* Random free-ish placement: best of several probes, early exit on a clear spot. */
        function place(f, cw, ch, tries = 14) {
            cw = clamp(cw | 0, 1, cols); ch = clamp(ch | 0, 1, rows);
            let best = null, bestScore = 1e9;
            for (let i = 0; i < tries; i++) {
                const cx = (f.rand() * (cols - cw + 1)) | 0, cy = (f.rand() * (rows - ch + 1)) | 0;
                let score = 0;
                for (let y = cy; y < cy + ch && score < bestScore; y++) for (let x = cx; x < cx + cw; x++) score += grid[y * cols + x] * 3;
                score += f.rand() * 0.5;
                if (score < bestScore) { bestScore = score; best = { cx, cy, cw, ch }; if (score < 1) break; }
            }
            return best;
        }

        /* ---------------- tile management ---------------- */
        function positionTile(tile) {
            const zone = tile.zone;
            tile.x = zone.cx * cell; tile.y = top + zone.cy * rowHeight;
            tile.w = zone.cw * cell; tile.h = zone.ch * rowHeight;
            if (tile.kind === 'art' || tile.kind === 'ring') tile.w = tile.h = Math.min(tile.w, tile.h);
            tile.cx = tile.x + tile.w / 2; tile.cy = tile.y + tile.h / 2;
        }
        function newTile(f, kind, zone, life, delay) {
            const tile = pool.pop() || {};
            tile.kind = kind; tile.zone = zone; tile.widget = null; tile.text = ''; tile.marqueeSize = 0;
            tile.alignX = f.rand(); tile.alignY = f.rand();
            positionTile(tile);
            tile.t0 = f.t; tile.delay = delay || 0; tile.life = life; tile.exitDur = 0.45; tile.enterDur = 0.6;
            tile.enter = 'slide'; tile.exit = 'slideOff'; tile.rot = 0; tile.seed = f.rand(); tile.react = 0.02 + f.rand() * 0.03;
            tile.look = null; tile.lines = null; tile.size = 0; tile.color = '#fff'; tile.accent = '#fff'; tile.ink = '#000'; tile.hue = hue;
            tile.variant = (f.rand() * 4) | 0; tile.label = ''; tile.z = 0; tile.echo = false; tile.grad = null; tile.chars = false; tile.dir = 0;
            // Entry / exit vectors: leave toward the nearest edge, arrive from a random edge or from nowhere.
            const toEdge = (px, py) => {
                const dl = px, dr = W - px, dt = py, db = H - py, m = Math.min(dl, dr, dt, db);
                return m === dl ? [-(px + tile.w), 0] : m === dr ? [W - px + tile.w, 0] : m === dt ? [0, -(py + tile.h)] : [0, H - py + tile.h];
            };
            const fromEdge = [[-(tile.x + tile.w), 0], [W - tile.x + tile.w, 0], [0, -(tile.y + tile.h)], [0, H - tile.y + tile.h]];
            const entry = f.rand() < 0.65 ? fromEdge[(f.rand() * 4) | 0] : toEdge(tile.cx, tile.cy);
            tile.sx = entry[0]; tile.sy = entry[1];
            const leave = toEdge(tile.cx, tile.cy);
            tile.ex = leave[0]; tile.ey = leave[1];
            return tile;
        }
        function keep(tile, widget = null) { tile.widget = widget; mark(tile.zone, 1); tiles.push(tile); }
        function recycle(tile) { tile.lines = null; tile.grad = null; tile.look = null; pool.push(tile); }
        function removeTile(i) {
            const tile = tiles.splice(i, 1)[0];
            mark(tile.zone, -1); recycle(tile);
        }
        function forceExit(f, tile, after) { const end = f.t + after; if (tile.t0 + tile.delay + tile.life > end) tile.life = end - tile.t0 - tile.delay; }

        function styleTile(f, tile, look, hueA) {
            const pal = f.track.palette, s = clamp(pal.sat + 0.1, 0.5, 0.95);
            tile.look = look; tile.hue = hueA;
            tile.enter = f.reduced ? 'fade' : pick(f.rand, look.enter);
            tile.exit = f.reduced ? 'fade' : pick(f.rand, look.exit);
            tile.accent = hsl(hueA, s, 0.6);
            const light = f.rand() < 0.3;
            tile.color = light ? hsl(hueA, 0.25, 0.96) : hsl(hueA, s, 0.74);
            tile.ink = hsl(hueA, 0.55, 0.09);
            tile.echo = f.rand() < 0.5;
            tile.rot = f.reduced ? 0 : (f.rand() - 0.5) * (look.id === 'poster' || look.id === 'wide' ? 0.04 : 0.2);
            if (look.fill === 'glass') {
                tile.panelColor = hsl(hueA, 0.36, 0.12, 0.62);
                tile.color = hsl(hueA, 0.18, 0.96);
            }
            tile.dir = f.rand() < 0.5 ? 0 : 1;
        }

        /* Pour text into a tile: shrink the zone to the text, build per-glyph offsets when needed. */
        function setText(tile, text, look) {
            tile.text = text;
            const minSize = clamp(Math.min(W, H) * 0.05, 16, 30);
            const maxSize = Math.min(Math.min(W, H) * 0.3, 190);
            const card = look.fill === 'block' || look.fill === 'glass';
            const result = fit(look, text, tile.w * (card ? 0.87 : 0.96), tile.h * (card ? 0.9 : 0.96), minSize, maxSize);
            if (!result) return false;
            tile.size = result.size;
            tile.lines = result.lines;
            tile.chars = look.track > 0 || tile.enter === 'rise' || tile.enter === 'type';
            measure.font = fontOf(look, tile.size);
            let widest = 0;
            for (const line of tile.lines) {
                if (tile.chars) {
                    const n = line.text.length, offs = new Float32Array(n + 1);
                    for (let i = 0; i <= n; i++) offs[i] = measure.measureText(line.text.slice(0, i)).width + i * look.track * tile.size;
                    line.offs = offs; line.width = offs[n] - look.track * tile.size;
                } else line.width = measure.measureText(line.text).width;
                widest = Math.max(widest, line.width);
            }
            const th = tile.lines.length * tile.size * look.lh, pad = card ? tile.size * 0.28 : tile.size * 0.06;
            const w = widest + pad * 2, h = th + pad * 1.2;
            // Hug the text inside the reserved zone at a random alignment.
            tile.x += (tile.w - Math.min(w, tile.w)) * tile.alignX; tile.y += (tile.h - Math.min(h, tile.h)) * tile.alignY;
            tile.w = Math.min(w, tile.w); tile.h = Math.min(h, tile.h);
            tile.cx = tile.x + tile.w / 2; tile.cy = tile.y + tile.h / 2;
            if (look.fill === 'grad') {
                const g = measure.createLinearGradient(-tile.w / 2, 0, tile.w / 2, 0);
                g.addColorStop(0, hsl(tile.hue, 0.8, 0.78)); g.addColorStop(1, hsl(tile.hue + 70, 0.85, 0.68));
                tile.grad = g;
            }
            return true;
        }

        function splitInto(text, n) {
            const words = text.split(/\s+/).filter(Boolean);
            if (n <= 1 || words.length < 2) return [words.join(' ')];
            n = Math.min(n, words.length);
            const target = text.length / n, out = []; let cur = [], len = 0;
            for (let i = 0; i < words.length; i++) {
                cur.push(words[i]); len += words[i].length + 1;
                const remainingWords = words.length - i - 1, remainingChunks = n - out.length - 1;
                if (out.length < n - 1 && (len >= target || remainingWords === remainingChunks)) { out.push(cur.join(' ')); cur = []; len = 0; }
            }
            if (cur.length) out.push(cur.join(' '));
            return out;
        }

        /* One lyric line becomes 1..3 tiles in different zones, sharing look/palette/timing. */
        function spawnLine(f, line, natural) {
            const text = line.text.trim();
            if (!text) return;
            const pal = f.track.palette;
            let look = nextLook(f);
            // Display scripts and didones rarely carry Cyrillic; fallbacks would be mismatched and wide.
            if (/[\u0400-\u04FF]/.test(text)) for (let i = 0; i < 6 && look.latin; i++) look = nextLook(f);
            const hueA = pick(f.rand, [pal.hue, pal.hue, pal.hue + 28, pal.hue - 28, pal.hue2, pal.hue + 180]);
            const a = f.audio, beatLen = a.period;
            const words = text.split(/\s+/).length, chars = text.length;
            let n = chars < 14 ? (f.rand() < 0.2 ? 2 : 1) : chars < 32 ? (f.rand() < 0.55 ? 2 : 1) : chars < 56 ? 2 + (f.rand() < 0.35 ? 1 : 0) : 3;
            if (words < 2) n = 1;
            n = Math.min(n, words, W < 520 ? 2 : 3);
            let parts = splitInto(text, n);
            if (new Set(parts).size !== parts.length) parts = [text];
            const step = Math.max(0.1, beatLen / 2);
            for (let i = 0; i < parts.length; i++) {
                const part = parts[i];
                const continuing = tiles.find(tile => tile.z === 1 && tile.text === part);
                if (continuing) {
                    continuing.life = Infinity;
                    continue;
                }
                let tile = null;
                for (let attempt = 0; attempt < 10 && !tile; attempt++) {
                    const portrait = f.rand() < 0.22 && W > 520;
                    const longness = clamp(part.length / 22, 0.35, 1.6);
                    const fw = portrait ? 0.14 + f.rand() * 0.12 : clamp((0.2 + f.rand() * 0.42) * (0.75 + longness * 0.35) + attempt * 0.03, 0.18, 0.95);
                    const fh = portrait ? 0.3 + f.rand() * 0.35 : clamp((0.1 + f.rand() * 0.3) * (0.8 + longness * 0.2) + attempt * 0.02, 0.1, 0.8);
                    const zone = place(f, Math.round(cols * fw), Math.round(rows * fh), 12);
                    if (!zone) continue;
                    const candidate = newTile(f, 'text', zone, Infinity, i * step);
                    styleTile(f, candidate, look, hueA + i * 6);
                    if (setText(candidate, part, look) && candidate.size >= Math.min(W, H) * 0.052) tile = candidate;
                    else if (attempt === 9 && candidate.lines) tile = candidate;
                    else recycle(candidate);
                }
                if (!tile) continue;
                tile.z = 1; tile.enterDur = natural ? 0.55 : 0.3;
                tile.exitDur = 0.42; tile.react = 0.025 + f.rand() * 0.035;
                keep(tile);
                if (i === 0 && f.t - lastRing > 0.5) { lastRing = f.t; addRing(f, tile.cx, tile.cy, tile.hue); }
            }
        }

        function spawnAmbient(f, kind) {
            const tr = f.track, pal = tr.palette;
            if (tiles.some(tile => tile.widget === kind)) return false;
            if (kind === 'art' && tr.art && f.t < nextCoverAt) return false;
            let zone, tile;
            const hueA = pick(f.rand, [pal.hue, pal.hue2, pal.hue + 40, pal.hue2 - 40]);
            const life = (f.lyrics.has ? 7 : 5) + f.rand() * 7;
            const beatDelay = 0;
            switch (kind) {
                case 'art':
                case 'ring': {
                    const {cw, ch} = squareSpan(kind, f.rand());
                    zone = place(f, cw, ch);
                    break;
                }
                case 'spectrum': zone = place(f, Math.round(cols * (0.28 + f.rand() * 0.2)), Math.round(rows * (0.1 + f.rand() * 0.1))); break;
                case 'scope': zone = place(f, Math.round(cols * (0.28 + f.rand() * 0.22)), Math.round(rows * (0.09 + f.rand() * 0.07))); break;
                case 'spectrogram': zone = place(f, Math.round(cols * (0.3 + f.rand() * 0.25)), Math.round(rows * (0.14 + f.rand() * 0.12))); break;
                case 'marquee': zone = place(f, cols, Math.max(1, Math.round(rows * 0.075)), 10); break;
                default: {
                    const text = kind === 'title' ? tr.title : kind === 'artist' ? tr.artist : tr.release;
                    if (!text || tiles.some(tile => tile.text === text)) return false;
                    const look = nextLook(f), fw = 0.26 + f.rand() * 0.34, fh = 0.12 + f.rand() * 0.2;
                    zone = place(f, Math.round(cols * fw), Math.round(rows * fh));
                    if (!zone) return false;
                    tile = newTile(f, 'text', zone, life, beatDelay);
                    styleTile(f, tile, look, hueA);
                    if (!setText(tile, text, look)) { recycle(tile); return false; }
                    tile.label = LABEL[kind]; tile.enterDur = 0.7;
                    keep(tile, kind);
                    return true;
                }
            }
            if (!zone) return false;
            if (kind === 'art' && !tr.art && !tr.title) { return false; }
            tile = newTile(f, kind, zone, life, beatDelay);
            tile.hue = hueA; tile.accent = hsl(hueA, 0.8, 0.62); tile.color = hsl(hueA, 0.3, 0.95); tile.ink = hsl(hueA, 0.5, 0.1);
            tile.enter = f.reduced ? 'fade' : pick(f.rand, ['slide', 'zoom', 'flip', 'wipe', 'drop']);
            tile.exit = f.reduced ? 'fade' : pick(f.rand, ['slideOff', 'fade', 'collapse', 'blast']);
            tile.rot = f.reduced ? 0 : (f.rand() - 0.5) * (kind === 'marquee' ? 0.07 : 0.14);
            if (kind === 'art' && tr.art) {
                tile.life = 10 + f.rand() * 4;
                nextCoverAt = f.t + tile.life + tile.exitDur + 3 + f.rand() * 2;
            }
            if (kind === 'marquee') {
                tile.text = [tr.title, tr.artist, tr.release].filter(Boolean).join('   /   ').toUpperCase() + '   /   ';
                tile.life = 6 + f.rand() * 5; tile.enter = 'slide'; tile.exit = 'slideOff';
            }
            tile.enterDur = 0.7;
            keep(tile, kind);
            return true;
        }

        function addRing(f, x, y, h) {
            if (f.reduced) return;
            let ring = rings.find(r => r.t0 < 0);
            if (!ring) { if (rings.length >= 6) return; ring = {}; rings.push(ring); }
            ring.x = x; ring.y = y; ring.t0 = f.t; ring.hue = h; ring.max = Math.min(W, H) * (0.22 + f.rand() * 0.22);
        }

        /* ---------------- effects ---------------- */
        const fx = { ox: 0, oy: 0, sx: 1, sy: 1, rot: 0, alpha: 1, reveal: 1, letters: 1 };
        function enterFx(tile, p, out) {
            const e = easeOut(p);
            switch (tile.enter) {
                case 'slide': { const k = 1 - easeOutBack(clamp(p)); out.ox = tile.sx * k; out.oy = tile.sy * k; out.alpha = smoothstep(0, 0.2, p); break; }
                case 'zoom': out.sx = out.sy = lerp(2.8, 1, e); out.alpha = e; break;
                case 'drop': out.oy = -(1 - easeOutBounce(clamp(p))) * (tile.cy + tile.h); out.alpha = smoothstep(0, 0.15, p); break;
                case 'flip': out.sy = Math.max(0.001, e); out.alpha = e; break;
                case 'spin': out.rot = (1 - e) * (tile.seed < 0.5 ? -1.1 : 1.1); out.sx = out.sy = e; out.alpha = e; break;
                case 'wipe': out.reveal = easeInOut(p); out.alpha = 1; break;
                case 'rise': out.letters = p; out.alpha = 1; break;
                case 'type': out.letters = p; out.alpha = 1; break;
                default: out.alpha = e;
            }
        }
        function exitFx(tile, q, out) {
            const e = q * q;
            switch (tile.exit) {
                case 'slideOff': out.ox = tile.ex * e; out.oy = tile.ey * e; break;
                case 'fade': out.alpha *= 1 - q; out.sx *= 1 - 0.12 * q; out.sy *= 1 - 0.12 * q; break;
                case 'wipeOut': out.reveal = Math.min(out.reveal, 1 - easeInOut(q)); break;
                case 'fall': out.oy += e * (H - tile.cy + tile.h); out.rot += q * (tile.seed < 0.5 ? -0.5 : 0.5); out.alpha *= 1 - smoothstep(0.6, 1, q); break;
                case 'blast': out.sx *= 1 + q * 1.4; out.sy *= 1 + q * 1.4; out.alpha *= 1 - q; break;
                case 'collapse': out.sy *= Math.max(0.001, 1 - easeInOut(q)); out.alpha *= 1 - q * 0.6; break;
                default: out.alpha *= 1 - q;
            }
        }

        /* ---------------- drawing ---------------- */
        function drawText(ctx, tile, f, pulse, p) {
            const look = tile.look, size = tile.size, lh = size * look.lh, n = tile.lines.length;
            ctx.font = fontOf(look, size);
            ctx.textBaseline = 'middle';
            const top = -(n - 1) * lh / 2;
            if (look.fill === 'block' || look.fill === 'glass') {
                ctx.fillStyle = look.fill === 'glass' ? tile.panelColor : tile.accent;
                ctx.beginPath(); roundRect(ctx, -tile.w / 2, -tile.h / 2, tile.w, tile.h, size * 0.2); ctx.fill();
                ctx.fillStyle = look.fill === 'glass' ? tile.color : tile.ink;
            } else if (look.fill === 'grad') ctx.fillStyle = tile.grad;
            else if (look.fill === 'outline') { ctx.strokeStyle = tile.accent; ctx.lineWidth = Math.max(1.2, size * 0.03); ctx.lineJoin = 'round'; ctx.fillStyle = tile.accent; }
            else ctx.fillStyle = tile.color;
            const letters = tile.chars && p < 1 ? p : 1;
            for (let i = 0; i < n; i++) {
                const line = tile.lines[i], y = top + i * lh;
                if (tile.chars && (letters < 1 || (look.track && !('letterSpacing' in ctx)))) {
                    const count = line.text.length, left = -line.width / 2;
                    ctx.textAlign = 'left';
                    for (let c = 0; c < count; c++) {
                        let cp = 1;
                        if (letters < 1) {
                            cp = tile.enter === 'type' ? (c < letters * count * 1.05 ? 1 : 0) : clamp(letters * (1 + 0.6) - (c / count) * 0.6);
                            if (cp <= 0) continue;
                        }
                        const ch = line.text[c], x = left + line.offs[c], dy = (1 - easeOut(cp)) * size * 0.7;
                        ctx.globalAlpha = cp * tile.alpha;
                        if (look.fill === 'outline') ctx.strokeText(ch, x, y + dy); else ctx.fillText(ch, x, y + dy);
                    }
                    ctx.globalAlpha = tile.alpha;
                } else {
                    ctx.textAlign = 'center';
                    if (look.track) ctx.letterSpacing = (look.track * size) + 'px';
                    if (look.fill === 'outline') { if (!tile.chars) { ctx.globalAlpha = tile.alpha * 0.1; ctx.fillText(line.text, 0, y); ctx.globalAlpha = tile.alpha; } ctx.strokeText(line.text, 0, y); }
                    else ctx.fillText(line.text, 0, y);
                    if (look.track) ctx.letterSpacing = '0px';
                    if (!tile.chars && tile.echo && f.audio.beat > 0.05 && !f.reduced) {
                        ctx.globalAlpha = tile.alpha * f.audio.beat * 0.28; ctx.fillStyle = tile.accent;
                        ctx.fillText(line.text, size * 0.035 * f.audio.beat, y + size * 0.03 * f.audio.beat);
                        ctx.fillStyle = look.fill === 'grad' ? tile.grad : look.fill === 'block' ? tile.ink : tile.color; ctx.globalAlpha = tile.alpha;
                    }
                }
            }
            if (look.fill === 'under') {
                const w = tile.w * easeOut(p) * (0.55 + 0.45 * f.audio.energy);
                ctx.fillStyle = tile.accent; ctx.fillRect(-tile.w / 2, tile.h / 2 - size * 0.06, w, Math.max(2, size * 0.07));
            }
            if (tile.label) {
                ctx.font = `700 ${Math.max(9, size * 0.2)}px ${MONO}`; ctx.textAlign = 'left'; ctx.fillStyle = tile.accent;
                ctx.fillText(tile.label, -tile.w / 2, -tile.h / 2 - Math.max(8, size * 0.2));
            }
        }

        function drawArt(ctx, tile, f) {
            const s = tile.w, r = s * 0.07, art = f.track.art;
            ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); roundRect(ctx, -s / 2 + s * 0.03, -s / 2 + s * 0.045, s, s, r); ctx.fill();
            ctx.save(); ctx.beginPath(); roundRect(ctx, -s / 2, -s / 2, s, s, r); ctx.clip();
            if (art) {
                const iw = art.naturalWidth, ih = art.naturalHeight, side = Math.min(iw, ih);
                ctx.drawImage(art, (iw - side) / 2, (ih - side) / 2, side, side, -s / 2, -s / 2, s, s);
            } else {
                const g = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
                g.addColorStop(0, hsl(tile.hue, 0.7, 0.5)); g.addColorStop(1, hsl(tile.hue + 80, 0.7, 0.28));
                ctx.fillStyle = g; ctx.fillRect(-s / 2, -s / 2, s, s);
                ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = `800 ${s * 0.5}px system-ui,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText((f.track.title || '♪').trim().charAt(0).toUpperCase(), 0, s * 0.03);
            }
            // Bass-driven sheen across the cover.
            const sheen = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
            sheen.addColorStop(clamp(0.2 + f.audio.bass * 0.5), 'rgba(255,255,255,0)'); sheen.addColorStop(clamp(0.3 + f.audio.bass * 0.5), `rgba(255,255,255,${0.1 + f.audio.beat * 0.12})`); sheen.addColorStop(clamp(0.4 + f.audio.bass * 0.5), 'rgba(255,255,255,0)');
            ctx.fillStyle = sheen; ctx.fillRect(-s / 2, -s / 2, s, s);
            ctx.restore();
        }

        function panel(ctx, tile) {
            ctx.fillStyle = 'rgba(8,10,14,.5)'; ctx.beginPath(); roundRect(ctx, -tile.w / 2, -tile.h / 2, tile.w, tile.h, Math.min(tile.h * 0.2, 18)); ctx.fill();
            ctx.strokeStyle = hsl(tile.hue, 0.7, 0.6, 0.35); ctx.lineWidth = 1; ctx.stroke();
        }

        function drawSpectrum(ctx, tile, f) {
            const a = f.audio, w = tile.w - 20, h = tile.h - 16, x0 = -w / 2, y0 = h / 2;
            panel(ctx, tile);
            const bw = w / NB, mode = tile.variant;
            ctx.fillStyle = tile.accent;
            if (mode === 0) {          // bars with held peaks
                ctx.beginPath();
                for (let i = 0; i < NB; i++) { const v = a.bands[i] * h; ctx.rect(x0 + i * bw + 1, y0 - v, Math.max(1, bw - 2), Math.max(1, v)); }
                ctx.fill();
                ctx.fillStyle = tile.color; ctx.beginPath();
                for (let i = 0; i < NB; i++) ctx.rect(x0 + i * bw + 1, y0 - a.peaks[i] * h - 2, Math.max(1, bw - 2), 2);
                ctx.fill();
            } else if (mode === 1) {   // mirrored from the centre line
                ctx.beginPath();
                for (let i = 0; i < NB; i++) { const v = a.bands[i] * h * 0.5; ctx.rect(x0 + i * bw + 1, -v, Math.max(1, bw - 2), Math.max(2, v * 2)); }
                ctx.fill();
            } else if (mode === 2) {   // dot matrix
                const rowsN = Math.max(3, Math.floor(h / (bw * 0.9))), rh = h / rowsN;
                ctx.beginPath();
                for (let i = 0; i < NB; i++) { const lit = Math.round(a.bands[i] * rowsN); for (let r = 0; r < lit; r++) { const cx = x0 + (i + 0.5) * bw, cy = y0 - (r + 0.5) * rh; ctx.moveTo(cx + bw * 0.28, cy); ctx.arc(cx, cy, Math.min(bw, rh) * 0.28, 0, TAU); } }
                ctx.fill();
            } else {                   // smooth filled curve
                ctx.beginPath(); ctx.moveTo(x0, y0);
                for (let i = 0; i < NB; i++) ctx.lineTo(x0 + (i + 0.5) * bw, y0 - a.bands[i] * h);
                ctx.lineTo(x0 + w, y0); ctx.closePath(); ctx.globalAlpha *= 0.55; ctx.fill(); ctx.globalAlpha /= 0.55;
                ctx.strokeStyle = tile.color; ctx.lineWidth = 2; ctx.beginPath();
                for (let i = 0; i < NB; i++) { const x = x0 + (i + 0.5) * bw, y = y0 - a.bands[i] * h; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
                ctx.stroke();
            }
        }

        function drawScope(ctx, tile, f) {
            const a = f.audio, w = tile.w - 16, h = tile.h / 2 - 8, wave = a.wave, n = wave.length;
            panel(ctx, tile);
            ctx.lineJoin = 'round';
            ctx.beginPath();
            for (let i = 0; i < n; i += 2) { const x = -w / 2 + i / (n - 1) * w, y = wave[i] * h * (0.6 + a.energy * 0.6); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
            for (let pass = 0; pass < 2; pass++) {
                ctx.strokeStyle = pass ? tile.color : tile.accent; ctx.lineWidth = pass ? 1.5 : 5; ctx.globalAlpha *= pass ? 1 : 0.28;
                ctx.stroke(); if (!pass) ctx.globalAlpha /= 0.28;
            }
        }

        function drawRing(ctx, tile, f) {
            const a = f.audio, r0 = tile.w * 0.26 * (1 + a.bass * 0.18), len = tile.w * 0.22, spokes = NB * 2;
            const time = f.reduced ? 0 : remote ? f.playback.position : f.t;
            ctx.strokeStyle = tile.accent; ctx.lineWidth = Math.max(1.5, tile.w * 0.012); ctx.lineCap = 'round';
            ctx.beginPath();
            for (let i = 0; i < spokes; i++) {
                const angle = i / spokes * TAU, ang = angle + time * 0.2 * (1 + a.treble);
                const ray = remote ? 0.45 + 0.22 * Math.sin(angle * 3 + time) + 0.15 * Math.cos(angle * 5 - time) + (f.reduced ? 0 : a.pulse * 0.2)
                    : a.bands[i < NB ? i : spokes - 1 - i];
                const v = ray * len + 2;
                const c = Math.cos(ang), s = Math.sin(ang);
                ctx.moveTo(c * r0, s * r0); ctx.lineTo(c * (r0 + v), s * (r0 + v));
            }
            ctx.stroke();
            ctx.strokeStyle = tile.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, r0 * (0.82 + a.beat * 0.1), 0, TAU); ctx.stroke();
            ctx.fillStyle = tile.accent; ctx.globalAlpha *= 0.25 + a.beat * 0.4; ctx.beginPath(); ctx.arc(0, 0, r0 * 0.7 * (0.9 + a.pulse * 0.2), 0, TAU); ctx.fill();
        }

        function updateSpectrogram(f) {
            const a = f.audio;
            if (spectro.count === a.histCount) return;
            let pending = spectro.count < 0 ? HIST : Math.min(HIST, a.histCount - spectro.count);
            spectro.count = a.histCount;
            let start = (a.histHead + HIST + 1 - pending) % HIST;
            // Mirror each new strip so the chronological window is one continuous image across a wrap.
            while (pending > 0) {
                const len = Math.min(pending, HIST - start);
                for (let x = start; x < start + len; x++) {
                    for (let y = 0; y < NB; y++) {
                        spectro.view[(NB - 1 - y) * HIST + x] = lut[Math.min(63, (a.hist[x * NB + y] * 63) | 0)];
                    }
                }
                spectro.ctx.putImageData(spectro.image, 0, 0, start, 0, len, NB);
                spectro.ctx.putImageData(spectro.image, HIST, 0, start, 0, len, NB);
                pending -= len; start = 0;
            }
        }
        function drawSpectrogram(ctx, tile, f) {
            updateSpectrogram(f);
            const w = tile.w, h = tile.h;
            ctx.save(); ctx.beginPath(); roundRect(ctx, -w / 2, -h / 2, w, h, Math.min(14, h * 0.15)); ctx.clip();
            ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
            ctx.drawImage(spectro.canvas, (f.audio.histHead + 1) % HIST, 0, HIST, NB, -w / 2, -h / 2, w, h);
            ctx.restore();
            ctx.strokeStyle = hsl(tile.hue, 0.7, 0.6, 0.4); ctx.lineWidth = 1; ctx.beginPath(); roundRect(ctx, -w / 2, -h / 2, w, h, Math.min(14, h * 0.15)); ctx.stroke();
        }

        function drawTimeline(ctx, f) {
            const pb = f.playback, gutter = clamp(W * 0.05, 12, 56);
            let left = gutter, right = W - gutter;
            const height = stageBottom - bottom, menu = f.stage.menu;
            if (menu && menu.y < stageBottom && menu.y + menu.h > bottom) {
                if (menu.x > W - menu.x - menu.w) right = Math.min(right, menu.x - 4);
                else left = Math.max(left, menu.x + menu.w + 4);
            }
            const width = right - left;
            if (width < 2 || height < 3) return;
            const sec = Math.max(0, Math.floor(pb.position)), duration = Math.floor(pb.duration);
            if (sec !== clock.second) {
                clock.second = sec; clock.elapsed = clockText(sec);
                measure.font = CLOCK_FONT; clock.width = measure.measureText(clock.elapsed).width;
            }
            if (duration !== clock.duration) {
                clock.duration = duration; clock.total = duration > 0 ? clockText(duration) : '';
            }
            const phase = (f.t - clock.since) % 18;
            const display = f.reduced ? Number(phase >= 10) : smoothstep(9.84, 10, phase) * (1 - smoothstep(17.84, 18, phase));
            const small = Math.min(15, height * 0.36, width * 0.08);
            const large = Math.min(96, height * 0.89, width * 0.70 * 64 / clock.width);
            const scale = lerp(small, large, display) / 64;
            const rail = stageBottom - Math.min(4, height * 0.08);
            const progress = clamp(pb.progress), accent = hsl(hue2, 0.72, 0.78);
            ctx.save();
            ctx.fillStyle = 'rgba(255,255,255,.26)'; ctx.fillRect(left, rail - 1, width, 2);
            if (pb.duration > 0) {
                ctx.fillStyle = accent; ctx.fillRect(left, rail - 1, width * progress, 2);
                const marker = Math.min(2, width / 2);
                ctx.beginPath(); ctx.arc(left + marker + (width - 2 * marker) * progress, rail, marker, 0, TAU); ctx.fill();
            }
            const baseline = rail - Math.min(9, height * 0.19);
            ctx.font = CLOCK_FONT; ctx.textBaseline = 'alphabetic';
            ctx.save(); ctx.translate(left, baseline); ctx.scale(scale, scale); ctx.textAlign = 'left';
            ctx.fillStyle = '#e2e8e8'; ctx.fillText(clock.elapsed, 0, 0);
            if (display > 0 && progress > 0) {
                // Fill up to the exact playhead fraction, including through the middle of a glyph.
                ctx.beginPath(); ctx.rect(0, -72, clock.width * progress, 88); ctx.clip();
                ctx.fillStyle = accent; ctx.globalAlpha = display; ctx.fillText(clock.elapsed, 0, 0);
            }
            ctx.restore();
            if (clock.total) {
                ctx.translate(right, baseline); ctx.scale(small / 64, small / 64);
                ctx.textAlign = 'right'; ctx.fillStyle = '#c9d2d3'; ctx.fillText(clock.total, 0, 0);
            }
            ctx.restore();
        }

        function drawMarquee(ctx, tile, f) {
            const text = tile.text;
            const h = tile.h, size = h * 0.62;
            ctx.fillStyle = tile.accent; ctx.fillRect(-tile.w / 2, -h / 2, tile.w, h);
            ctx.font = `800 ${size}px ${LOOKS[0].family}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = tile.ink;
            if (size !== tile.marqueeSize) {
                tile.marqueeSize = size;
                tile.marqueeWidth = ctx.measureText(text).width || 1;
            }
            const unit = tile.marqueeWidth, speed = 40 + f.audio.energy * 80 + (f.audio.bpm || 100) * 0.6;
            let x = -tile.w / 2 - ((f.t * speed) % unit);
            ctx.save(); ctx.beginPath(); ctx.rect(-tile.w / 2, -h / 2, tile.w, h); ctx.clip();
            for (let guard = 0; x < tile.w / 2 && guard < 12; guard++, x += unit) ctx.fillText(text, x, 0);
            ctx.restore();
        }

        function drawTile(ctx, tile, f) {
            const t = f.t, start = tile.t0 + tile.delay;
            if (t < start) return;
            const end = start + tile.life;
            const p = clamp((t - start) / tile.enterDur), q = t > end ? clamp((t - end) / tile.exitDur) : 0;
            fx.ox = 0; fx.oy = 0; fx.sx = 1; fx.sy = 1; fx.rot = 0; fx.alpha = 1; fx.reveal = 1; fx.letters = 1;
            enterFx(tile, p, fx);
            if (q > 0) exitFx(tile, q, fx);
            if (fx.alpha <= 0.003 || fx.reveal <= 0.003) return;
            const a = f.audio, calm = f.reduced ? 0 : 1;
            const pulse = 1 + tile.react * (a.pulse * 0.55 + a.beat * 0.45) * calm;
            const bob = calm * (Math.sin(t * 0.7 + tile.seed * 20) * tile.h * 0.012 + a.swing * tile.h * 0.004);
            const sway = calm * Math.sin(t * 0.45 + tile.seed * 9) * 0.012;
            ctx.save();
            ctx.translate(tile.cx + fx.ox, tile.cy + fx.oy + bob);
            ctx.rotate(tile.rot + fx.rot + sway);
            ctx.scale(fx.sx * pulse, fx.sy * pulse);
            tile.alpha = fx.alpha;
            ctx.globalAlpha = fx.alpha;
            if (fx.reveal < 1) {
                ctx.beginPath();
                if (tile.dir) ctx.rect(-tile.w, -tile.h / 2 - 2, tile.w * 2, tile.h * fx.reveal + 4);
                else ctx.rect(-tile.w / 2 - 4, -tile.h, (tile.w + 8) * fx.reveal, tile.h * 2);
                ctx.clip();
            }
            switch (tile.kind) {
                case 'text': drawText(ctx, tile, f, pulse, p); break;
                case 'art': drawArt(ctx, tile, f); break;
                case 'spectrum': drawSpectrum(ctx, tile, f); break;
                case 'scope': drawScope(ctx, tile, f); break;
                case 'ring': drawRing(ctx, tile, f); break;
                case 'spectrogram': drawSpectrogram(ctx, tile, f); break;
                case 'marquee': drawMarquee(ctx, tile, f); break;
            }
            ctx.restore();
        }

        /* ---------------- backdrop ---------------- */
        function setPalette(f) {
            const pal = f.track.palette, key = pal.hue + ':' + pal.hue2 + ':' + pal.sat.toFixed(2);
            if (key === paletteKey) return;
            paletteKey = key;
            spectro.count = -1;
            // Spectrogram colour ramp: near-black -> hue -> hue2 -> white.
            for (let i = 0; i < 64; i++) {
                const v = i / 63, h = lerp(pal.hue, pal.hue2, smoothstep(0.3, 0.9, v)), l = 0.04 + v * 0.7, s = 0.85;
                const c = hslToRgb(h, s, v > 0.92 ? 0.9 : l);
                lut[i] = (255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0];
            }
        }
        function hslToRgb(h, s, l) {
            h = ((h % 360) + 360) % 360 / 360;
            const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
            const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < .5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
            return [Math.round(f(h + 1 / 3) * 255), Math.round(f(h) * 255), Math.round(f(h - 1 / 3) * 255)];
        }
        function angleLerp(a, b, k) { const d = ((b - a + 540) % 360) - 180; return a + d * k; }

        function drawBackdrop(ctx, f) {
            const a = f.audio, pal = f.track.palette, t = f.t;
            hue = angleLerp(hue, pal.hue, 1 - Math.exp(-0.9 * f.dt)); hue2 = angleLerp(hue2, pal.hue2, 1 - Math.exp(-0.9 * f.dt));
            const key = Math.round(hue * 2);
            if (key !== bgKey) { bgKey = key; bgCss = hsl(hue, 0.35, 0.055); }
            const calm = f.reduced ? 0.25 : 1;
            if (skyFrame.width !== ctx.canvas.width || skyFrame.height !== ctx.canvas.height) {
                skyFrame.width = ctx.canvas.width; skyFrame.height = ctx.canvas.height; nextSkyAt = 0;
            }
            if (t >= nextSkyAt) {
                nextSkyAt = t + 1 / 15;
                drawSky(f, calm);
                skyFrameCtx.drawImage(sky, 0, 0, skyFrame.width, skyFrame.height);
            }
            ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
            ctx.drawImage(skyFrame, 0, 0, W, H);
            // Particles: stateless (position is a pure function of time), one path.
            const count = Math.round(56 * f.quality);
            ctx.fillStyle = hsl(hue2, 0.5, 0.85, 0.35); ctx.beginPath();
            for (let i = 0; i < count; i++) {
                const rx = sprites[i * 4], ry = sprites[i * 4 + 1], rs = sprites[i * 4 + 2];
                const x = ((rx + Math.sin(t * 0.1 + rs * 9) * 0.02) % 1) * W;
                const y = H - (((ry + t * calm * (0.01 + rs * 0.03)) % 1) * (H + 20)) + 10;
                const s = 1 + rs * 2.5 * (1 + a.treble * 1.5);
                ctx.rect(x, y, s, s);
            }
            ctx.fill();
            if (!remote) drawFootSpectrum(ctx, a);
            if (a.beat > 0.02 && !f.reduced) { ctx.fillStyle = `rgba(255,255,255,${a.beat * 0.035})`; ctx.fillRect(0, 0, W, H); }
        }

        function drawSky(f, calm) {
            const ctx = skyCtx, a = f.audio, t = f.t, m = Math.max(W, H);
            ctx.setTransform(sky.width / W, 0, 0, sky.height / H, 0, 0);
            ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = bgCss; ctx.fillRect(0, 0, W, H);
            ctx.globalCompositeOperation = 'lighter';
            const blobs = f.quality > 0.7 ? 3 : f.quality > 0.45 ? 2 : 1;
            for (let i = 0; i < blobs; i++) {
                const ph = t * (0.05 + i * 0.03) * calm + i * 2.1;
                const x = W * (0.5 + 0.38 * Math.sin(ph * 1.3 + i)), y = H * (0.5 + 0.34 * Math.cos(ph * 0.9 + i * 1.7));
                const r = m * (0.42 + 0.1 * i + (i === 0 ? a.bass : i === 1 ? a.mid : a.treble) * 0.22);
                const g = ctx.createRadialGradient(x, y, 0, x, y, r);
                const h = i === 1 ? hue2 : hue + i * 30;
                g.addColorStop(0, hsl(h, 0.85, 0.5, 0.2 + a.energy * 0.12)); g.addColorStop(1, hsl(h, 0.85, 0.5, 0));
                ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
            }
        }

        function drawFootSpectrum(ctx, a) {
            const bw = W / NB, base = bottom, max = (bottom - top) * 0.22;
            ctx.fillStyle = hsl(hue, 0.7, 0.55, 0.16); ctx.beginPath();
            for (let i = 0; i < NB; i++) { const v = a.bands[i] * max; ctx.rect(i * bw + 1, base - v, bw - 2, v); }
            ctx.fill();
            ctx.fillStyle = hsl(hue2, 0.7, 0.7, 0.35); ctx.beginPath();
            for (let i = 0; i < NB; i++) ctx.rect(i * bw + 1, base - a.peaks[i] * max - 2, bw - 2, 2);
            ctx.fill();
        }

        function drawRings(ctx, f) {
            for (const ring of rings) {
                if (ring.t0 < 0) continue;
                const age = (f.t - ring.t0) / 1.1;
                if (age >= 1) { ring.t0 = -1; continue; }
                ctx.globalAlpha = (1 - age) * (1 - age) * 0.5; ctx.strokeStyle = hsl(ring.hue, 0.8, 0.7); ctx.lineWidth = 1 + (1 - age) * 5;
                ctx.beginPath(); ctx.arc(ring.x, ring.y, easeOut(age) * ring.max, 0, TAU); ctx.stroke();
            }
            ctx.globalAlpha = 1;
        }

        /* ---------------- scene interface ---------------- */
        for (let i = 0; i < 64; i++) { sprites[i * 4] = Math.random(); sprites[i * 4 + 1] = Math.random(); sprites[i * 4 + 2] = Math.random(); }

        function direct(f) {
            const ly = f.lyrics, a = f.audio;
            if (remote !== f.playback.remote) {
                remote = f.playback.remote;
                if (remote) for (let i = tiles.length - 1; i >= 0; i--) if (AUDIO_METERS.has(tiles[i].kind)) removeTile(i);
                resetAmbient(f);
            }
            // The playhead owns lyric lifetime, even across a pause or a long instrumental gap.
            if (ly.index !== lastIndex || ly.lines !== lastLines) {
                const natural = ly.lines === lastLines && ly.index === lastIndex + 1 && lastIndex >= 0;
                for (const tile of tiles) if (tile.z === 1) forceExit(f, tile, 0);
                lastIndex = ly.index; lastLines = ly.lines;
                if (ly.line) spawnLine(f, ly.line, natural);
            }
            // Ambient widgets on the beat grid.
            if (a.beatIndex !== lastBeatIndex) {
                lastBeatIndex = a.beatIndex;
                let ambient = 0, hasCover = false;
                for (const tile of tiles) {
                    if (tile.widget) ambient++;
                    if (tile.widget === 'art') hasCover = true;
                }
                const limit = Math.round((ly.has ? 3 : 6) + f.quality * (ly.has ? 2 : 3));
                if (f.track.art && !hasCover && f.t >= nextCoverAt && spawnAmbient(f, 'art')) {
                    ambient++; hasCover = true;
                }
                // Keep one ambient slot for the next appearance of the cover.
                const room = limit - (f.track.art && !hasCover ? 1 : 0);
                if (a.beatIndex >= nextAmbientBeat && ambient < room) {
                    for (let tries = 0; tries < 3; tries++) if (spawnAmbient(f, nextAmbient(f))) break;
                    nextAmbientBeat = a.beatIndex + (bootLeft > 0 ? (bootLeft--, 2) : (ly.has ? 6 : 3) + ((f.rand() * 4) | 0));
                }
            }
            // Strong onsets throw a shockwave now and then.
            if (a.onset && a.beat > 0.9 && f.t - lastRing > 2.2 && f.rand() < 0.3 && f.playback.playing) addRing(f, f.rand() * W, f.rand() * H, hue + (f.rand() - 0.5) * 80);
        }

        return {
            resize(w, h, dpr, f) { relayout(w, h, f); },
            onTrack(f) {
                // The engine also notifies us when the same track's artwork finishes loading.
                if (trackKey === f.track.key) return;
                trackKey = f.track.key; nextCoverAt = 0; clock.since = f.t;
                for (const tile of tiles) forceExit(f, tile, 0.05 + f.rand() * 0.2);
                lastIndex = -2; resetAmbient(f); lookBag = [];
            },
            frame(ctx, f) {
                setPalette(f);
                if (!W) relayout(f.w, f.h, f);
                direct(f);
                // Camera: breathing zoom on the beat, almost imperceptible drift.
                ctx.save();
                drawBackdrop(ctx, f);
                // Clip before camera motion so sliding or rotating tiles cannot cross controls.
                ctx.beginPath(); ctx.rect(0, top, W, bottom - top); ctx.clip();
                const menu = f.stage.menu;
                if (menu) {
                    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(menu.x, menu.y, menu.w, menu.h); ctx.clip('evenodd');
                }
                if (!f.reduced) {
                    const z = 1 + 0.008 * f.audio.pulse * (0.4 + f.audio.bass);
                    ctx.translate(W / 2, H / 2); ctx.rotate(Math.sin(f.t * 0.13) * 0.003); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2);
                }
                for (let pass = 0; pass < 2; pass++) for (let i = 0; i < tiles.length; i++) { const tile = tiles[i]; if ((tile.z | 0) === pass) drawTile(ctx, tile, f); }
                drawRings(ctx, f);
                ctx.restore();
                drawTimeline(ctx, f);
                for (let i = tiles.length - 1; i >= 0; i--) {
                    const tile = tiles[i];
                    if (f.t > tile.t0 + tile.delay + tile.life + tile.exitDur + 0.05) {
                        removeTile(i);
                    }
                }
            },
            stats() { return `${tiles.length} tiles  grid ${cols}x${rows}`; },
            dispose() { tiles.length = 0; pool.length = 0; },
        };
    },
});
})();
