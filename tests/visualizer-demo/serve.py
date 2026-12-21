#!/usr/bin/env python3
"""Local stand for the lyrics visualizer: the real player page + mock API + a synthesized track.

    FURU_PODCAST_RENDER_FIXTURE=1 cargo test renders_podcast_navigation_and_views
    python3 tests/visualizer-demo/serve.py [port]      # then open http://localhost:8765/

No database, no audio library needed. Use the file picker in the demo bar to play your own audio
(the mock lyrics are timed for the built-in track only).
"""
import array, http.server, json, math, os, random, re, socketserver, struct, sys, zlib

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
RATE, BPM, BARS = 32000, 124.0, 36
BEAT = 60.0 / BPM
BAR = BEAT * 4
DURATION = BAR * BARS

def synth(transpose=1.0):
    rnd = random.Random(7)
    n = int(DURATION * RATE) + RATE
    mix = array.array('f', [0.0]) * n
    def add(buf, at, gain=1.0):
        i = int(at * RATE)
        for k, v in enumerate(buf):
            if i + k >= n: break
            mix[i + k] += v * gain
    kick = array.array('f', (math.sin(2 * math.pi * (48 * 0.16 * (1 - math.exp(-t / 0.045)) + 48 * 0.16 * 0 + 45 * t + 110 * 0.045 * (1 - math.exp(-t / 0.045)))) * math.exp(-t * 11)
                             for t in (i / RATE for i in range(int(0.35 * RATE)))))
    snare = array.array('f', ((rnd.random() * 2 - 1) * math.exp(-t * 22) * 0.6 + math.sin(2 * math.pi * 190 * t) * math.exp(-t * 28) * 0.4
                              for t in (i / RATE for i in range(int(0.22 * RATE)))))
    hat = array.array('f', ((rnd.random() * 2 - 1) * math.exp(-t * 70) for t in (i / RATE for i in range(int(0.06 * RATE)))))
    ohat = array.array('f', ((rnd.random() * 2 - 1) * math.exp(-t * 18) for t in (i / RATE for i in range(int(0.18 * RATE)))))
    def note(freq, length, saw=True):
        out = array.array('f')
        for i in range(int(length * RATE)):
            t = i / RATE
            ph = (t * freq) % 1.0
            v = (2 * ph - 1) if saw else math.sin(2 * math.pi * freq * t)
            out.append(v * min(1, t * 200) * math.exp(-t * (3.5 if saw else 5)))
        return out
    bass_roots = [55.0, 55.0, 65.41, 49.0]
    cache = {}
    def cached(freq, length, saw):
        key = (round(freq, 2), length, saw)
        if key not in cache: cache[key] = note(freq, length, saw)
        return cache[key]
    for bar in range(BARS):
        t0 = bar * BAR
        section = 0 if bar < 4 else 1 if bar < 12 else 2 if bar < 16 else 1 if bar < 28 else 3
        root = bass_roots[(bar // 2) % 4] * transpose
        for beat in range(4):
            tb = t0 + beat * BEAT
            if section >= 1 and not (section == 2 and beat == 3 and bar % 2): add(kick, tb, 0.95)
            if section >= 1 and beat in (1, 3): add(snare, tb, 0.7 if section != 2 else 0.9)
            for half in range(2):
                th = tb + half * BEAT / 2
                add(hat if half == 0 else ohat, th + (BEAT / 2 if False else 0), 0.22 if half == 0 else 0.16)
                if section >= 1: add(cached(root * (2 if (beat + half) % 4 == 3 else 1), BEAT / 2, True), th, 0.34)
            if section >= 2:
                for sixteenth in range(4):
                    arp = root * 4 * [1, 1.5, 1.25, 2][ (sixteenth + beat) % 4 ]
                    add(cached(arp, BEAT / 4, False), tb + sixteenth * BEAT / 4, 0.16)
        if section in (0, 3) or bar % 4 == 0:
            for mult in (2, 3, 4):
                add(cached(root * mult * 1.0, BAR, False), t0, 0.07)
    peak = max(1e-6, max(abs(v) for v in mix))
    scale = 0.85 / peak
    pcm = array.array('h', (max(-32767, min(32767, int(v * scale * 32767))) for v in mix[: int(DURATION * RATE)]))
    header = b'RIFF' + struct.pack('<I', 36 + len(pcm) * 2) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, RATE, RATE * 2, 2, 16) + b'data' + struct.pack('<I', len(pcm) * 2)
    return header + pcm.tobytes()

def cover():
    size = 320
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            u, v = x / size, y / size
            d = math.hypot(u - 0.62, v - 0.4)
            r = int(30 + 190 * max(0, 1 - d * 1.8) + 40 * math.sin(v * 7))
            g = int(18 + 70 * max(0, 1 - d * 1.2) + 30 * u)
            b = int(70 + 170 * v * (1 - 0.4 * u) + 40 * max(0, 1 - d * 3))
            if abs(d - 0.22) < 0.012 or abs(d - 0.34) < 0.006: r, g, b = 255, 200, 90
            row += bytes((max(0, min(255, r)), max(0, min(255, g)), max(0, min(255, b))))
        rows.append(bytes(row))
    raw = b''.join(rows)
    def chunk(tag, data): return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b'')

LYRICS = [
    (1, 'Neon rain on empty streets'), (2, 'Hold the line'), (3, 'We were running through the static of a thousand silent radios'),
    (5, 'Светит город за стеклом'), (6, 'Fire'), (7, 'Every heartbeat is a drum machine'),
    (9, 'Скажи мне, что ты слышишь в этой тишине'), (11, 'Turn it up'), (12, 'Gravity is only a suggestion tonight'),
    (14, 'Мы танцуем на краю небес'), (15, 'Break the silence'), (16, 'Lights go down, the city breathes in time with us'),
    (18, 'Волны бьются в такт'), (19, 'Ooh'), (20, 'Carry me past the edge of the map where the signals fade'),
    (22, 'Всё, что было, — только эхо'), (23, 'Wake the sky'), (24, 'Stars collide, and nobody says a word'),
    (26, 'Ты со мной, и мир затих'), (27, 'Higher'), (28, 'Colors bleed into the morning, slow and loud'),
    (30, 'Лети, лети, лети'), (31, 'Never stop'), (32, 'Then it all falls quiet, only the pulse remains'),
    (34, 'Спасибо за эту ночь'),
]
def lrc():
    out = []
    for bar, text in LYRICS:
        ms = int(bar * BAR * 1000)
        out.append('[%02d:%05.2f] %s' % (ms // 60000, (ms % 60000) / 1000, text))
    return '\n'.join(out)

TRACK = {'id': 1, 'content_id': 'b3:' + '0' * 64, 'title': 'Neon Gravity', 'artists': [{'id': 1, 'name': 'Aurora Static'}],
         'release_title': 'Signals After Midnight', 'duration_seconds': DURATION, 'has_lyrics': True,
         'cover_url': '/mock/cover.png', 'stream_url': '/mock/track.wav'}

BOOT = r'''
<style>
#demo-bar{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:5000;display:flex;gap:10px;align-items:center;padding:8px 12px;border-radius:14px;background:#000c;color:#dff;font:13px system-ui;border:1px solid #fff3}
#demo-bar button,#demo-bar label{padding:8px 14px;border-radius:10px;border:0;background:#2b7a63;color:#fff;font:600 13px system-ui;cursor:pointer}
#demo-bar label{background:#ffffff1f}
</style>
<div id="demo-bar"><button id="demo-start">Start demo</button><label>Own audio<input id="demo-file" type="file" accept="audio/*" hidden></label><span>?vizdebug=1 shows stats</span></div>
<script>
(() => {
  const track = %TRACK%;
  const begin = async file => {
    const player = Alpine.store('player');
    if (file) {
      player.play({...track, id:3, content_id:'local', title:file.name, artists:[], cover_url:'', stream_url:URL.createObjectURL(file)});
    } else {
      // The transport can cross into a second world even without a library.
      player.repeatMode = 'all';
      Alpine.store('queue').playRelease([track, {...track, id:2, content_id:'b3:'+'1'.repeat(64),
        title:'Solar Echo', cover_url:'', stream_url:'/mock/echo.wav'}], 0);
    }
    Alpine.store('lyrics').open(player.currentTrack, true);
    Alpine.store('lyrics').setView(new URLSearchParams(location.search).get('view') || 'viz:typeset');
    document.getElementById('demo-bar').remove();
  };
  document.getElementById('demo-start').onclick = () => begin();
  document.getElementById('demo-file').onchange = event => { const f = event.target.files[0]; if (f) begin(f); };
  const q = new URLSearchParams(location.search);
  if (q.has('autostart')) {
    // Unattended runs (headless screenshots) have no user gesture: pretend there is one.
    Object.defineProperty(navigator, 'userActivation', {value: {isActive: true}});
    addEventListener('load', () => setTimeout(async () => {
      await begin();
      const audio = window.furumiAudio, at = Number(q.get('t') || 0);
      if (at) audio.currentTime = at;
      audio.play().catch(() => {});
      if (q.has('menu')) setTimeout(() => document.querySelector('.lyr-select-button').click(), 800);
      if (q.has('wake')) setTimeout(() => document.querySelector('.lyrics-dialog').dispatchEvent(new PointerEvent('pointermove', {bubbles: true})), 800);
    }, 600));
  }
})();
</script>
'''

class Handler(http.server.BaseHTTPRequestHandler):
    wav = None; echo = None; png = None
    def log_message(self, *args): pass
    def send(self, code, body, ctype, extra=None):
        self.send_response(code); self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(body)))
        for k, v in (extra or {}).items(): self.send_header(k, v)
        self.end_headers(); self.wfile.write(body)
    def do_POST(self):
        if self.path.startswith('/api/'):
            return self.send(200, b'{}', 'application/json')
        self.send(404, b'', 'text/plain')
    def do_GET(self):
        path = self.path.split('?')[0]
        if path in ('/player-viz/typeset.js', '/player-viz/cinema.js'):
            with open(os.path.join(ROOT, 'target', 'player-' + os.path.basename(path)), 'rb') as asset:
                return self.send(200, asset.read(), 'text/javascript; charset=utf-8')
        if path == '/':
            fixture = os.path.join(ROOT, 'target', 'podcast-player-fixture.html')
            if not os.path.exists(fixture):
                return self.send(500, b'Run: FURU_PODCAST_RENDER_FIXTURE=1 cargo test renders_podcast_navigation_and_views', 'text/plain')
            html = open(fixture, encoding='utf-8').read()
            boot = BOOT.replace('%TRACK%', json.dumps(TRACK))
            html = html.replace('</body>', boot + '</body>') if '</body>' in html else html + boot
            return self.send(200, html.encode(), 'text/html; charset=utf-8', {'Cache-Control': 'no-store'})
        if path == '/mock/cover.png': return self.send(200, Handler.png, 'image/png')
        if path in ('/mock/track.wav', '/mock/echo.wav'):
            data = Handler.wav if path == '/mock/track.wav' else Handler.echo
            rng = self.headers.get('Range')
            if rng and (m := re.match(r'bytes=(\d*)-(\d*)', rng)):
                start = int(m.group(1) or 0); end = int(m.group(2)) if m.group(2) else len(data) - 1
                end = min(end, len(data) - 1)
                return self.send(206, data[start:end + 1], 'audio/wav', {'Content-Range': 'bytes %d-%d/%d' % (start, end, len(data)), 'Accept-Ranges': 'bytes'})
            return self.send(200, data, 'audio/wav', {'Accept-Ranges': 'bytes'})
        if path == '/api/player/lyrics/1':
            return self.send(200, json.dumps({'content_id': TRACK['content_id'], 'versions': [{'id': 'timed', 'label': 'Synced', 'synced_lrc': lrc(), 'source': 'lrclib'}]}).encode(), 'application/json')
        if path.startswith('/api/player/lyrics/'):
            return self.send(200, b'{"versions":[]}', 'application/json')
        if path.startswith('/api/'): return self.send(200, b'[]', 'application/json')
        self.send(404, b'', 'text/plain')

class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True

if __name__ == '__main__':
    print('synthesizing %.0f s track...' % DURATION, flush=True)
    Handler.wav = synth(); Handler.echo = synth(1.5); Handler.png = cover()
    print('ready: http://localhost:%d/  (add ?vizdebug=1 for the stats HUD)' % PORT, flush=True)
    Server(('127.0.0.1', PORT), Handler).serve_forever()
