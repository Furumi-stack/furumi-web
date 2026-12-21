/*
 * Furumi visualization platform (web).
 *
 * Boundary: the platform owns audio capture, analysis, timing, canvas sizing,
 * frame pacing, adaptive quality and track/lyrics bookkeeping. A visualization
 * owns everything it draws. It receives one reusable `Frame` object per tick
 * (no per-frame allocation) and a 2D canvas context by default. WebGL scenes
 * create their own renderer and expose its context as scene.gl.
 *
 *   FurumiViz.register({ id, name:{en,ru}, create(env) -> scene })
 *   scene = { resize(w,h,dpr,f), onTrack(f)?, frame(ctx,f), dispose()? }
 *
 * Frame (all numbers are normalised unless stated otherwise):
 *   f.t, f.dt, f.n            clock in seconds, delta, frame counter
 *   f.w, f.h, f.dpr           CSS pixel size of the canvas and device ratio
 *   f.quality                 0.35..1, lowered automatically on slow devices
 *   f.reduced                 prefers-reduced-motion
 *   f.rand()                  deterministic RNG seeded per track
 *   f.audio.*                 see AudioTap below
 *   f.track                   { key,title,artist,release,duration,art,palette }
 *   f.playback                { position, duration, progress, playing, remote }
 *   f.lyrics                  { has,lines,index,line,prev,next,start,end,
 *                               progress,changed }
 */
(() => {
'use strict';
if (window.FurumiViz) return;

const NB = 31;                 // log-spaced analysis bands, 40 Hz .. 16 kHz
const HIST = 96;               // spectrogram history frames
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOut = t => 1 - (1 - t) * (1 - t) * (1 - t);
const easeInOut = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOutBack = t => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const easeOutBounce = t => {
    const n = 7.5625, d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375;
    return n * (t -= 2.625 / d) * t + .984375;
};
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}
const hsl = (h, s, l, a = 1) => `hsla(${Math.round(((h % 360) + 360) % 360)},${Math.round(s * 100)}%,${Math.round(l * 100)}%,${a})`;
const util = { NB, HIST, clamp, lerp, damp, smoothstep, easeOut, easeInOut, easeOutBack, easeOutBounce, mulberry32, hash, hsl };

/* ------------------------------------------------------------------ */
/* Audio tap: Web Audio analyser + feature extraction                  */
/* ------------------------------------------------------------------ */
function audioFrame() {
    return {
        live: false, rms: 0, peak: 0, level: 0, energy: 0,
        bass: 0, lowMid: 0, mid: 0, highMid: 0, treble: 0, centroid: 0.5,
        bands: new Float32Array(NB), peaks: new Float32Array(NB), peakAge: new Float32Array(NB),
        spectrum: new Float32Array(256), wave: new Float32Array(256),
        hist: new Float32Array(HIST * NB), histHead: 0, histCount: 0,
        flux: 0, beat: 0, onset: false, pulse: 0, phase: 0, beatIndex: 0, bpm: 0, period: 0.5, confidence: 0,
        bar: 0, swing: 0,
    };
}

class AudioTap {
    constructor(element, outputFor) {
        this.element = element;
        this.outputFor = outputFor;
        this.analyser = null;
        this.live = false;
        this.failed = false;
        this.freq = new Uint8Array(1024);
        this.time = new Float32Array(2048);
        this.rawBands = new Float32Array(NB);
        this.edges = null;
        this.edgeRate = 0;
        this.fluxRing = new Float32Array(48);
        this.fluxAt = 0;
        this.onsets = new Float64Array(24);
        this.onsetN = 0;
        this.lastOnset = -9;
        this.lastEstimate = 0;
        this.ref = 0.5;               // adaptive gain reference
        this.waveRef = 0.2;
        this.clock = 0;
        this.sampleSlot = -1; this.lastSampleAt = 0;
        this.audio = audioFrame();
        this.phase = 0;
        this.period = 0.5;
    }

    /* Must run inside a user gesture on iOS so the context may start. */
    start() {
        if (!this.element || !this.outputFor) return false;
        if (this.analyser || this.failed) { this.resume(); return this.live; }
        try {
            const graph = this.outputFor(this.element);
            if (!graph) return false;
            this.graph = graph;
            const analyser = graph.ctx.createAnalyser();
            analyser.fftSize = 2048;
            analyser.smoothingTimeConstant = 0;
            analyser.minDecibels = -92;
            analyser.maxDecibels = -18;
            graph.source.connect(analyser);
            this.analyser = analyser;
            this.sampleSlot = -1;
            this.edges = null;
            this.live = true;
            this.resume();
        } catch (error) {
            this.failed = true;
            this.live = false;
        }
        return this.live;
    }
    resume() { const ctx = this.graph?.ctx; if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); }
    stop() {
        if (this.analyser) { try { this.graph.source.disconnect(this.analyser); } catch { /* already detached */ } }
        this.analyser = null;
        this.live = false;
    }

    buildEdges(rate) {
        const bins = this.freq.length, nyquist = rate / 2, top = Math.min(16000, nyquist * 0.98);
        this.edges = new Uint16Array(NB + 1);
        for (let i = 0; i <= NB; i++) {
            const hz = 40 * Math.pow(top / 40, i / NB);
            this.edges[i] = Math.min(bins - 1, Math.max(1, Math.round(hz / nyquist * bins)));
        }
        this.edgeRate = rate;
    }

    update(dt, playing) {
        const a = this.audio;
        this.clock += dt;
        const slot = Math.floor(this.clock * 30 + 1e-6), sampled = slot !== this.sampleSlot;
        if (sampled) {
            const elapsed = this.clock - this.lastSampleAt;
            this.sampleSlot = slot; this.lastSampleAt = this.clock;
            if (this.live && this.analyser) this.analyse(elapsed, playing); else this.synthesize(elapsed, playing);
        }
        a.live = this.live;
        this.smooth(dt);
        this.track(dt, sampled);
        if (sampled) {
            a.histHead = (a.histHead + 1) % HIST;
            a.hist.set(a.bands, a.histHead * NB);
            a.histCount++;
        }
        return a;
    }

    analyse(dt, playing) {
        const a = this.audio, an = this.analyser, rate = an.context.sampleRate;
        if (!this.edges || this.edgeRate !== rate) this.buildEdges(rate);
        an.getByteFrequencyData(this.freq);
        an.getFloatTimeDomainData(this.time);
        const fb = this.freq, raw = this.rawBands, e = this.edges;
        let top = 0;
        for (let i = 0; i < NB; i++) {
            let sum = 0, max = 0;
            const lo = e[i], hi = Math.max(e[i + 1], lo + 1);
            for (let k = lo; k < hi; k++) { const v = fb[k]; sum += v; if (v > max) max = v; }
            const value = (sum / (hi - lo) * 0.5 + max * 0.5) / 255;
            raw[i] = value;
            if (value > top) top = value;
        }
        // Adaptive gain: element volume and quiet masters must not flatten the show.
        this.ref = top > this.ref ? lerp(this.ref, top, 0.5) : damp(this.ref, Math.max(top, 0.3), 0.18, dt);
        const gain = 1 / clamp(this.ref, 0.3, 1);
        for (let i = 0; i < NB; i++) raw[i] = clamp(raw[i] * gain);
        // Linear-frequency spectrum (first 256 bins ≈ 0..5.5 kHz at 44.1k) for fine detail.
        const spec = a.spectrum;
        for (let i = 0; i < 256; i++) spec[i] = clamp(fb[i] / 255 * gain);
        // Triggered oscilloscope window.
        const td = this.time;
        let rms = 0, peak = 0;
        for (let i = 0; i < 2048; i += 2) { const v = td[i]; rms += v * v; const m = v < 0 ? -v : v; if (m > peak) peak = m; }
        rms = Math.sqrt(rms / 1024);
        let start = 0;
        for (let i = 1; i < 768; i++) if (td[i - 1] < 0 && td[i] >= 0) { start = i; break; }
        this.waveRef = peak > this.waveRef ? peak : damp(this.waveRef, Math.max(peak, 0.08), 1.5, dt);
        const wg = 1 / Math.max(0.08, this.waveRef), w = a.wave;
        for (let i = 0; i < 256; i++) w[i] = clamp(td[start + i * 2] * wg, -1, 1);
        a.rms = rms; a.peak = peak;
        this.flux = 0;
        for (let i = 0; i < NB; i++) {
            const previous = a.bands[i], d = raw[i] - previous;
            if (d > 0) this.flux += d * (i < 10 ? 1.4 : 0.8);
        }
    }

    /* No analyser (denied, iOS quirk, not started yet): keep the scene alive. */
    synthesize(dt, playing) {
        const a = this.audio, raw = this.rawBands, t = this.clock, drive = playing ? 1 : 0.12;
        const kick = Math.exp(-((t * 1.8) % 1) * 6);
        for (let i = 0; i < NB; i++) {
            const x = i / NB;
            raw[i] = clamp((0.34 + 0.22 * Math.sin(t * 1.3 + i * 0.55) + 0.16 * Math.sin(t * 2.9 - i * 0.31)) * (1 - x * 0.55) * drive
                + (i < 8 ? kick * 0.45 * drive : 0));
        }
        a.rms = 0.1 * drive; a.peak = 0.3 * drive;
        const w = a.wave;
        for (let i = 0; i < 256; i++) w[i] = Math.sin(i * 0.19 + t * 7) * 0.5 * drive + Math.sin(i * 0.071 - t * 3) * 0.3 * drive;
        for (let i = 0; i < 256; i++) a.spectrum[i] = raw[Math.min(NB - 1, (i / 256 * NB * 1.3) | 0)] * 0.9;
        this.flux = kick > 0.8 && playing ? 3 : 0;
    }

    smooth(dt) {
        const a = this.audio, raw = this.rawBands, bands = a.bands, peaks = a.peaks, age = a.peakAge;
        const attack = 1 - Math.exp(-38 * dt), release = 1 - Math.exp(-7.5 * dt);
        let bass = 0, lowMid = 0, mid = 0, highMid = 0, treble = 0, total = 0, weighted = 0;
        for (let i = 0; i < NB; i++) {
            const target = raw[i], current = bands[i];
            const value = lerp(current, target, target > current ? attack : release);
            bands[i] = value;
            if (value >= peaks[i]) { peaks[i] = value; age[i] = 0; }
            else { age[i] += dt; if (age[i] > 0.35) peaks[i] = Math.max(value, peaks[i] - dt * 0.9); }
            if (i < 8) bass += value; else if (i < 14) lowMid += value; else if (i < 21) mid += value; else if (i < 27) highMid += value; else treble += value;
            total += value; weighted += value * i;
        }
        a.bass = bass / 8; a.lowMid = lowMid / 6; a.mid = mid / 7; a.highMid = highMid / 6; a.treble = treble / 4;
        a.energy = total / NB;
        a.centroid = total > 0.01 ? weighted / total / (NB - 1) : a.centroid;
        a.level = damp(a.level, a.rms, a.rms > a.level ? 25 : 4, dt);
    }

    /* Onset detection (adaptive spectral flux), tempo estimate and beat-phase tracker. */
    detectOnset() {
        const a = this.audio, ring = this.fluxRing;
        ring[this.fluxAt] = this.flux; this.fluxAt = (this.fluxAt + 1) % ring.length;
        let mean = 0; for (let i = 0; i < ring.length; i++) mean += ring[i];
        mean /= ring.length;
        let variance = 0; for (let i = 0; i < ring.length; i++) { const d = ring[i] - mean; variance += d * d; }
        const threshold = mean + 1.35 * Math.sqrt(variance / ring.length) + 0.15;
        a.flux = this.flux;
        if (this.flux > threshold && this.clock - this.lastOnset > 0.17 && a.energy > 0.04) {
            a.onset = true;
            this.lastOnset = this.clock;
            this.onsets[this.onsetN % this.onsets.length] = this.clock; this.onsetN++;
            a.beat = 1;
            // Phase-locked loop nudge toward the nearest beat.
            const error = this.phase - Math.round(this.phase);
            if (a.confidence > 0.12) this.phase -= error * 0.16;
        }
    }

    track(dt, sampled) {
        const a = this.audio;
        a.onset = false;
        if (sampled) this.detectOnset();
        a.beat = Math.max(0, a.beat - dt * 3.2);
        if (this.clock - this.lastEstimate > 0.4) { this.lastEstimate = this.clock; this.estimateTempo(); }
        const before = Math.floor(this.phase);
        this.phase += dt / this.period;
        if (Math.floor(this.phase) !== before) a.beatIndex++;
        const frac = this.phase - Math.floor(this.phase);
        a.phase = frac;
        a.pulse = Math.exp(-frac * 4.2);
        a.swing = Math.sin(this.phase * Math.PI * 2);
        a.bar = ((a.beatIndex % 4) + frac) / 4;
        a.period = this.period;
        a.bpm = a.confidence > 0.1 ? 60 / this.period : 0;
    }
    estimateTempo() {
        const n = Math.min(this.onsetN, this.onsets.length), a = this.audio;
        if (n < 6) { a.confidence = damp(a.confidence, 0, 1, 0.4); return; }
        const list = [];
        for (let i = 0; i < n; i++) list.push(this.onsets[(this.onsetN - 1 - i + this.onsets.length * 2) % this.onsets.length]);
        list.sort((x, y) => x - y);
        const bins = new Float32Array(90);                      // 0.25 .. 1.15 s in 10 ms steps
        let total = 0;
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
            const d = list[j] - list[i];
            for (let k = 1; k <= 4; k++) {
                const period = d / k, bin = Math.round((period - 0.25) * 100);
                if (bin < 1 || bin > 88) continue;
                const w = 1 / k;
                bins[bin - 1] += w * 0.5; bins[bin] += w; bins[bin + 1] += w * 0.5; total += w * 2;
            }
        }
        let best = 0, at = -1;
        for (let i = 0; i < bins.length; i++) if (bins[i] > best) { best = bins[i]; at = i; }
        if (at < 0 || total <= 0) return;
        let period = 0.25 + at / 100;
        while (period > 0.72) period /= 2;
        while (period < 0.33) period *= 2;
        a.confidence = clamp(best / total * 2.2);
        if (a.confidence > 0.1) this.period = lerp(this.period, period, 0.35);
    }
}

/* ------------------------------------------------------------------ */
/* Album art palette                                                   */
/* ------------------------------------------------------------------ */
function derivePalette(image, key) {
    let hue = hash(key || 'furumi') % 360, sat = 0.68, light = 0.5, hue2 = (hue + 150) % 360, dark = false;
    if (image && image.naturalWidth) {
        try {
            const c = document.createElement('canvas'); c.width = c.height = 24;
            const g = c.getContext('2d', { willReadFrequently: true });
            g.drawImage(image, 0, 0, 24, 24);
            const px = g.getImageData(0, 0, 24, 24).data, hist = new Float32Array(36);
            let lum = 0, satSum = 0, weightSum = 0;
            for (let i = 0; i < px.length; i += 4) {
                const r = px[i] / 255, gg = px[i + 1] / 255, b = px[i + 2] / 255;
                const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), d = mx - mn, l = (mx + mn) / 2;
                lum += l;
                if (d < 0.08) continue;
                const s = d / (1 - Math.abs(2 * l - 1) + 1e-6);
                let h = mx === r ? ((gg - b) / d) % 6 : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
                h = ((h * 60) + 360) % 360;
                const w = s * (1 - Math.abs(2 * l - 1));
                hist[Math.floor(h / 10) % 36] += w; satSum += s * w; weightSum += w;
            }
            lum /= px.length / 4;
            if (weightSum > 0.5) {
                let best = 0; for (let i = 1; i < 36; i++) if (hist[i] > hist[best]) best = i;
                hue = best * 10 + 5;
                let second = -1, secondValue = 0;
                for (let i = 0; i < 36; i++) {
                    const gap = Math.min(Math.abs(i - best), 36 - Math.abs(i - best));
                    if (gap >= 5 && hist[i] > secondValue) { secondValue = hist[i]; second = i; }
                }
                hue2 = second >= 0 && secondValue > hist[best] * 0.2 ? second * 10 + 5 : (hue + 150) % 360;
                sat = clamp(satSum / weightSum, 0.45, 0.9);
            }
            light = lum; dark = lum < 0.3;
        } catch { /* a tainted or undecodable cover keeps the hashed palette */ }
    }
    return { hue, hue2, sat, light, dark };
}

/* ------------------------------------------------------------------ */
/* Runner                                                              */
/* ------------------------------------------------------------------ */
const scenes = new Map();

function createFrame() {
    return {
        t: 0, dt: 0, n: 0, w: 0, h: 0, dpr: 1, quality: 1, reduced: false, debug: false,
        rand: Math.random,
        stage: { top: 0, bottom: 0, menu: null },
        audio: null,
        track: { key: '', title: '', artist: '', release: '', duration: 0, art: null, palette: { hue: 200, hue2: 340, sat: .7, light: .5, dark: false } },
        playback: { position: 0, duration: 0, progress: 0, playing: false, remote: false },
        lyrics: { has: false, lines: null, index: -1, line: null, prev: null, next: null, start: 0, end: 0, progress: 0, changed: false },
    };
}

function lineIndex(lines, ms) {
    let low = 0, high = lines.length;
    while (low < high) { const mid = (low + high) >>> 1; if (lines[mid].ms <= ms) low = mid + 1; else high = mid; }
    return low - 1;
}

class Runner {
    constructor(canvas, element, source, controls = {}, outputFor) {
        this.canvas = canvas;
        this.doc = canvas.ownerDocument;
        this.host = this.doc.defaultView;
        this.controls = controls;
        this.source = source;
        this.tap = new AudioTap(element, outputFor);
        this.f = createFrame();
        this.f.audio = this.tap.audio;
        this.ctx = null;
        this.scene = null; this.sceneId = '';
        this.raf = 0; this.last = 0; this.running = false;
        this.pos = 0; this.lyricsRef = null; this.trackKey = null; this.ema = 1 / 60; this.slow = 0; this.fast = 0;
        this.cap = 1; this.cssW = 0; this.cssH = 0; this.pendingResize = true;
        this.reducedQuery = this.host.matchMedia('(prefers-reduced-motion: reduce)');
        this.f.debug = /[?&]vizdebug/.test(this.host.location.search) || localStorage.getItem('furumi.viz.debug') === '1';
        this.resizeObserver = new this.host.ResizeObserver(() => { this.pendingResize = true; });
        this.resizeObserver.observe(canvas);
        for (const control of Object.values(controls)) if (control) this.resizeObserver.observe(control);
        this.onVisibility = () => { if (this.doc.hidden) this.halt(); else if (this.wanted) this.begin(); };
        this.doc.addEventListener('visibilitychange', this.onVisibility);
        this.loop = this.loop.bind(this);
        this.hud = null;
    }
    setScene(id) {
        if (id === this.sceneId && this.scene) return;
        this.scene?.dispose?.();
        const def = scenes.get(id);
        this.sceneId = id;
        this.scene = def ? def.create({ canvas: this.canvas, util, tap: this.tap }) : null;
        this.ctx = this.scene?.gl || this.canvas.getContext('2d', { alpha: false, desynchronized: true });
        if (!this.ctx) throw Error('Visualization context unavailable');
        if (this.f.debug && this.scene?.gl && !this.hud) {
            const overlay = this.doc.createElement('canvas');
            overlay.width = 274; overlay.height = 96;
            overlay.style.cssText = 'position:absolute;left:0;pointer-events:none';
            this.canvas.after(overlay);
            this.hud = overlay.getContext('2d');
        }
        this.pendingResize = true; this.sizeNow(true);
        this.trackKey = null;                       // re-announce the track to the new scene
    }
    arm() { if (!this.source()?.remote) this.tap.start(); }
    start(id, failed) {
        this.failed = failed;
        this.arm();
        this.setScene(id);
        this.wanted = true;
        this.begin();
    }
    begin() { if (this.running || this.doc.hidden) return; this.running = true; this.last = this.host.performance.now(); this.raf = this.host.requestAnimationFrame(this.loop); }
    halt() { this.running = false; this.host.cancelAnimationFrame(this.raf); }
    stop() { this.wanted = false; this.halt(); this.tap.stop(); }
    destroy() {
        this.stop();
        this.scene?.dispose?.(); this.scene = null;
        this.hud?.canvas.remove(); this.hud = null;
        this.resizeObserver.disconnect();
        this.doc.removeEventListener('visibilitychange', this.onVisibility);
        this.cancelCover();
    }

    cancelCover() {
        if (!this.coverRequest) return;
        this.coverRequest.onload = this.coverRequest.onerror = null;
        this.coverRequest.removeAttribute('src'); this.coverRequest = null;
    }

    sizeNow(force) {
        const f = this.f, rect = this.canvas.getBoundingClientRect();
        const w = Math.max(1, Math.round(rect.width)), h = Math.max(1, Math.round(rect.height));
        const coarse = this.host.matchMedia('(pointer: coarse)').matches;
        // Fill-rate is the mobile bottleneck; ease the backing store down as quality drops.
        const dpr = Math.min(this.host.devicePixelRatio || 1, coarse ? 2 : 2.5) * (f.quality < 0.55 ? 0.6 : f.quality < 0.8 ? 0.8 : 1);
        // A 3D scene can render below CSS resolution on large/slow displays.
        const d = this.scene?.gl
            ? Math.min(dpr, Math.sqrt((coarse ? 950000 : 1800000) / (w * h))) * Math.sqrt(f.quality)
            : Math.max(1, Math.round(dpr * 4) / 4);
        const {header, footer, menu} = this.controls;
        const top = Math.min(h, (header?.offsetHeight || 0) + 10);
        const bottom = Math.max(top, h - (footer?.offsetHeight || 0) - 10);
        const popup = menu?.getBoundingClientRect();
        // Include the few pixels travelled by the menu's opening animation.
        f.stage.menu = popup?.height ? { x: popup.left - rect.left - 10, y: popup.top - rect.top - 10,
            w: popup.width + 20, h: popup.height + 20 } : null;
        this.pendingResize = false;
        const resized = force || w !== this.cssW || h !== this.cssH || d !== f.dpr;
        if (!resized && top === f.stage.top && bottom === f.stage.bottom) return;
        f.stage.top = top; f.stage.bottom = bottom;
        if (this.hud) this.hud.canvas.style.top = top + 'px';
        this.cssW = w; this.cssH = h; f.w = w; f.h = h; f.dpr = d;
        if (resized) {
            this.canvas.width = Math.max(1, Math.round(w * d)); this.canvas.height = Math.max(1, Math.round(h * d));
        }
        this.scene?.resize?.(w, h, d, f);
    }

    loop(now) {
        if (!this.running) return;
        this.raf = this.host.requestAnimationFrame(this.loop);
        const f = this.f, minGap = f.reduced || f.quality < 0.5 ? 32 : 14.5;
        const gap = now - this.last;
        if (gap < minGap) return;                    // 60 fps cap (30 when degraded) even on 120 Hz displays
        const dt = Math.min(gap / 1000, 0.1);
        this.last = now;
        this.adapt(dt);
        if (this.pendingResize) this.sizeNow(false);
        f.reduced = this.reducedQuery.matches;
        this.gather(dt);
        const started = performance.now();
        const ctx = this.ctx;
        try {
            if (!this.scene?.gl) ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
            this.scene?.frame(ctx, f);
        } catch (error) {
            this.stop();
            if (this.failed) this.failed(error);
            else console.error('visualization failed', error);
            return;
        }
        if (!f.n && !f.reduced) this.canvas.animate?.([{opacity:0}, {opacity:1}], 150);
        this.cost = this.cost ? this.cost * 0.9 + (performance.now() - started) * 0.1 : performance.now() - started;
        if (f.debug && (this.hud || !this.scene?.gl)) this.drawHud(this.hud || ctx);
        f.n++;
    }

    adapt(dt) {
        const f = this.f;
        this.ema = lerp(this.ema, dt, 0.08);
        if (f.n < 20) return;
        // A deliberate 30 fps cap must not count as dropped frames or block recovery.
        const capped = f.reduced || f.quality < 0.5;
        if (this.ema > 1 / (capped ? 24 : 40)) { this.slow += dt; this.fast = 0; }
        else if (this.ema < 1 / (capped ? 27 : 52)) { this.fast += dt; this.slow = 0; }
        else { this.slow = this.fast = 0; }
        if (this.slow > 1.2) { f.quality = Math.max(0.35, f.quality - 0.15); this.slow = 0; this.pendingResize = true; }
        else if (this.fast > 6 && f.quality < 1) { f.quality = Math.min(1, f.quality + 0.1); this.fast = 0; this.pendingResize = true; }
    }

    gather(dt) {
        const f = this.f, s = this.source() || {};
        f.t += dt; f.dt = dt;
        const pb = f.playback, playing = !!s.playing, remote = !!s.remote;
        if (pb.remote !== remote) {
            if (remote) this.tap.stop();
            else this.tap.start();
        }
        const reported = Number(s.position || 0);
        if (remote || pb.remote || !playing) {
            // The controller already interpolates snapshots and applies pauses and seeks.
            this.pos = reported;
        } else {
            this.pos += dt;
            const error = reported - this.pos;
            if (Math.abs(error) > 0.45) this.pos = reported; else this.pos += error * Math.min(1, dt * 5);
        }
        pb.remote = remote;
        pb.position = this.pos; pb.playing = playing; pb.duration = Number(s.duration || 0);
        pb.progress = pb.duration > 0 ? clamp(this.pos / pb.duration) : 0;
        if (remote) {
            const a = this.decorativeAudio ||= audioFrame();
            // Keep widget scheduling monotonic across seeks; visible motion follows the playhead.
            a.beatIndex = Math.floor(f.t / a.period);
            a.phase = (this.pos / a.period) % 1;
            a.pulse = playing ? (1 + Math.cos(a.phase * 2 * Math.PI)) * 0.24 : 0;
            a.swing = playing ? Math.sin(a.phase * 2 * Math.PI) : 0;
            f.audio = a;
        } else f.audio = this.tap.update(dt, playing);

        const track = s.track || {}, key = String(track.key || '');
        if (key !== this.trackKey) {
            this.cancelCover();
            this.trackKey = key;
            const t = f.track;
            t.key = key; t.title = track.title || ''; t.artist = track.artist || ''; t.release = track.release || '';
            t.duration = pb.duration; t.art = null;
            t.palette = derivePalette(null, key + t.title);
            f.rand = mulberry32(hash(key + '|' + t.title));
            if (track.cover) {
                const image = this.coverRequest = new this.host.Image();
                image.decoding = 'async';
                image.onload = () => {
                    image.onload = image.onerror = null; this.coverRequest = null;
                    if (this.trackKey !== key) return;
                    t.art = image; t.palette = derivePalette(image, key);
                    this.scene?.onTrack?.(f);
                };
                image.onerror = () => { image.onload = image.onerror = null; this.coverRequest = null; };
                image.src = track.cover;
            }
            this.scene?.onTrack?.(f);
        }
        f.track.duration = pb.duration;

        const ly = f.lyrics, lines = s.lyrics?.length ? s.lyrics : null;
        if (lines !== this.lyricsRef) { this.lyricsRef = lines; ly.index = -2; }
        ly.has = !!lines; ly.lines = lines; ly.changed = false;
        if (lines) {
            const index = lineIndex(lines, this.pos * 1000);
            if (index !== ly.index) {
                ly.index = index; ly.changed = true;
                ly.line = index >= 0 ? lines[index] : null;
                ly.prev = index > 0 ? lines[index - 1] : null;
                ly.next = index + 1 < lines.length ? lines[index + 1] : null;
            }
            ly.start = ly.line ? ly.line.ms / 1000 : 0;
            ly.end = ly.next ? ly.next.ms / 1000 : Math.min(pb.duration || ly.start + 5, ly.start + 6);
            ly.progress = ly.line ? clamp((this.pos - ly.start) / Math.max(0.2, ly.end - ly.start)) : 0;
        } else { ly.index = -1; ly.line = ly.prev = ly.next = null; ly.start = ly.end = ly.progress = 0; }
    }

    drawHud(ctx) {
        const f = this.f, a = f.audio;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (this.hud) ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(8, 8, 260, 82);
        ctx.fillStyle = '#9fffd0'; ctx.font = '12px ui-monospace,Menlo,monospace';
        const fps = Math.round(1 / Math.max(this.ema, 1e-3));
        ctx.fillText(`${fps} fps  draw ${(this.cost || 0).toFixed(1)} ms  q ${f.quality.toFixed(2)}  dpr ${f.dpr}`, 16, 26);
        ctx.fillText(`${a.live ? 'live analyser' : 'synthetic'}  bpm ${a.bpm ? a.bpm.toFixed(0) : '–'}  conf ${a.confidence.toFixed(2)}`, 16, 44);
        ctx.fillText(`bass ${a.bass.toFixed(2)} mid ${a.mid.toFixed(2)} hi ${a.treble.toFixed(2)} beat ${a.beat.toFixed(2)}`, 16, 62);
        ctx.fillText(`${this.scene?.stats?.() || ''}`, 16, 80);
    }
}

window.FurumiViz = {
    util,
    AudioTap,
    register(def) { scenes.set(def.id, def); },
    list() { return [...scenes.values()].map(({ id, name }) => ({ id, name })); },
    has(id) { return scenes.has(id); },
    mount(canvas, element, source, controls, outputFor) { return new Runner(canvas, element, source, controls, outputFor); },
};
})();
