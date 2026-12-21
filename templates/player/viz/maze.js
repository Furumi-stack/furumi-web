/* global FurumiViz, OGL */
// Maze. Each section is a straight passage followed by a quarter-circle turn.
// Coordinates are local to the passage: +Z forward, +X right, +Y up.
(() => {
'use strict';
const {clamp, damp, hash, mulberry32} = FurumiViz.util;
const HALF_PI = Math.PI / 2;
// Slower traversal and longer arcs leave time to explore the monumental rooms.
const R = 7, STRIDE = 3, TURN = 4, PAIR = 20, PACE = 2.6;
const FLOOR = 1, LIGHT = 2, SIGN = 3, COVER = 4, ARROWS = 5, PANEL = 6, SKY = 7, STRIP = 8, BAR = 10;
const TICKER = 9, STENCIL = 41, CHASE = 42, WINDOWS = 43;
const STONE = 44, PATH = 45, LAVA = 46, RIPPLE = 47, DUST = 48, FISH = 49, ORB = 50, RELIEF = 51;
const MARBLE = 52, WOOD = 53, FOLIAGE = 54, CRYSTAL = 55, WATER = 56, FLOATING = 58, LANTERN = 59;
const MORPH = 60, LIZARD = 61, FLAME = 62;
const vertex = `
precision highp float;
attribute vec3 position, ink, normal, pivot;
attribute vec2 uv;
attribute float material;
uniform vec3 eye, primary, accent;
uniform vec2 facing, lens, bank, pitch;
uniform float bands[31], bass, pulse, clock;
varying vec3 color, local;
varying vec3 surfaceNormal;
varying vec2 tex;
varying float kind, depth;

void main() {
    vec3 p = position;
    kind = material;
    if (kind >= 10. && kind < 41.) {
        p.y += uv.y * bands[int(kind - 10.)] * 1.65;
        kind = 2.;
    }
    if (kind == 48.) {
        p.y += .44*sin(clock*1.6+p.z);
        p.x += .3*cos(clock+p.z);
    } else if (kind == 49.) {
        p.x += 1.4*sin(clock*.85+p.z);
        p.y += .15*cos(clock*2.+p.z);
    } else if (kind == 60.) {
        vec3 q = p-pivot;
        float change = smoothstep(-.4,.65,sin(clock*.82+pivot.z*.29));
        float taper = max(.22,1.-abs(q.y)*.65);
        vec3 crystal = vec3(q.x*taper*.44,q.y*1.6,q.z*taper*.44);
        p = pivot+mix(crystal,q,change);
        p.y += .12*sin(clock*1.7);
        kind = mix(55.,60.,step(.5,change));
    } else if (kind == 61.) {
        vec3 q = p-pivot;
        float a = clock*.55+pivot.z*.12;
        q.xz = mat2(cos(a),sin(a),-sin(a),cos(a))*q.xz;
        q.xy = mat2(.96,-.28,.28,.96)*q.xy;
        p = pivot+q+vec3(0.,.22*sin(clock+pivot.z),0.);
    } else if (kind == 62.) {
        p.y += .10*uv.y*sin(clock*7.+p.z*1.6);
    }
    vec3 delta = p - eye;
    depth = dot(delta.xz, facing);
    float right = dot(delta.xz, vec2(facing.y, -facing.x));
    vec2 vertical = mat2(pitch.x,pitch.y,-pitch.y,pitch.x) * vec2(delta.y,depth);
    depth = vertical.y;
    vec2 view = mat2(bank.x, bank.y, -bank.y, bank.x) * vec2(right,vertical.x);
    gl_Position = vec4(view * lens, depth * 1.0008 - .18, depth);
    color = primary * ink.x + accent * ink.y + vec3(ink.z);
    surfaceNormal = normal;
    if (kind == 2. || kind == 8.) color *= .86 + .38 * bass + .26 * pulse;
    local = p;
    tex = uv;
}`;

const fragment = `
precision highp float;
varying vec3 color, local;
varying vec3 surfaceNormal;
varying vec2 tex;
varying float kind, depth;
uniform sampler2D lettering, artwork, metal;
uniform vec3 primary, accent, haze, sun;
uniform vec2 pixel;
uniform float pulse, bass, air, clock, scroll, flicker, realm;

void main() {
    vec3 c = color;
    vec2 screen = gl_FragCoord.xy * pixel - .5;
    float surface = floor(kind + .5);
    bool unlit = surface == 2. || surface == 3. || surface == 4. || surface == 5. ||
        surface == 7. || surface == 8. || surface == 9. || surface == 41. || surface == 42. ||
        surface == 48. || surface == 49. || surface == 50. || surface == 58. || surface == 59. || surface == 62.;
    vec3 n = normalize(surfaceNormal + vec3(.00001));
    if (!gl_FrontFacing) n = -n;
    if (!unlit) {
        float skyLight = .48 + .42*max(n.y,0.);
        float sunlight = max(dot(n,sun),0.);
        c *= skyLight + .82*sunlight;
        c += haze * (.028 + .08*max(n.y,0.));
        if (realm==3. || realm==6. || realm==7.) {
            float pool=.5+.5*cos((local.z-.2)*2.0944);
            float warmth=pool*pool*exp(-abs(local.y-1.6)*.53);
            c += accent*warmth*.15;
        }
    }
    if (surface == 1.) {
        // Broken pools of reflected strip light on the tiled walkway.
        vec2 st = local.xz * vec2(.5, .33333);
        vec3 tile = texture2D(metal, st).rgb;
        float x = abs(local.x) + (tile.b - .5) * .17;
        float seam = abs(x - 1.16);
        float rail = .024 / (.035 + seam * seam * 5.);
        float sheen = pow(.5 + .5 * cos(local.z * 1.0472), 3.);
        c += (primary * (.09 + rail + sheen * .13) + accent * (.075 + .16 * sheen) / (.8 + x*x))
           * (.34 + tile.b * 1.1) * (.8 + .32 * bass);
        c *= .45 + tile.r * .66;
        c += tile.g * .085;
    } else if (surface == 2.) {
        float v = abs(tex.y - .5);
        c *= .24 + 1.05 / (1. + 24. * v*v);
    } else if (surface == 3. || surface == 9. || surface == 41. || surface == 58.) {
        vec2 st = tex;
        // The two walls have opposite reading directions. Both belts run
        // towards the camera, with continuous UVs over the whole passage.
        if (surface == 9.) st.x = fract((local.z * -.155 - clock * scroll) * sign(local.x));
        vec3 mask = texture2D(lettering, st).rgb;
        if ((surface == 41. || surface == 58.) && mask.r + mask.g + mask.b < .065) discard;
        float intensity = 1. - flicker * (.5 + .5 * sin(clock*3.4 + st.x*3.));
        c = c * .035 + intensity * (mask.r * (.73 + .09*c) + mask.g * c*.33 + mask.b * accent*.34);
        c = min(c,vec3(.88));
    } else if (surface == 4.) {
        c = texture2D(artwork, tex).rgb * (1. + .14 * pulse);
    } else if (surface == 5.) {
        float u = tex.x * 3. - .45 + abs(tex.y - .5) * .94;
        float distanceToArrow = abs(fract(u) - .5);
        c *= (.1 + .85 * (1. - smoothstep(.16, .21, distanceToArrow))) * (1. + .25 * pulse);
    } else if (surface == 6.) {
        vec3 panel = texture2D(metal, tex).rgb;
        float edge = min(min(tex.x,1.-tex.x),min(tex.y,1.-tex.y));
        float bevel = smoothstep(0.,.019,edge) - smoothstep(.019,.032,edge);
        float brushed = texture2D(metal, vec2(tex.x*.3,tex.y*7.)).b;
        c = c * (.50 + .62 * panel.r + .25*brushed) + panel.g * (.05 + .15 * primary);
        c += bevel * (.08 + .18*primary);
    } else if (surface == 7.) {
        float horizon = exp(-abs(local.y-2.)*.065);
        vec2 skyPos=vec2(local.x+local.z,local.y);
        float clouds=sin(skyPos.x*.19+sin(skyPos.y*.31))+
                     .55*sin(skyPos.x*.39-skyPos.y*.27+clock*.012);
        float cloud=smoothstep(.15,1.05,clouds);
        c = haze * (.16+1.12*horizon) + cloud*haze*.13;
        float stars = texture2D(metal,(floor(skyPos*.7)+.5)/256.,-5.).b;
        vec2 st=fract(skyPos*.7)-.5;
        float lamp=step(.89,stars) * (1.-smoothstep(.015,.085,dot(st,st)));
        c += lamp * (.19 + air * .24) * (1.-.7*horizon) * (realm<=2.?1.:.22);
    } else if (surface == 8.) {
        float v = abs(tex.x - .5);
        c = .015 + c * (.023 / (.024 + v*v) + .35 * (1. - smoothstep(.06,.13,v)));
    } else if (surface == 42.) {
        float trail = fract(local.z * .13 + clock * .82 + local.y * .04);
        c *= .2 + (1. + air) * smoothstep(.36, 1., trail);
    } else if (surface == 43.) {
        vec2 grid = vec2(local.x + local.z, local.y) * vec2(2.4,3.8);
        float lit = texture2D(metal, (floor(grid)+.5)/256., -5.).b;
        vec2 panes = step(fract(grid),vec2(.73,.41));
        c = .02 + (.06 + step(.57,lit) * (.8 + .2*pulse)) * c * panes.x * panes.y;
    } else if (surface == 44.) {
        vec2 brick = tex * vec2(2., 6.);
        brick.x += .5 * mod(floor(brick.y),2.);
        vec2 gap = abs(fract(brick)-.5);
        float joint = max(gap.x*1.97,gap.y*2.);
        float grain = texture2D(metal,tex*2.7).b;
        float block = texture2D(metal,(floor(brick)+.5)/256.,-5.).b;
        c *= (.68+.28*grain+.31*block)*(1.-.68*smoothstep(.91,1.,joint));
    } else if (surface == 45.) {
        vec3 grit = texture2D(metal, local.xz * .38).rgb;
        float shade = .5+.5*cos(local.z*2.+local.x+grit.b);
        c *= (.72+.36*shade+.33*grit.b) * (.75+.25*smoothstep(.01,.13,min(tex.x,1.-tex.x)));
    } else if (surface == 46. || surface == 47.) {
        vec2 q = local.xz*1.8;
        float wave = sin(q.x + clock + sin(q.y)) + sin(q.y*1.5 + cos(q.x-clock));
        float vein = 1. - smoothstep(.02,.34,abs(wave));
        c += vein * accent * (.6+.14*pulse) + primary*(wave*.1+.12);
    } else if (surface == 48.) {
        c *= .72 + .65*air;
    } else if (surface == 50.) {
        vec2 p = tex*2.-1.;
        float r = dot(p,p);
        if (r>1.) discard;
        float nz=sqrt(max(0.,1.-r));
        float light=max(0.,dot(vec3(p,nz),normalize(vec3(-.72,.38,.54))));
        float bands=.50+.5*sin(p.y*19.+p.x*p.x*3.+nz*4.+clock*.11);
        float detail=texture2D(metal,tex*2.7).b;
        vec3 sphereColor=mix(c,accent,.25+.43*bands+.15*detail);
        if (realm==4. || realm==7.) sphereColor=mix(haze,vec3(.95,.83,.57),.67+.12*detail);
        if (realm==2.) sphereColor=mix(primary,accent,.52+.40*p.y);
        c=sphereColor*(.18+.91*light)+accent*.25*pow(r,8.);
    } else if (surface == 51.) {
        // Alternating ankhs and sun disks, carved directly in the wall UVs.
        vec2 p = vec2(fract(tex.x*3.)-.5,tex.y-.5);
        float loop = abs(length((p-vec2(0.,.21))*vec2(1.,1.22))-.19);
        float stem = max(abs(p.x),abs(p.y+.18)-.15);
        float crossbar = max(abs(p.y-.018),abs(p.x)-.27);
        float disk = length(p);
        float glyph = abs(tex.x-.5)<.1667 ? min(disk-.12,abs(disk-.26)) : min(loop,min(stem,crossbar));
        float gold = 1.-smoothstep(.032,.054,glyph);
        c = mix(vec3(.016,.09,.13),accent * (.78+.16*pulse),gold);
    } else if (surface == 52.) {
        float turbulence = texture2D(metal,tex*1.6).b + .4*texture2D(metal,tex*7.).b;
        float vein = 1.-smoothstep(.035,.18,abs(sin(tex.x*14.+tex.y*6.+turbulence*3.)));
        c = c*(.93+.13*turbulence) + vein*(.025+.075*accent);
        c *= .58+.42*smoothstep(0.,.035,min(min(tex.x,1.-tex.x),min(tex.y,1.-tex.y)));
    } else if (surface == 53.) {
        float grain = texture2D(metal,vec2(tex.x*2.4,tex.y*.25)).b;
        float bark = .45+.55*sin(tex.x*57.+8.*grain);
        c *= .65+.40*bark+.22*grain;
    } else if (surface == 54.) {
        float leaf = texture2D(metal,tex*4.).b;
        c *= .80+.36*leaf;
        c += .10*primary*pow(clamp(tex.y,0.,1.),2.);
    } else if (surface == 55.) {
        float edge = min(tex.x,1.-tex.x);
        float facet = pow(1.-abs(n.y),3.);
        float gleam = pow(max(0.,sin(tex.y*19. + tex.x*2.)),7.);
        c += primary*(.12+.32*facet) + accent*(.19*gleam+.22*exp(-edge*18.));
    } else if (surface == 56.) {
        vec2 st = local.xz;
        float waves = sin(st.x*4.+sin(st.y*2.+clock*.8))+sin(st.y*5.-clock);
        float spec = pow(.5+.5*sin(waves*2.5),12.);
        c = mix(c,haze,.26 + .20*spec) + accent*spec*.27;
    } else if (surface == 59.) {
        vec2 p = abs(tex-.5);
        if (p.x > .46 - .20*max(0.,p.y-.27)) discard;
        float ribs = .74+.26*cos(tex.x*31.);
        c *= (1.25 - .78*pow(p.y*2.,3.))*ribs;
    } else if (surface == 62.) {
        c = mix(vec3(1.,.34,.045),vec3(1.,.91,.54),pow(clamp(1.-tex.y,0.,1.),.6));
        c *= .92+.08*sin(clock*6.+local.z);
    }
    float fog = 1.-exp(-max(depth-3.,0.)*.023);
    c = mix(c, haze, fog * (surface == 3. || surface == 58. ? .24 : .93));
    c *= 1. - .44 * dot(screen,screen);
    c = c/(.81+.28*c);
    gl_FragColor = vec4(clamp(c,0.,1.), 1.);
}`;

// The old world is replaced at the center of the kaleidoscopic portal.
const gateFragment = `
precision highp float;
uniform vec3 primary, accent;
uniform float progress;
uniform vec2 scale;
varying vec2 point;
void main() {
    vec2 raw = point*scale;
    float spin=progress*1.35;
    vec2 p = abs(mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*raw);
    float d = max(max(p.x,p.y), (p.x+p.y)*.7071);
    float rim = smoothstep(0.,.5,progress) * 1.15 - d;
    float phase=atan(raw.y,raw.x);
    float radial=log(max(.025,length(raw)));
    float petal=cos(phase*8.+radial*3.-progress*8.);
    float spokes=1.-smoothstep(.015,.095,abs(petal));
    float rings = abs(fract(radial*1.45 + petal*.17 + progress * 2.) - .5);
    vec3 tunnel = mix(primary, accent, .5+.5*petal) * (.12 + .04/(.035 + rings));
    tunnel += (primary*.24 + accent*.42)*spokes;
    tunnel += .055/(.055 + abs(rim));
    tunnel = tunnel/(.82+tunnel*.43);
    float opacity = smoothstep(-.06,.04,rim) * smoothstep(0.,.12,progress)
                  * smoothstep(0.,.12,d + 1.3 - 2.36 * progress);
    gl_FragColor = vec4(tunnel, opacity);
}`;

function texture(gl, width, height, repeat = false) {
    const image = gl.canvas.ownerDocument.createElement('canvas');
    image.width = width; image.height = height;
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    const tex = new OGL.Texture(gl, {image, wrapS:wrap, wrapT:wrap, minFilter:gl.LINEAR_MIPMAP_LINEAR});
    // OGL 1.0.11 otherwise sets TEXTURE_WRAP_R even for WebGL 1's 2D textures.
    if (!gl.renderer.isWebgl2) tex.state.wrapR = tex.wrapR;
    return tex;
}

function paintMetal(texture) {
    const g = texture.image.getContext('2d'), random = mulberry32(19);
    const pixels = g.createImageData(256, 256);
    for (let y = 0, i = 0; y < 256; y++) {
        const grain = random() * 62;
        for (let x = 0; x < 256; x++) {
            const edge = Math.min(x,y,255-x,255-y);
            pixels.data[i++] = edge < 2 ? 0 : 160 + grain + random() * 29;
            pixels.data[i++] = edge === 2 ? 190 : 0;
            pixels.data[i++] = random() * 180 + grain;
            pixels.data[i++] = 255;
        }
    }
    g.putImageData(pixels, 0, 0);
    g.fillStyle = '#26b966';
    for (const x of [9, 243]) for (const y of [10, 242]) g.fillRect(x,y,4,4);
    for (let i = 0; i < 10; i++) g.fillRect(22 + i*5, 237, 2, 8);
    g.fillRect(198, 12, 34, 2);
}

// Red is the bright face of a letter, green and blue are the two inks.
// Paint at line changes only. Scrolling and light modulation stay on the GPU.
const FACES = [
    '900 @px "Arial Black", Arial, sans-serif',
    'italic 900 @px Arial, sans-serif',
    'bold @px "Courier New", monospace',
    'italic bold @px Georgia, serif',
    '900 @px Impact, "Arial Black", sans-serif',
    'bold @px Arial, sans-serif',
    'bold @px Georgia, serif',
    '900 @px system-ui, sans-serif',
];
function paintSign(texture, text, artist, style) {
    const g = texture.image.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0,0,1024,256);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = style%2 ? '#00f' : '#0f0';
    g.fillRect(28,32,214,3); g.fillRect(782,32,214,3);
    g.fillStyle = '#8f0'; g.font = 'bold 26px monospace';
    g.fillText(artist.toUpperCase(),512,33,500);
    if ([1,2,4,7].includes(style)) text=text.toUpperCase();
    const face = FACES[style];
    g.font = face.replace('@',154);
    function line(words,y) {
        if (style===1 || style===7) {
            g.fillStyle = '#00f'; g.fillText(words,519,y+7,950);
        }
        if (style===4 || style===5) {
            g.strokeStyle = '#0f0'; g.lineWidth = 9; g.strokeText(words,512,y,956);
            g.strokeStyle = '#f00'; g.lineWidth = 3; g.strokeText(words,512,y,956);
        }
        if (style!==5) {
            g.shadowBlur = style===0 || style===3 ? 15 : 0;
            g.shadowColor = '#0f0';
            g.fillStyle = style===6 ? '#0ff' : '#f00'; g.fillText(words,512,y,956);
            g.shadowBlur = 0;
        }
    }
    const middle = text.lastIndexOf(' ', Math.ceil(text.length*.6));
    if (g.measureText(text).width>1500 && middle>text.length*.25) {
        g.font = face.replace('@',83);
        line(text.slice(0,middle),104); line(text.slice(middle+1),194);
    } else line(text,151);
    if (style===2) {
        g.fillStyle = '#000';
        for (let y=52; y<250; y+=8) g.fillRect(0,y,1024,2);
    }
    texture.needsUpdate = true;
}

function paintCover(texture, track) {
    const g = texture.image.getContext('2d', {willReadFrequently:true});
    if (track.art) {
        try {
            g.drawImage(track.art,0,0,256,256);
            g.getImageData(0,0,1,1); // Cross-origin artwork cannot be uploaded to WebGL.
            texture.needsUpdate = true;
            return;
        } catch { texture.image.width = 256; }
    }
    g.fillStyle = '#08091a'; g.fillRect(0,0,256,256);
    const gradient = g.createLinearGradient(0,0,0,256);
    gradient.addColorStop(0, '#fff');
    gradient.addColorStop(1, 'hsl(' + track.palette.hue + ',95%,55%)');
    g.strokeStyle = gradient; g.lineWidth = 3;
    for (let i = 0; i < 22; i++) {
        g.beginPath(); g.ellipse(128,128,104,26,i*.143,0,Math.PI*2); g.stroke();
    }
    texture.needsUpdate = true;
}

// Each vertex stores a mix of the two album colors and white. This keeps the
// architecture intact when the cover arrives after the track has started.
const BLACK = [.016,.008,.018], STEEL = [.13,.055,.05];
const BLUE = [.5,.03,.04], WARM = [.06,.56,.05], WHITE = [.3,.24,.84];
const NEON = [1,.03,.21], GOLD = [.03,1,.21];
const SIDES = [-1,1];
const CAPACITY = 5200;
// Each world lasts two sections. Odd strides permute all eight worlds before
// returning to the first, even when the playback clock jumps straight into one.
const ZONES = [
    {name:'reef',   w:2.4, main:196, trim:162, haze:[.035,.25,.36]},
    {name:'orbit',  w:2.5, main:235, trim:32,  haze:[.045,.055,.16]},
    {name:'city',   w:2.25, main:265, trim:38,  haze:[.10,.09,.19]},
    {name:'tomb',   w:1.85, main:32,  trim:45,  haze:[.29,.19,.09]},
    {name:'forest', w:2.25, main:151, trim:78,  haze:[.19,.33,.23]},
    {name:'ice',    w:2.4, main:214, trim:179, haze:[.24,.42,.55]},
    {name:'forge',  w:2.15, main:8,   trim:39,  haze:[.26,.072,.035]},
    {name:'shrine', w:2.25, main:350, trim:30,  haze:[.39,.23,.27]},
];
function zoneFor(id,seed) {
    const stride = 1+2*((seed>>>9)&3);
    return ZONES[((seed>>>16)+Math.floor(id/2)*stride)&7];
}
function widthFor(id,seed) {
    return zoneFor(id,seed).w + (id%2 ? 1.15 : 0) + ((Math.imul(id+1, 0x45d9f3b)^seed) & 7)*.05;
}

class Section {
    constructor(gl) {
        this.id = -1;
        this.sign = texture(gl,1024,256);
        this.primary = new Float32Array(3);
        this.accent = new Float32Array(3);
        this.haze = new Float32Array(3);
        const indices = new Uint16Array(CAPACITY * 6);
        for (let i=0; i<CAPACITY; i++) {
            const j=i*4;
            indices.set([j,j+1,j+2,j,j+2,j+3], i*6);
        }
        const buffer = size => ({size, data:new Float32Array(CAPACITY * 4 * size), usage:gl.DYNAMIC_DRAW});
        this.mesh = new OGL.Geometry(gl, {
            position:buffer(3), normal:buffer(3), pivot:buffer(3), ink:buffer(3), uv:buffer(2), material:buffer(1), index:{data:indices}
        });
    }
    // Parallelogram from a corner and two edges. Different top and bottom
    // tints fake bounced light without any additional light or shadow passes.
    quad(x,y,z, ux,uy,uz, vx,vy,vz, low, kind=0, high=low, taper=1) {
        const a = this.mesh.attributes;
        if (this.count+4 > CAPACITY*4) throw Error('Maze geometry budget exceeded');
        const nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx;
        const inv=1/(Math.hypot(nx,ny,nz)||1);
        for (let i=0; i<4; i++) {
            const n = this.count++, u = i===1 || i===2 ? 1 : 0, v = i>1 ? 1 : 0;
            const edge = v ? .5+(u-.5)*taper : u;
            a.position.data[n*3] = x + edge*ux + v*vx;
            a.position.data[n*3+1] = y + edge*uy + v*vy;
            a.position.data[n*3+2] = z + edge*uz + v*vz;
            a.normal.data[n*3] = nx*inv;
            a.normal.data[n*3+1] = ny*inv;
            a.normal.data[n*3+2] = nz*inv;
            a.pivot.data[n*3] = this.pivot?.[0] || 0;
            a.pivot.data[n*3+1] = this.pivot?.[1] || 0;
            a.pivot.data[n*3+2] = this.pivot?.[2] || 0;
            a.ink.data.set(v ? high : low, n*3);
            a.uv.data[n*2] = u; a.uv.data[n*2+1] = v;
            a.material.data[n] = kind;
        }
    }
    front(x,y,z,w,h,ink,kind,top) { this.quad(x-w/2,y,z, w,0,0, 0,h,0, ink,kind,top); }
    side(x,y,z,w,h,ink,kind,top) {
        const span = x>0 ? -w : w;
        this.quad(x,y,z-span/2, 0,0,span, 0,h,0, ink,kind,top);
    }
    flat(x,y,z,w,d,ink,kind) { this.quad(x-w/2,y,z-d/2, w,0,0, 0,0,d, ink,kind); }
    build(id, seed, steps) {
        this.count = 0;
        this.id = id;
        const rand = mulberry32(seed ^ Math.imul(id+1, 0x9e3779b1));
        this.turn = rand() < .5 ? 1 : -1;
        this.straight=(id+((seed>>>6)&7))%5===3;
        this.end = 2*R + STRIDE*(steps - TURN);
        this.zone = zoneFor(id,seed);
        this.w = widthFor(id,seed);
        this.theme = this.zone.name;
        this.open = this.theme!=='tomb' && (this.theme!=='city' || id%2===1);
        this.height = (id%2 ? 7 : 4.4) + rand()*1.6;
        this.rise = rand()<.36 && steps>=8 ? (rand()>.5 ? 2.1 : -2.1) : 0;
        this.shift = (rand()-.5)*16;
        this.face = Math.floor(rand()*FACES.length);
        this.tinted = false;
        this.label = null;
        this.wall = Math.floor(rand()*6);
        this.lamps = Math.floor(rand()*6);
        this.road = Math.floor(rand()*6);
        this.words = (id + seed) % 5;
        this.scroll = .13 + rand()*.21;
        this.flicker = rand()<.36 ? .18 : 0;
        this.offset = Math.floor(rand()*4);
        const eventIndex=id+((seed>>>16)&1);
        this.event=eventIndex%6===3?'frog':eventIndex%8===5 && this.open?'geckos':null;
        if (this.open) this.outdoors(rand);
        for (let j=0; j<steps-TURN; j++) this.bay(j,rand);
        if (this.straight) this.throughRoom(rand,widthFor(id+1,seed));
        else this.room(rand,widthFor(id+1,seed));
        this.mesh.setDrawRange(0, this.count / 4 * 6);
        const a = this.mesh.attributes;
        a.position.needsUpdate = a.normal.needsUpdate = a.pivot.needsUpdate = a.ink.needsUpdate = a.uv.needsUpdate = a.material.needsUpdate = true;
    }
    level(z) {
        return this.rise * clamp((z - this.end/2) / 12 + .5);
    }
    // A faceted frustum with a movable tip makes trunks, carved pillars,
    // pine boughs, ice spires and basalt columns from the same few vertices.
    solid(x,y,z,r,h,cap,base,tip,lean=0,sides=5,kind=0) {
        for (let i=0; i<sides; i++) {
            const a=i*Math.PI*2/sides, b=(i+1)*Math.PI*2/sides;
            const ax=r*Math.cos(a), az=r*Math.sin(a), bx=r*Math.cos(b), bz=r*Math.sin(b);
            const shade = .72+.26*Math.cos(a+.6);
            const bottom = [base[0]*shade,base[1]*shade,base[2]*shade];
            const top = [tip[0]*shade,tip[1]*shade,tip[2]*shade];
            this.quad(x+ax,y,z+az, bx-ax,0,bz-az, lean+(ax+bx)*.5*(cap-1),h,(az+bz)*.5*(cap-1),
                bottom,kind,top,cap);
            if (cap>0 && (h<0 || h+y<3)) this.quad(x+lean+ax*cap,y+h,z+az*cap, (bx-ax)*cap,0,(bz-az)*cap,
                -(ax+bx)*cap*.5,0,-(az+bz)*cap*.5,tip,0,tip,0);
        }
    }
    outdoors(rand) {
        const span=this.end-2*R, theme=this.theme;
        const water=theme==='reef', lava=theme==='forge', orbit=theme==='orbit';
        const ground = lava ? LAVA : water ? RIPPLE : PATH;
        const tint = lava ? BLUE : water ? STEEL : BLACK;
        const groundY = lava ? -1.6 : theme==='city' || orbit ? -14 : -3.2;
        for (const s of SIDES) {
            this.side(s*23,-15,this.end/2,span,36,BLACK,SKY);
            this.front(s*13.5,-15,this.end-R,19,36,BLACK,SKY);
            if (orbit) {
                this.side(s*16,rand()*4-1,this.end/2,10,10,NEON,ORB);
                this.quad(s*15,1,this.end/2-7, 0,3,14, 0,.22,0, GOLD,LIGHT);
            }
        }
        this.flat(0,groundY,this.end/2,46,span,tint,orbit ? SKY : ground);
        this.flat(0,21,this.end/2,46,span,BLACK,water ? RIPPLE : SKY);
        for (let j=0; j<span/3; j++) {
            const z=R+1.5+3*j;
            for (const s of SIDES) {
                const x=s*(this.w+1.4+rand()*1.7), d=s*(this.w+4.4+rand()*4);
                if (theme==='city') {
                    for (let k=0; k<2; k++) {
                        const at=d+s*k*8, h=rand()*19+1, w=1.8+rand();
                        const material = k ? [.26,.12,.10] : [.19,.14,.13];
                        this.box(at,-14,z,2.1,h+14,w,material,WINDOWS);
                        this.box(at,h,z,1.50,.65,w*.75,STEEL,PANEL);
                        this.front(at,h+.68,z-w*.4,.09,1.6,k?GOLD:NEON,LIGHT);
                        this.side(at-s*1.07,h-.12,z,w,.08,k ? GOLD : NEON,LIGHT);
                        if (!k && j%2===0) this.side(at-s*1.08,h*.27,z,w*.64,2.3,NEON,SIGN);
                    }
                } else if (theme==='forest' || theme==='shrine') {
                    const h=4+rand()*5;
                    this.solid(x,-3.3,z,.42,h+3,.52,[.13,.25,.10],[.28,.39,.19],s*.6,7,WOOD);
                    this.solid(d,-3.3,z,.72,h+6,.38,BLACK,[.22,.31,.16],-s*.7,7,WOOD);
                    if (theme==='forest') {
                        if ((j+this.offset)%3===1) {
                            this.sphere(x+s*.6,h*.82,z,2.65,2.6,2.1,[.42,.48,.12],FOLIAGE,4,7);
                            this.sphere(x+s*1.8,h*.59,z+.5,1.9,1.6,1.7,[.33,.61,.09],FOLIAGE,3,7);
                        } else for (let k=0; k<3; k++) {
                            this.solid(x+s*.5,h*.31+k*1.52,z,2.5-k*.31,4.0,0,
                                [.21,.27,.12],k===2 ? [.38,.64,.19] : [.55,.20,.14],s*.18,7,FOLIAGE);
                        }
                        this.solid(d,h*.2,z,3.4,8,0,STEEL,BLUE,0,7,FOLIAGE);
                        this.solid(x,-1.7,z+.5,1.35,2.5,0,BLACK,WARM,0,6,FOLIAGE);
                        if (j%3===0) {
                            this.solid(x-s*.9,-.35,z+.73,.12,.76,.62,WHITE,WHITE,0,6,WOOD);
                            this.solid(x-s*.9,.4,z+.73,.12,.27,4.0,NEON,GOLD,0,8,FOLIAGE);
                            this.solid(x-s*.9,.67,z+.73,.48,.35,.08,GOLD,NEON,0,8,FOLIAGE);
                        }
                    } else {
                        for (let k=0; k<2; k++) {
                            const a=x+s*(k-.45)*1.6, b=3.45+h*.15+k*.8;
                            this.solid(a,b,z,2,.95,.53,NEON,[.6,.12,.58],0,6);
                            this.solid(a,b,z,2,-1.35,.15,[.55,.11,.44],STEEL,0,6);
                        }
                    }
                    this.flat(s*(this.w+3),this.level(z)-.26,z,6,3,STEEL,PATH);
                } else if (theme==='ice') {
                    this.solid(x,-3.2,z,1.42,6+rand()*7,0,BLUE,WHITE,s*(rand()*2-.8),6,CRYSTAL);
                    this.solid(d,-3.2,z,3.2,12+rand()*8,0,STEEL,NEON,-s*3,6,CRYSTAL);
                    this.solid(x,-2,z-.9,.95,3+rand()*3,0,WARM,WHITE,-s*.48,6,CRYSTAL);
                    if (j%2) this.solid(x,10,z,1.6,-5,0,BLUE,WHITE,-s*1.4);
                } else if (lava) {
                    const h = 2+rand()*7;
                    this.solid(x,groundY,z,1.12,h,1,BLUE,BLACK,0,6);
                    this.solid(d,groundY,z,2,6+rand()*7,1,STEEL,BLACK,0,6);
                    this.solid(x,groundY+h-.27,z,1.13,.14,1,GOLD,NEON,0,6);
                } else if (water) {
                    for (let i=0; i<5; i++) {
                        this.solid(x+i*.18,-3.2,z-.65+i*.31,.18,2+rand()*4,0,STEEL,WARM,rand()-.5,3);
                    }
                    const fy=1+rand()*4, size=.25+rand()*.45;
                    this.quad(d,fy,z, 0,size,0, -s*size*2,0,0,GOLD, FISH,WHITE,0);
                    this.quad(d+s*size,fy,z, 0,size,0, -s*size,0,0,WARM,FISH,GOLD,0);
                }
                if (!orbit) {
                    for (let i=0; i<4; i++) {
                        const q=.022+rand()*.05;
                        this.front(s*(1.3+rand()*3),rand()*6,z+rand(),q,lava ? q*3:q,
                            theme==='shrine' ? NEON:GOLD,DUST);
                    }
                }
            }
        }
    }
    bay(j,rand) {
        const z=R+j*STRIDE, mid=z+1.5, y=this.level(z), dy=this.level(z+3)-y;
        const h=this.height, w=this.w, theme=this.theme;
        const a=(j+this.offset)%3===0 ? GOLD : NEON;
        const steps=dy ? 5 : 1, decor=(j+this.offset)%4;
        const natural=theme==='forest' || theme==='shrine';
        const material = natural ? PATH : theme==='tomb' ? STONE : theme==='ice' || theme==='reef' ? RIPPLE : FLOOR;
        const base = natural || theme==='tomb' ? STEEL : BLACK;
        for (let t=0; t<steps; t++) {
            const top=y+dy*(t+1)/steps, at=z+3*t/steps;
            this.flat(0,top,at+1.5/steps,w*2,3/steps,base,material);
            if (dy) this.front(0,top-dy/steps,at,w*2,dy/steps,STEEL,0,BLUE);
            if (!natural && theme!=='tomb' && this.road<3) {
                for (const s of SIDES) this.flat(1.16*s,top+.018,at+1.5/steps,.105,3/steps,a,STRIP);
            }
        }
        if (!dy && this.words===1 && j%2===0) {
            this.flat(0,y+.024,mid,2*w-.45,1.92,WHITE,STENCIL);
        } else if (!dy && !natural) {
            if (this.road===3) this.flat(0,y+.01,mid,.13,1.7,a,CHASE);
            if (this.road===4) this.flat(0,y+.01,z+.15,w*2,.09,a,LIGHT);
            if (this.road===5) this.quad(.54,y+.01,z+.37,0,0,2.26,-1.08,0,0,a,ARROWS);
        }
        for (const s of SIDES) {
            const x=s*w;
            this.quad(x,y,z, 0,dy,3, 0,-.52,0, STEEL,0,BLACK);
            if (!this.open) {
                const tomb=theme==='tomb';
                this.quad(x,y-.2,z, 0,dy,3, 0,h+.5,0, tomb ? [.36,.24,.30]:[.16,.11,.12],tomb ? STONE:PANEL, tomb ? [.24,.10,.13]:BLACK);
                if (tomb) {
                    // Tapered sandstone pylons, torches, incised lines and stepped cornices.
                    this.column(x,y-.25,z+.34,h+.2,.35,[.38,.22,.28],MARBLE);
                    for (let k=0; k<3; k++) {
                        this.front(x,y+h-.74+k*.22,z,.83+k*.3,.225,k===1 ? BLUE:WARM,STONE);
                    }
                    this.front(x-s*.26,y+1.13,z-.02,.34,.21,BLACK,0,BLUE);
                    this.solid(x-s*.26,y+1.34,z,.14,.65+rand()*.21,0,GOLD,WHITE,.07,5,FLAME);
                    for (const v of [.43,h-.94]) this.side(x-.025*s,y+v,mid,3,.064,GOLD,LIGHT);
                    if (!dy && this.words!==0) this.side(x-.03*s,y+1.23,mid+.12,2.1,1.04,GOLD,RELIEF);
                } else {
                    this.front(x-.11*s,y-.12,z,.29,h+.32,BLACK,PANEL,STEEL);
                    this.front(x-.11*s,y+.26,z-.015,.17,h-.83,a,STRIP);
                    this.side(x-.24*s,y,z+.13,.26,h,BLUE,0,STEEL);
                    if (this.wall%2===0) this.quad(x,y+h-1,z,-s*.2,0,0,-s*.86,.86,0,a,CHASE);
                    if (this.wall===3) this.side(x-.03*s,y+.08,mid,3,.4,a,WINDOWS);
                }
            } else if (theme==='shrine' && j%2===0) {
                this.solid(x,y-.55,z+.27,.158,4,.84,BLUE,NEON,0,6);
                this.solid(x,y-.35,z+.27,.182,1,1,BLACK,STEEL,0,6);
                    this.front(x*.7,y+2.18,z,.38,.72,WHITE,LANTERN);
                this.front(x*.7,y+2.72,z,.045,.36,BLACK);
            } else if (theme==='reef' || theme==='orbit') {
                const sides=theme==='reef' ? 10 : 4;
                for (let i=0; i<sides; i++) {
                    const p=HALF_PI*i/sides, q=HALF_PI*(i+1)/sides;
                    const u=x*Math.cos(p), v=1.5+w*Math.sin(p);
                    const dx=x*Math.cos(q)-u, dh=1.5+w*Math.sin(q)-v;
                    this.quad(u,y+v,z, dx,dh,0, 0,0,.24, STEEL,PANEL,BLUE);
                    this.quad(u,y+v,z, dx,dh,0, -u*.044,(1.5-v)*.044,0,a,CHASE);
                }
                this.front(x,y-.25,z,.15,1.78,a,STRIP);
            } else if (theme==='forge') {
                this.front(x,y-.6,z,.43,.98,BLACK,0,BLUE);
                if (j%3===0) {
                    this.front(x,y,z,.27,5.1,BLACK,PANEL);
                    this.front(x-s*.08,y,z-.025,.066,4.7,GOLD,CHASE);
                }
            } else if (theme==='forest') {
                for (let i=0; i<6; i++) {
                    this.quad(x,y-.18,z+.5*i, -.16*s,0,0, -rand()*.35*s,rand()*.66+.32,0,BLACK,0,WARM,0);
                }
            }
            if (this.open && !natural) {
                this.quad(x,y,z, 0,dy,3, 0,.22,0, BLACK,PANEL,STEEL);
                this.quad(x-s*.02,y+.24,z, 0,dy,3, 0,.07,0,a,CHASE);
                if (theme==='city' || theme==='orbit') {
                    this.quad(x,y+.27,z, 0,dy,3, 0,.57,0, BLACK,PANEL,STEEL);
                    this.quad(x,y+.85,z, 0,dy,3, 0,.08,0,a,LIGHT);
                }
            }
            const near=x-s*.085;
            if (this.words===0 && j%3!==2) {
                this.quad(near,y+.99,z, 0,dy,3, 0,1.24,0, a,TICKER);
            } else if (!dy && this.words===3 && decor===1) {
                this.side(near,y+1.06,mid,2.8,1.25,NEON,SIGN);
            } else if (theme==='city' || theme==='orbit') {
                if (decor===1) this.side(near,y+.91,mid,1.83,1.83,WHITE,COVER);
                if (decor===3) for (let i=0; i<15; i++) {
                    this.side(near,y+1,mid+(i-7)*.15,.095,.15,a,BAR+i*2,WHITE);
                }
                if (decor===2) this.side(near,y+1.24,mid,-s*1.86,.8,a,ARROWS);
            }
        }
        if (!this.open) {
            this.quad(-w,y+h,z, w*2,0,0, 0,dy,3, STEEL,theme==='tomb'?STONE:PANEL);
            this.front(0,y+h-.25,z,2*w,.26,BLACK,0,STEEL);
            if (theme==='city') {
                const n=1+this.lamps%3;
                for (let i=0; i<n; i++) {
                    this.quad((i-n*.5)*1.62/n,y+h-.05,z+.36, 1.28/n,0,0, 0,dy*.66,2,
                        this.lamps<3?WHITE:a,this.lamps<3?LIGHT:CHASE);
                }
            }
        } else if (theme==='shrine' && j%2===0) {
            this.front(0,y+3.06,z,2*w+.8,.16,BLUE);
            this.front(0,y+3.45,z,2*w+1.64,.26,NEON,0,BLUE);
            this.front(0,y+3.71,z,2*w+1.94,.18,BLACK);
        } else if (theme==='forge' && j%3===0) {
            this.front(0,y+4.6,z,w*2,.5,BLACK);
            for (let k=-3; k<=3; k++) this.front(k*.48,y+4.54,z-.01,.25,.13,GOLD,CHASE);
        }
    }
    box(x,y,z,w,h,d,ink,kind=MARBLE,top=ink) {
        this.front(x,y,z-d/2,w,h,ink,kind,top);
        this.front(x,y,z+d/2,w,h,ink,kind,top);
        this.quad(x-w/2,y,z-d/2,0,0,d,0,h,0,ink,kind,top);
        this.quad(x+w/2,y,z-d/2,0,0,d,0,h,0,ink,kind,top);
        this.flat(x,y+h,z,w,d,top,kind);
    }
    // A solid arch has a front, an inner edge and a continuous outer crown.
    archway(x,y,z,r,thickness,ink,material=MARBLE,segments=12) {
        for (let i=0; i<segments; i++) {
            const a=i*Math.PI/segments, b=(i+1)*Math.PI/segments;
            const ax=Math.cos(a), ay=Math.sin(a), bx=Math.cos(b), by=Math.sin(b);
            const outer=r+thickness;
            this.quad(x+r*ax,y+r*ay,z,r*(bx-ax),r*(by-ay),0,
                thickness*(ax+bx)*.5,thickness*(ay+by)*.5,0,ink,material,WHITE,outer/r);
            this.quad(x+r*ax,y+r*ay,z,r*(bx-ax),r*(by-ay),0,
                0,0,.4,STEEL,material,ink);
        }
    }
    column(x,y,z,h,r,ink=STEEL,material=MARBLE) {
        this.box(x,y,z,r*2.7,.32,r*2.7,ink,material,WHITE);
        this.solid(x,y+.32,z,r*1.17,.23,.84,ink,WHITE,0,10,material);
        this.solid(x,y+.55,z,r,h-1.15,.84,ink,WHITE,0,10,material);
        this.solid(x,y+h-.6,z,r*.84,.28,1.35,ink,WHITE,0,10,material);
        this.box(x,y+h-.32,z,r*2.7,.32,r*2.7,ink,material,WHITE);
    }
    sphere(x,y,z,rx,ry,rz,ink,material=0,rings=5,sides=8) {
        for (let k=0;k<rings;k++) {
            const a=-HALF_PI+Math.PI*k/rings, b=-HALF_PI+Math.PI*(k+1)/rings;
            const ra=Math.max(.001,Math.cos(a)), rb=Math.max(.001,Math.cos(b));
            for (let i=0;i<sides;i++) {
                const u=i*Math.PI*2/sides, v=(i+1)*Math.PI*2/sides;
                const dx=rx*Math.cos(u), dz=rz*Math.sin(u), ex=rx*Math.cos(v), ez=rz*Math.sin(v);
                this.quad(x+dx*ra,y+ry*Math.sin(a),z+dz*ra,(ex-dx)*ra,0,(ez-dz)*ra,
                    (dx+ex)*(rb-ra)*.5,ry*(Math.sin(b)-Math.sin(a)),(dz+ez)*(rb-ra)*.5,
                    ink,material,ink,rb/ra);
            }
        }
    }
    // Surreal encounters are infrequent, batched sculptures. The vertex shader
    // opens a crystalline frog into its full form and turns geckos in the sky.
    frog(x,y,z) {
        this.pivot=[x,y+.8,z];
        const k=MORPH;
        this.sphere(x,y+.82,z,.83,.62,.75,NEON,k,5,9);
        this.sphere(x,y+1.23,z-.46,.69,.38,.50,NEON,k,4,8);
        for (const s of SIDES) {
            this.sphere(x+s*.43,y+1.57,z-.64,.27,.25,.25,WHITE,k,4,7);
            this.sphere(x+s*.43,y+1.59,z-.86,.12,.15,.07,BLACK,k,3,7);
            this.sphere(x+s*.84,y+.42,z+.05,.53,.26,.56,GOLD,k,4,8);
            this.sphere(x+s*.56,y+.21,z-.72,.30,.15,.45,NEON,k,3,7);
        }
        this.pivot=null;
    }
    gecko(x,y,z,s) {
        this.pivot=[x,y,z];
        const k=LIZARD, color=s===1?NEON:GOLD;
        this.sphere(x,y,z,.35,.28,1.33,color,k,4,8);
        this.sphere(x,y+.08,z-1.23,.43,.32,.50,color,k,4,8);
        this.sphere(x+.20,y,z+1.55,.18,.17,.80,color,k,3,6);
        for (const side of SIDES) for (const d of [-.65,.72]) {
            this.sphere(x+side*.48,y-.10,z+d,.52,.11,.14,color,k,3,6);
            this.sphere(x+side*.9,y-.12,z+d-.22,.13,.10,.34,color,k,3,6);
        }
        this.pivot=null;
    }
    monument(rand,y,z,h) {
        const theme=this.theme, back=z+R-1.4;
        const stone=[.34,.22,.33], dark=[.10,.09,.07], light=[.40,.26,.56];
        if (theme==='tomb') {
            // Twin stylized guardians, carved monolith and layered stone cornices.
            for (const s of SIDES) {
                const x=s*4.5;
                this.box(x,y,back,2.4,.65,2.3,stone,STONE,light);
                this.box(x,y+.65,back,1.85,.35,1.8,light,MARBLE);
                this.solid(x,y+1,back,.71,2.7,.85,stone,light,0,8,MARBLE);
                this.solid(x,y+3.7,back,1.03,1.1,.56,stone,light,0,8,MARBLE);
                this.sphere(x,y+5.33,back,.58,.72,.56,light,MARBLE,5,10);
                this.front(x,y+5.0,back-.54,.93,.12,GOLD,RELIEF);
                this.box(x,y+5.7,back,.9,.42,.8,light,MARBLE);
            }
            this.archway(0,y+3.3,back-.5,3.8,.65,GOLD,STONE,16);
            for (let i=0;i<5;i++) this.front(0,y+8.1+i*.36,back,8.5-i*.8,.32,stone,STONE,light);
        } else if (theme==='forest' || theme==='shrine') {
            for (const s of SIDES) {
                const x=s*5.2;
                this.solid(x,y,back,1.07,h*.79,.35,dark,stone,-s*.85,10,WOOD);
                for (let k=0;k<3;k++) {
                    const branch=x+s*(k-1)*1.2;
                    this.solid(branch,y+h*.51+k*.68,back-1,2.55,3.8,.12,STEEL,light,-s*.3,8,FOLIAGE);
                }
                if (theme==='shrine') {
                    this.box(x,y,back-2.8,.48,5.6,.48,NEON,WOOD,light);
                    this.front(x,y+3.8,back-3.1,.65,1.12,WHITE,LANTERN);
                    this.box(x,y+5.35,back-2.8,1.25,.25,.96,BLACK,WOOD);
                } else {
                    this.solid(x,y,back-3.0,.2,1.7,.62,stone,light,0,7,WOOD);
                    this.solid(x,y+1.5,back-3.0,.25,.9,2.8,NEON,GOLD,0,9,FOLIAGE);
                    this.solid(x,y+2.4,back-3.0,.70,.46,.05,GOLD,NEON,0,9,FOLIAGE);
                }
            }
            if (theme==='shrine') {
                this.box(0,y+5.7,back-2.8,12,.48,.62,NEON,WOOD,light);
                this.box(0,y+6.6,back-2.8,13,.35,.74,BLACK,WOOD);
            } else {
                this.front(0,y+5.2,back+1,7,7,GOLD,ORB);
            }
        } else if (theme==='ice' || theme==='forge') {
            for (const s of SIDES) for (let k=0;k<3;k++) {
                const x=s*(4.4+k*.7), zz=back-k*1.4;
                const r=.8+rand()*.65, height=3.7+rand()*5.4;
                if (theme==='ice') {
                    this.solid(x,y,zz,r,height*.75,.65,STEEL,WHITE,s*.4,6,CRYSTAL);
                    this.solid(x+s*.4,y+height*.75,zz,r*.65,height*.25,0,WHITE,NEON,s*.4,6,CRYSTAL);
                } else {
                    this.solid(x,y,zz,r,height,.82,dark,stone,0,6,STONE);
                    this.solid(x,y+height*.66,zz,r*.9,.16,.95,GOLD,NEON,0,7,LIGHT);
                }
            }
            this.archway(0,y+3.3,back,4.5,.4,GOLD,theme==='ice'?CRYSTAL:PANEL,16);
        } else if (theme==='reef') {
            for (const s of SIDES) {
                for (let k=0;k<5;k++) {
                    this.solid(s*(3.9+k*.46),y,back-k*.5,.34,2+rand()*4,.2,STEEL,
                        k%2 ? NEON:GOLD,s*(rand()-.5),6,CRYSTAL);
                }
                const x=s*4.5;
                this.sphere(x,y+5.7,back-1,1.35,.8,1.1,NEON,CRYSTAL,5,12);
                for (let j=0;j<6;j++) this.solid(x+(j-2.5)*.30,y+5.5,back-1,.055,-2.1-rand(),.4,GOLD,NEON,Math.sin(j)*.25,4,LIGHT);
            }
            this.archway(0,y+3.6,back-.5,4.5,.36,NEON,CRYSTAL,22);
        } else {
            // Observation deck or urban atrium. A large planetary disc and
            // concentric rings give the view an unmistakable focal point.
            this.front(0,y+4.4,back+.4,8.4,8.4,theme==='orbit'?GOLD:NEON,ORB);
            for (let k=0;k<3;k++) this.archway(0,y+4.3,back-1.4+k*.20,3.6+k*.9,.15,
                k%2?GOLD:NEON,CHASE,20);
            for (const s of SIDES) {
                this.column(s*5.6,y,back-2.7,h*.77,.32,STEEL,PANEL);
                this.side(s*6.92,y+2.2,back-1.2,3.2,3.2,WHITE,COVER);
            }
        }
        if (this.event==='frog') {
            this.box(-this.turn*4.2,y,z+2.9,2.1,1.15,2.1,stone,MARBLE);
            this.frog(-this.turn*4.2,y+1.16,z+2.9);
        }
        if (this.event==='geckos') {
            this.gecko(-3.9,y+6.6,back-1.8,-1);
            this.gecko(4.2,y+5.9,back-1.5,1);
        }
    }
    throughRoom(rand,exit) {
        const z=this.end,y=this.rise,r=R,h=11+rand()*5;
        const closed=!this.open, natural=this.theme==='forest'||this.theme==='shrine';
        const material=closed?MARBLE:PANEL, stone=[.34,.20,.24];
        this.flat(0,y,z,r*2,r*2,stone,natural?PATH:MARBLE);
        for (const s of SIDES) {
            this.side(s*r,y,z,2*r,h,closed?stone:BLACK,closed?material:SKY);
            for (const [at,width] of [[z-r,this.w],[z+r,exit]]) {
                this.front(s*(r+width)/2,y,at,r-width,h,closed?stone:BLACK,closed?material:SKY);
                if (s===1) this.front(0,y+4.8,at,width*2,h-4.8,closed?stone:BLACK,closed?material:SKY);
            }
            if (natural || this.theme==='ice') {
                this.solid(s*5.1,y,z,1.8,h*.64,.22,STEEL,WHITE,s*.4,9,natural?WOOD:CRYSTAL);
                this.sphere(s*5.25,y+h*.68,z,2.4,2.5,2.4,NEON,natural?FOLIAGE:CRYSTAL,5,9);
            } else {
                for (const d of [-4,0,4]) this.column(s*5.45,y,z+d,h*.60,.45,stone,material);
                this.flat(s*4.5,y+.02,z,3.8,10,BLUE,WATER);
            }
            this.side(s*(r-.11),y+1.15,z,4.0,4.0,WHITE,COVER);
            this.side(s*(r-.15),y+5.25,z,7.6,2.15,NEON,FLOATING);
        }
        this.flat(0,y+h,z,r*2,r*2,closed?stone:BLACK,closed?MARBLE:SKY);
        // A succession of high vaults with a circular skylight and a lyric
        // hanging in the air over the far doorway.
        for (const d of [-4,0,4]) this.archway(0,y+5.2,z+d,5.25,.48,stone,material,20);
        this.front(0,y+5.1,z+r-.38,10.8,3.12,WHITE,FLOATING);
        if (this.open) this.front(0,y+8.9,z+r-.16,6.1,6.1,GOLD,ORB);
        this.flat(0,y+.045,z-.4,5.6,3.2,WHITE,STENCIL);
        if (this.event==='frog') {
            this.box(-4.6,y,z+1.8,2.65,1.15,2.65,stone,MARBLE);
            this.frog(-4.6,y+1.16,z+1.8);
        } else if (this.event==='geckos') {
            this.gecko(4.5,y+6.6,z+3.4,1);
            this.gecko(-4.5,y+7.8,z+1.5,-1);
        }
    }
    room(rand,exit) {
        const z=this.end, y=this.rise, t=this.turn, h=10+rand()*4.4, r=R;
        const isStone=this.theme==='tomb', natural=this.theme==='forest'||this.theme==='shrine';
        const closed=isStone || !this.open;
        const wall=isStone ? STONE : closed ? MARBLE : SKY;
        const stone=[.35,.19,.30], dark=[.10,.08,.08];
        this.flat(0,y,z,2*r,2*r,closed?stone:STEEL,natural?PATH:isStone?MARBLE:FLOOR);
        if (closed) this.flat(0,y+h,z,2*r,2*r,stone,MARBLE);
        else this.flat(0,y+h+8,z,2*r,2*r,BLACK,SKY);
        this.front(0,y,z+r,2*r,closed?h:h+8,closed?stone:BLACK,wall,BLACK);
        this.side(-r*t,y,z,2*r,closed?h:h+8,closed?stone:BLACK,wall,BLACK);
        // Full door wall at entry and exit, with a large opening connecting
        // the adjacent module. Different widths are accommodated at the seam.
        for (const s of SIDES) {
            this.front(s*(r+this.w)/2,y,z-r,r-this.w,h,stone,wall,BLACK);
            this.side(r*t,y,z+s*(r+exit)/2,r-exit,h,stone,wall,BLACK);
            this.column(s*(this.w+.38),y,z-r+.38,4.5,.28,stone,closed?MARBLE:PANEL);
            this.side((r-.032)*t,y,z+s*(exit+.07),.16,4.3,GOLD,STRIP);
            this.column(s*5.8,y,z+5.15,h*.77,.45,stone,closed?MARBLE:PANEL);
        }
        this.side(r*t,y+4.4,z,2*exit,h-4.4,stone,wall,BLACK);
        this.side((r-.035)*t,y+4.4,z,2*exit+.32,.1,GOLD,LIGHT);
        this.front(0,y+4.4,z-r,2*this.w,h-4.4,stone,wall,BLACK);
        if (!closed) {
            this.front(0,y+h,z-r,2*r,8,BLACK,SKY);
            this.front(0,y+h,z+r,2*r,8,BLACK,SKY);
            this.side(r*t,y+h,z,2*r,8,BLACK,SKY);
        }
        const signZ=z+r-2.3;
        // A wide, architectural lyric marquee with a second layer of framing.
        if (natural || this.theme==='orbit' || this.words===2) {
            this.front(0,y+1.7,signZ-.01,9.0,2.5,WHITE,FLOATING);
        } else {
            this.box(0,y+1.35,signZ+.24,9.3,2.9,.45,dark,MARBLE);
            this.front(0,y+1.52,signZ-.01,8.95,2.53,WHITE,SIGN);
            this.front(0,y+1.39,signZ-.025,9.1,.035,GOLD,LIGHT);
            this.front(0,y+4.19,signZ-.025,9.1,.035,GOLD,LIGHT);
        }
        this.front(0,y+.34,signZ-.05,t*2.35,.67,GOLD,ARROWS);
        if (!natural) this.side(-(r-.10)*t,y+1.1,z,4.25,4.25,WHITE,COVER);
        this.monument(rand,y,z,h);
        if (natural || this.theme==='reef') {
            this.flat(-t*4.45,y+.012,z+.9,3.0,8.0,BLUE,WATER);
        }
        for (let k=0;k<3;k++) {
            const d=1.6+k*2.3;
            this.flat(0,y+.025,z-r+d,2*this.w-.2,.09,NEON,CHASE);
        }
        // Floor inlays and a long floating text frieze. All signs share the
        // same track-local lyric texture and update together.
        this.flat(0,y+.035,z-3.3,5.1,2.0,WHITE,STENCIL);
        for (const s of SIDES) {
            this.front(s*4.7,y+6.3,signZ+.02,.08,4.5,NEON,STRIP);
        }
    }
}

function lengthOf(id, seed) {
    const n = Math.imul((id>>1) ^ seed, 0x45d9f3b) >>> 0;
    const first = 6 + (n%5)*2;
    return id%2 ? PAIR-first : first;
}
function tint(target, hue) {
    for (let i=0; i<3; i++) {
        const x = ((hue / 60 + 6 - i*2) % 6);
        target[i] = .08 + .92 * clamp(Math.abs(x-3)-1);
    }
}

const screenVertex = `attribute vec2 position; varying vec2 uv;
    void main() { uv=position*.5+.5; gl_Position=vec4(position,0.,1.); }`;
const bloomFragment = `
precision mediump float;
varying vec2 uv;
uniform sampler2D image;
uniform vec2 pixel;
void main() {
    vec3 c = (texture2D(image,uv+pixel*vec2(-1.,-1.)).rgb +
              texture2D(image,uv+pixel*vec2(1.,-1.)).rgb +
              texture2D(image,uv+pixel*vec2(-1.,1.)).rgb +
              texture2D(image,uv+pixel*vec2(1.,1.)).rgb)*.25;
    float brightness = max(max(c.r,c.g),c.b);
    gl_FragColor=vec4(c*smoothstep(.57,.94,brightness),1.);
}`;
const compositeFragment = `
precision mediump float;
varying vec2 uv;
uniform sampler2D image, bloom, caption;
uniform vec2 bloomPixel;
uniform vec4 captionRect;
uniform float glow, dream, clock, atmosphere;
void main() {
    vec2 p=uv-.5;
    vec2 wobble=vec2(sin(p.y*18.+clock*2.),cos(p.x*17.-clock*1.6))*dream*.009;
    vec2 st=uv+wobble;
    vec3 c=texture2D(image,st).rgb;
    vec3 b=texture2D(bloom,st).rgb*.26;
    b += texture2D(bloom,st+vec2(bloomPixel.x*2.2,0.)).rgb*.185;
    b += texture2D(bloom,st-vec2(bloomPixel.x*2.2,0.)).rgb*.185;
    b += texture2D(bloom,st+vec2(0.,bloomPixel.y*2.2)).rgb*.185;
    b += texture2D(bloom,st-vec2(0.,bloomPixel.y*2.2)).rgb*.185;
    c += b*glow;
    // Broad, very subtle shafts of scattered light in outdoor worlds.
    float rays = .5+.5*sin((uv.x-.31-uv.y*.65)*16.);
    c += vec3(.2,.25,.24)*pow(rays,7.)*pow(uv.y,2.)*atmosphere;
    // Occasional prismatic light separation during a surreal encounter.
    c.r += dream*b.g*.16;
    c.b += dream*b.r*.24;
    if (dream>.02) {
        vec2 q=vec2(p.x,p.y-.17);
        float angle=atan(q.y,q.x);
        float radius=length(q);
        float halo=1.-smoothstep(.012,.036,abs(radius-.27-.055*cos(angle*6.+clock*.44)));
        vec3 iris=.5+.5*cos(vec3(0.,2.094,4.188)+angle*3.+clock*.75);
        c+=iris*halo*dream*.10*max(0.,uv.y-.18);
    }
    vec2 label=(uv-captionRect.xy)/captionRect.zw;
    if (label.x>=0. && label.y>=0. && label.x<=1. && label.y<=1.) {
        vec4 titles=texture2D(caption,label);
        c=mix(c,titles.rgb,titles.a);
    }
    gl_FragColor=vec4(clamp(c,0.,1.),1.);
}`;

class RenderSurface {
    constructor(renderer,depth) {
        this.renderer=renderer;
        const gl=this.gl=renderer.gl;
        this.framebuffer=gl.createFramebuffer();
        this.depth=depth ? gl.createRenderbuffer() : null;
        this.color=new OGL.Texture(gl,{generateMipmaps:false,minFilter:gl.LINEAR,magFilter:gl.LINEAR,flipY:false});
        if (!renderer.isWebgl2) this.color.state.wrapR=this.color.wrapR;
    }
    resize(w,h) {
        if (w===this.w && h===this.h) return;
        const gl=this.gl;
        this.w=w; this.h=h;
        this.color.width=w; this.color.height=h; this.color.needsUpdate=true;
        this.color.update();
        this.bind();
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.color.texture,0);
        if (this.depth) {
            gl.bindRenderbuffer(gl.RENDERBUFFER,this.depth);
            gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);
            gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,this.depth);
        }
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error('Maze framebuffer unavailable');
        this.renderer.bindFramebuffer();
    }
    bind() {
        this.renderer.bindFramebuffer({buffer:this.framebuffer});
        this.renderer.setViewport(this.w,this.h);
    }
    dispose() {
        this.gl.deleteFramebuffer(this.framebuffer);
        this.gl.deleteTexture(this.color.texture);
        if (this.depth) this.gl.deleteRenderbuffer(this.depth);
    }
}

function wrapCaption(g,text,width) {
    const lines=[];
    let line='';
    for (const word of text.trim().split(/\s+/)) {
        const next=line ? line+' '+word : word;
        if (line && g.measureText(next).width>width) {
            lines.push(line); line=word;
        } else line=next;
    }
    if (line) lines.push(line);
    return lines;
}

function paintCaption(tex,cover,track,label,hasLyrics,w,h,theme) {
    const g=tex.image.getContext('2d');
    g.setTransform(1024/w,0,0,512/h,0,0);
    g.clearRect(0,0,w,h);
    const shade=g.createLinearGradient(0,0,0,h);
    shade.addColorStop(0,'rgba(8,10,19,0)');
    shade.addColorStop(.31,'rgba(8,10,19,.57)');
    shade.addColorStop(.74,'rgba(8,10,19,.69)');
    shade.addColorStop(1,'rgba(8,10,19,0)');
    const side=g.createLinearGradient(0,0,w,0);
    side.addColorStop(0,'rgba(0,0,0,0)');
    side.addColorStop(.14,'rgba(0,0,0,1)');
    side.addColorStop(.86,'rgba(0,0,0,1)');
    side.addColorStop(1,'rgba(0,0,0,0)');
    g.fillStyle=shade;g.fillRect(0,0,w,h);
    g.globalCompositeOperation='destination-in'; g.fillStyle=side; g.fillRect(0,0,w,h);
    g.globalCompositeOperation='source-over';
    const font=theme==='tomb'||theme==='shrine' ? 'Georgia, serif':'system-ui, sans-serif';
    const size=clamp(w*.051,23,42), lyricArea=h-68;
    g.textBaseline='middle';g.textAlign='center';
    let actual=size,lines=[];
    do {
        g.font='700 '+actual+'px '+font;
        lines=wrapCaption(g,label,w-35);
        if (lines.length*actual*1.24<=lyricArea-8 || actual<=12) break;
        actual-=1;
    } while (true);
    g.shadowColor='rgba(0,0,0,.9)';g.shadowBlur=15;
    g.lineJoin='round';g.lineWidth=2.2;g.strokeStyle='rgba(9,12,22,.58)';
    g.fillStyle='#fff9f0';
    for (let i=0;i<lines.length;i++) {
        const y=lyricArea*.65+(i-(lines.length-1)/2)*actual*1.24;
        g.strokeText(lines[i],w/2,y,w-30);g.fillText(lines[i],w/2,y,w-30);
    }
    g.shadowBlur=0;
    // Small persistent album signature. The full cover is also used in world.
    const artSize=48, gap=12, title=track.title||'Furumusic', artist=track.artist||track.release||'';
    const headline=hasLyrics?title:artist||title;
    const byline=hasLyrics?artist:'';
    g.font='600 14px system-ui, sans-serif';
    const tw=Math.min(w-94,Math.max(g.measureText(headline).width,g.measureText(byline).width)+4);
    const left=(w-(artSize+gap+tw))/2, top=h-61;
    g.fillStyle='rgba(6,10,18,.84)';g.fillRect(left-3,top-3,artSize+6,artSize+6);
    g.drawImage(cover.image,left,top,artSize,artSize);
    g.textAlign='left'; g.fillStyle='#f8f6f1';
    g.fillText(headline,left+artSize+gap,top+(byline?14:24),tw);
    g.font='13px system-ui, sans-serif';g.fillStyle='#e7e4dc';
    if (byline) g.fillText(byline,left+artSize+gap,top+33,tw);
    tex.needsUpdate=true;
}

FurumiViz.register({
    id:'maze', name:{en:'Maze', ru:'Лабиринт'},
    create({canvas}) {
        const renderer = new OGL.Renderer({canvas, powerPreference:'low-power'});
        // OGL writes pixel sizes inline. Let the responsive player own CSS and DPR.
        canvas.style.removeProperty('width'); canvas.style.removeProperty('height');
        const gl = renderer.gl;
        if (!renderer.createVertexArray || !renderer.vertexAttribDivisor) throw Error('WebGL extensions unavailable');
        const primary = new Float32Array(3), accent = new Float32Array(3), bands = new Array(31).fill(0);
        const eye = new Float32Array(3), facing = new Float32Array(2), lens = new Float32Array(2);
        const pixel = new Float32Array(2), scale = new Float32Array(2);
        const artwork = texture(gl,256,256), metal = texture(gl,256,256,true);
        const bank = new Float32Array([1,0]), pitch = new Float32Array([1,0]);
        const sun = new Float32Array([.48,.78,-.39]);
        paintMetal(metal);
        const uniforms = {
            eye:{value:eye}, facing:{value:facing}, lens:{value:lens}, pixel:{value:pixel},
            primary:{value:primary}, accent:{value:accent}, bands:{value:bands},
            lettering:{value:null}, artwork:{value:artwork}, metal:{value:metal},
            bank:{value:bank}, pitch:{value:pitch}, sun:{value:sun}, haze:{value:null}, clock:{value:0}, scroll:{value:0}, flicker:{value:0},
            pulse:{value:0}, bass:{value:0}, air:{value:0}, realm:{value:0}
        };
        const program = new OGL.Program(gl, {vertex, fragment, cullFace:null, uniforms});
        const gate = new OGL.Program(gl, {
            vertex:`attribute vec2 position; varying vec2 point;
                void main() { point=position; gl_Position=vec4(position,0.,1.); }`,
            fragment:gateFragment, transparent:true, depthTest:false, depthWrite:false, cullFace:null,
            uniforms:{primary:{value:primary},accent:{value:accent},scale:{value:scale},progress:{value:0}}
        });
        if (!program.attributeLocations || !gate.attributeLocations) throw Error('Maze shader unavailable');
        const screen = new OGL.Geometry(gl,{position:{size:2,data:new Float32Array([-1,-1,3,-1,-1,3])}});
        const surface=new RenderSurface(renderer,true), bloom=new RenderSurface(renderer,false);
        const caption=texture(gl,1024,512);
        const bloomPixel=new Float32Array(2), captionRect=new Float32Array([0,0,1,1]);
        const bloomPass=new OGL.Program(gl,{vertex:screenVertex,fragment:bloomFragment,cullFace:null,depthTest:false,depthWrite:false,
            uniforms:{image:{value:surface.color},pixel:{value:pixel}}});
        const composite=new OGL.Program(gl,{vertex:screenVertex,fragment:compositeFragment,cullFace:null,depthTest:false,depthWrite:false,
            uniforms:{image:{value:surface.color},bloom:{value:bloom.color},caption:{value:caption},
                bloomPixel:{value:bloomPixel},captionRect:{value:captionRect},glow:{value:.52},
                dream:{value:0},clock:{value:0},atmosphere:{value:0}}});
        if (!bloomPass.attributeLocations || !composite.attributeLocations) throw Error('Maze post-processing unavailable');
        const bloomDraw={program:bloomPass}, compositeDraw={program:composite};
        const sections = [new Section(gl), new Section(gl)];
        const normalDraw = {program}, gateDraw = {program:gate};
        let key = null, announced = null, seed = 0, art, text, artist, step = 0, rate = PACE, position = -1;
        let section, next, x=0, y=0, z=0, yaw=0, transition=1, dirty=true, reduced=false;
        let labelWidth=0,labelHeight=0,captionDirty=true,lastTheme='';

        function updateTrack(track) {
            if (key !== track.key) {
                key = track.key;
                seed = hash(key || track.title);
                sections[0].id = sections[1].id = -1;
                position = -1; rate = PACE;
                artist = track.artist || track.release || 'FURUMI';
                art = text = undefined;
                captionDirty=true;
            }
            if (art !== track.art) {
                art = track.art;
                const p = track.palette;
                tint(primary, p.hue);
                const separation = Math.abs(p.hue-p.hue2);
                tint(accent, Math.min(separation,360-separation)<45 ? p.hue+150 : p.hue2);
                paintCover(artwork,track);
                captionDirty=true;
                for (const part of sections) part.tinted=false;
                dirty = true;
            }
        }

        function move(f) {
            const a = f.audio, pb = f.playback;
            const elapsed = pb.position - position;
            const locked = !pb.remote && a.live && a.confidence>.12;
            if (position<0 || Math.abs(elapsed)>.5 || elapsed<-.04) {
                step = pb.position * PACE;
            } else if (pb.playing && elapsed>0) {
                const pace = locked ? clamp(1.35/a.period,2.4,2.8) : PACE;
                rate = damp(rate,pace + .15*a.energy,2,elapsed);
                step += elapsed * rate;
                if (locked) {
                    const error = a.phase - step;
                    step += (error - Math.round(error)) * elapsed*.44;
                }
            }
            position = pb.position;
            const b = f.reduced ? 1 : step;
            let id = Math.floor(b/PAIR)*2, at = b%PAIR;
            let length = lengthOf(id,seed);
            if (at>=length) { at-=length; length=PAIR-length; id++; }
            section = sections[id%2]; next = sections[1-id%2];
            if (section.id!==id) section.build(id,seed,length);
            if (next.id!==id+1) next.build(id+1,seed,lengthOf(id+1,seed));
            const approach=clamp(at/(length-TURN));
            const turn=clamp((at-length+TURN)/TURN);
            const angle=HALF_PI*turn;
            x = section.straight?0:section.turn*R*(1-Math.cos(angle));
            z = R + STRIDE*(length-TURN)*(approach+.105*Math.sin(Math.PI*approach)) +
                (section.straight?2*R*turn:R*Math.sin(angle));
            const stride = f.reduced ? 0 : Math.sin(step*Math.PI);
            y = section.level(z)+1.79 - .027*stride*stride;
            // Look ahead at the centerpiece before turning into the next realm.
            yaw = section.straight?0:section.turn*(angle - .08*Math.sin(angle*4));
            const lean = (section.straight?0:section.turn*.041*Math.sin(angle*2)) + stride*.003;
            bank[0]=Math.cos(lean); bank[1]=Math.sin(lean);
            const tilt=f.reduced ? .025 : .035 + .09*Math.sin(Math.PI*clamp((approach-.48)/.52)) +
                .06*Math.sin(Math.PI*turn);
            pitch[0]=Math.cos(tilt); pitch[1]=Math.sin(tilt);
            x += .045*stride*Math.cos(yaw);
            z -= .045*stride*Math.sin(yaw);
            uniforms.clock.value = f.reduced ? 0 : pb.position;
        }
        function draw(part, px, py, pz, angle) {
            if (!part.tinted) {
                tint(part.primary,part.zone.main+part.shift);
                tint(part.accent,part.zone.trim+part.shift);
                const album = part.theme==='city' ? .66 : .10;
                for (let i=0; i<3; i++) {
                    part.primary[i] += (primary[i]-part.primary[i])*album;
                    part.accent[i] += (accent[i]-part.accent[i])*album;
                    part.haze[i] = part.theme==='city' ? primary[i]*.12+accent[i]*.065+.035 : part.zone.haze[i];
                }
                part.tinted=true;
            }
            if (part.label!==text) {
                paintSign(part.sign,text,artist,part.face);
                part.label=text;
            }
            uniforms.haze.value=part.haze;
            uniforms.realm.value=ZONES.indexOf(part.zone);
            uniforms.primary.value=part.primary;
            uniforms.accent.value=part.accent;
            uniforms.lettering.value=part.sign;
            uniforms.scroll.value=part.scroll;
            uniforms.flicker.value=reduced ? 0 : part.flicker;
            eye[0]=px; eye[1]=py; eye[2]=pz;
            facing[0]=Math.sin(angle); facing[1]=Math.cos(angle);
            program.use();
            part.mesh.draw(normalDraw);
        }
        return {
            gl,
            resize(w,h,dpr,f) {
                const aspect=w/h, focal=Math.min(1.53,1.52*aspect);
                lens[0]=focal/aspect; lens[1]=focal;
                scale[0]=Math.min(1,aspect); scale[1]=Math.min(1,1/aspect);
                const radius = Math.max(1,(scale[0]+scale[1])*Math.SQRT1_2);
                scale[0]/=radius; scale[1]/=radius;
                pixel[0]=1/canvas.width; pixel[1]=1/canvas.height;
                surface.resize(canvas.width,canvas.height);
                bloom.resize(Math.max(1,Math.round(canvas.width/4)),Math.max(1,Math.round(canvas.height/4)));
                bloomPixel[0]=1/bloom.w;bloomPixel[1]=1/bloom.h;
                labelWidth=Math.min(860,w*.96);
                labelHeight=Math.min(w<600?190:206,Math.max(52,(f.stage.bottom-f.stage.top)*.40));
                const y=Math.max(f.stage.top,f.stage.bottom-labelHeight-5);
                captionRect[0]=(w-labelWidth)/2/w;
                captionRect[1]=1-(y+labelHeight)/h;
                captionRect[2]=labelWidth/w;captionRect[3]=labelHeight/h;
                captionDirty=true;
                renderer.setViewport(canvas.width,canvas.height);
                dirty=true;
            },
            onTrack(f) {
                if (announced && f.track.key && announced!==f.track.key && !f.reduced) transition=0;
                announced=f.track.key;
                dirty=true;
            },
            frame(ctx,f) {
                const pb=f.playback, a=f.audio;
                if (reduced!==f.reduced) { reduced=f.reduced; dirty=true; }
                if (transition<1) dirty=true;
                transition = reduced ? 1 : Math.min(1,transition+f.dt*.78);
                if (transition>=.5 || !section) {
                    updateTrack(f.track);
                    const label = f.lyrics.line?.text || f.track.title || f.track.artist || 'FURUMI';
                    if (text!==label) {
                        text=label;
                        captionDirty=true;
                        dirty=true;
                    }
                    if (!dirty && transition===1 && (reduced || (!pb.playing && position===pb.position))) return;
                    move(f);
                    if (lastTheme!==section.theme) {
                        lastTheme=section.theme;
                        captionDirty=true;
                    }
                    const audio = pb.playing && !reduced;
                    uniforms.pulse.value = audio ? a.pulse : 0;
                    uniforms.bass.value = audio ? a.bass : .12;
                    uniforms.air.value = audio ? a.treble : 0;
                    for (let i=0; i<31; i++) {
                        bands[i] = audio && !pb.remote ? a.bands[i] : .38+.25*Math.sin(i*3+uniforms.pulse.value);
                    }
                }
                if (captionDirty && section) {
                    paintCaption(caption,artwork,f.track,text||f.track.title,!!f.lyrics.line,labelWidth,labelHeight,section.theme);
                    captionDirty=false;
                }
                dirty=false;
                surface.bind();
                renderer.setDepthMask(true);
                gl.clearColor(.027,.024,.061,1);
                gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
                draw(section,x,y,z,yaw);
                if (z>section.end-R-4) {
                    const t=section.turn;
                    if (section.straight) draw(next,x,y-section.rise,z-section.end,yaw);
                    else draw(next,t*(section.end-z),y-section.rise,t*x,yaw-t*HALF_PI);
                }
                if (transition<1) {
                    gate.uniforms.progress.value=transition;
                    gate.use(); screen.draw(gateDraw);
                }
                bloom.bind();
                bloomPass.use();screen.draw(bloomDraw);
                renderer.bindFramebuffer();
                renderer.setViewport(canvas.width,canvas.height);
                composite.uniforms.glow.value=f.quality<.60?.24:.42;
                const dream=!reduced && section.event
                    ? Math.max(0,Math.sin(z/section.end*Math.PI))*.72 : 0;
                composite.uniforms.dream.value=dream;
                composite.uniforms.clock.value=reduced?0:pb.position;
                composite.uniforms.atmosphere.value=section.theme==='reef'||section.theme==='forest'||section.theme==='ice'?.6:0;
                composite.use();screen.draw(compositeDraw);
            },
            stats() { return 'Maze '+section?.theme+' '+canvas.width+'×'+canvas.height+' #'+section?.id; },
            dispose() {
                for (const part of sections) part.mesh.remove();
                screen.remove();
                surface.dispose();bloom.dispose();
                for (const tex of [sections[0].sign,sections[1].sign,artwork,metal,caption]) gl.deleteTexture(tex.texture);
                for (const p of [program,gate,bloomPass,composite]) {
                    gl.deleteShader(p.vertexShader); gl.deleteShader(p.fragmentShader);
                    p.remove();
                }
                gl.getExtension('WEBGL_lose_context')?.loseContext();
            }
        };
    }
});
})();
