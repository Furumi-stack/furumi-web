/* global FurumiViz, OGL */
// Maze. Each section is a straight passage followed by a quarter-circle turn.
// Coordinates are local to the passage: +Z forward, +X right, +Y up.
(() => {
'use strict';
const {clamp, damp, hash, mulberry32} = FurumiViz.util;
const HALF_PI = Math.PI / 2;
// Four steps per second at rest. Each pair of sections spans twenty steps.
const R = 4, STRIDE = 3, TURN = 2, PAIR = 20, PACE = 4;
const FLOOR = 1, LIGHT = 2, SIGN = 3, COVER = 4, ARROWS = 5, PANEL = 6, SKY = 7, STRIP = 8, BAR = 10;
const TICKER = 9, STENCIL = 41, CHASE = 42, WINDOWS = 43;
const STONE = 44, PATH = 45, LAVA = 46, RIPPLE = 47, DUST = 48, FISH = 49, ORB = 50, RELIEF = 51;
const vertex = `
precision highp float;
attribute vec3 position, ink;
attribute vec2 uv;
attribute float material;
uniform vec3 eye, primary, accent;
uniform vec2 facing, lens, bank;
uniform float bands[31], bass, pulse, clock;
varying vec3 color, local;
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
    }
    vec3 delta = p - eye;
    depth = dot(delta.xz, facing);
    float right = dot(delta.xz, vec2(facing.y, -facing.x));
    vec2 view = mat2(bank.x, bank.y, -bank.y, bank.x) * vec2(right,delta.y);
    gl_Position = vec4(view * lens - vec2(0., .035 * depth), depth * 1.002 - .16, depth);
    color = primary * ink.x + accent * ink.y + vec3(ink.z);
    if (kind == 2. || kind == 8.) color *= .86 + .38 * bass + .26 * pulse;
    local = p;
    tex = uv;
}`;

const fragment = `
precision highp float;
varying vec3 color, local;
varying vec2 tex;
varying float kind, depth;
uniform sampler2D lettering, artwork, metal;
uniform vec3 primary, accent, haze;
uniform vec2 pixel;
uniform float pulse, bass, air, clock, scroll, flicker;

void main() {
    vec3 c = color;
    vec2 screen = gl_FragCoord.xy * pixel - .5;
    float surface = floor(kind + .5);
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
    } else if (surface == 3. || surface == 9. || surface == 41.) {
        vec2 st = tex;
        // The two walls have opposite reading directions. Both belts run
        // towards the camera, with continuous UVs over the whole passage.
        if (surface == 9.) st.x = fract((local.z * -.155 - clock * scroll) * sign(local.x));
        vec3 mask = texture2D(lettering, st).rgb;
        if (surface == 41. && mask.r + mask.g + mask.b < .08) discard;
        float intensity = 1. - flicker * (.5 + .5 * sin(clock*3.4 + st.x*3.));
        c = c * .045 + intensity * (mask.r * (.78 + .45*c) + mask.g * c + mask.b * accent);
    } else if (surface == 4.) {
        c = texture2D(artwork, tex).rgb * (1. + .14 * pulse);
    } else if (surface == 5.) {
        float u = tex.x * 3. - .45 + abs(tex.y - .5) * .94;
        float distanceToArrow = abs(fract(u) - .5);
        c *= (.1 + .85 * (1. - smoothstep(.16, .21, distanceToArrow))) * (1. + .25 * pulse);
    } else if (surface == 6.) {
        vec3 panel = texture2D(metal, tex).rgb;
        c = c * (.54 + .64 * panel.r) + panel.g * (.05 + .15 * primary);
    } else if (surface == 7.) {
        float horizon = max(0., 1. - abs(local.y - 1.) * .053);
        c += haze * (1.3*horizon*horizon + .09);
        float lamp = step(.86, texture2D(metal, tex).b);
        c += lamp * (.3 + air * .42);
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
        c *= (.6+.58*texture2D(metal,tex).b)*(1.-.6*smoothstep(.91,1.,joint));
    } else if (surface == 45.) {
        vec3 grit = texture2D(metal, local.xz * .38).rgb;
        float shade = .5+.5*cos(local.z*2.+local.x+grit.b);
        c *= (.66+.47*shade+.28*grit.b) * (1.-.38*abs(tex.x-.5));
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
        c = mix(c,accent,.36 + .22*sin(29.*p.y + p.x*p.x*4.)) * (.34+.64*sqrt(1.-r)) + .3*pow(r,6.);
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
    }
    float fog = smoothstep(1., 40., depth);
    c = mix(c, haze, fog * (surface == 3. ? .52 : .86));
    c *= 1. - .86 * dot(screen,screen);
    gl_FragColor = vec4(c, 1.);
}`;

// A small fullscreen pass only while crossing between tracks. The old world is
// replaced when the luminous octagonal tunnel fills the frame.
const gateFragment = `
precision highp float;
uniform vec3 primary, accent;
uniform float progress;
uniform vec2 scale;
varying vec2 point;
void main() {
    vec2 p = abs(point * scale);
    float d = max(max(p.x,p.y), (p.x+p.y)*.7071);
    float rim = smoothstep(0.,.5,progress) * 1.15 - d;
    float rings = abs(fract(4. * rim + progress * 2.) - .5);
    vec3 tunnel = mix(primary, accent, d) * (.21 + .03/(.025 + rings));
    tunnel += .07/(.035 + abs(rim));
    float opacity = smoothstep(-.04,.02,rim) * smoothstep(0.,.12,progress)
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
const CAPACITY = 1800;
// Each world lasts two sections. Odd strides permute all eight worlds before
// returning to the first, even when the playback clock jumps straight into one.
const ZONES = [
    {name:'reef',   w:1.75, main:196, trim:162, haze:[.02,.52,.62]},
    {name:'orbit',  w:1.65, main:245, trim:32,  haze:[.08,.06,.22]},
    {name:'city',   w:1.68, main:265, trim:38,  haze:[.23,.14,.38]},
    {name:'tomb',   w:1.38, main:31,  trim:48,  haze:[.56,.31,.095]},
    {name:'forest', w:1.49, main:152, trim:78,  haze:[.45,.76,.53]},
    {name:'ice',    w:1.56, main:214, trim:179, haze:[.48,.76,.94]},
    {name:'forge',  w:1.64, main:7,   trim:39,  haze:[.64,.12,.028]},
    {name:'shrine', w:1.54, main:350, trim:23,  haze:[.87,.53,.67]},
];
function zoneFor(id,seed) {
    const stride = 1+2*((seed>>>9)&3);
    return ZONES[((seed>>>16)+Math.floor(id/2)*stride)&7];
}
function widthFor(id,seed) {
    return zoneFor(id,seed).w + ((Math.imul(id+1, 0x45d9f3b)^seed) & 7)*.036;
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
            position:buffer(3), ink:buffer(3), uv:buffer(2), material:buffer(1), index:{data:indices}
        });
    }
    // Parallelogram from a corner and two edges. Different top and bottom
    // tints fake bounced light without any additional light or shadow passes.
    quad(x,y,z, ux,uy,uz, vx,vy,vz, low, kind=0, high=low, taper=1) {
        const a = this.mesh.attributes;
        for (let i=0; i<4; i++) {
            const n = this.count++, u = i===1 || i===2 ? 1 : 0, v = i>1 ? 1 : 0;
            const edge = v ? .5+(u-.5)*taper : u;
            a.position.data[n*3] = x + edge*ux + v*vx;
            a.position.data[n*3+1] = y + edge*uy + v*vy;
            a.position.data[n*3+2] = z + edge*uz + v*vz;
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
        this.end = 2*R + STRIDE*(steps - TURN);
        this.zone = zoneFor(id,seed);
        this.w = widthFor(id,seed);
        this.theme = this.zone.name;
        this.open = this.theme!=='tomb' && (this.theme!=='city' || id%2===1);
        this.height = 3.35 + rand()*1.25;
        this.rise = rand()<.36 && steps>=8 ? (rand()>.5 ? 2.1 : -2.1) : 0;
        this.shift = (rand()-.5)*16;
        this.face = Math.floor(rand()*FACES.length);
        this.tinted = false;
        this.label = null;
        this.wall = Math.floor(rand()*6);
        this.lamps = Math.floor(rand()*6);
        this.road = Math.floor(rand()*6);
        this.words = (id + seed) % 5;
        this.scroll = .55 + rand()*.82;
        this.flicker = rand()<.36 ? .45 : 0;
        this.offset = Math.floor(rand()*4);
        if (this.open) this.outdoors(rand);
        for (let j=0; j<steps-TURN; j++) this.bay(j,rand);
        this.room(rand,widthFor(id+1,seed));
        this.mesh.setDrawRange(0, this.count / 4 * 6);
        const a = this.mesh.attributes;
        a.position.needsUpdate = a.ink.needsUpdate = a.uv.needsUpdate = a.material.needsUpdate = true;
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
                const x=s*(2.5+rand()*1.7), d=s*(5+rand()*4);
                if (theme==='city') {
                    for (let k=0; k<2; k++) {
                        const at=d+s*k*8, h=rand()*18-3, w=1.5+rand();
                        this.side(at,-14,z,w,h+14,k ? BLUE : WARM,WINDOWS);
                        this.front(at+s,-14,z-w*.5,2,h+14,STEEL,WINDOWS);
                        this.side(at-s*.02,h-.19,z,w,.08,k ? GOLD : NEON,LIGHT);
                        this.front(at+s,h,z,.064,2.1,NEON,CHASE);
                    }
                } else if (theme==='forest' || theme==='shrine') {
                    const h=4+rand()*5;
                    this.solid(x,-3.3,z,.32,h+3,.52,BLACK,STEEL,s*.6,4);
                    this.solid(d,-3.3,z,.55,h+6,.38,BLACK,BLUE,-s*.7,4);
                    if (theme==='forest') {
                        for (let k=0; k<3; k++) {
                            this.solid(x+s*.5,h*.31+k*1.52,z,2.2-k*.31,3.8,0,STEEL,k===2 ? WARM : BLUE);
                        }
                        this.solid(d,h*.2,z,3.4,8,0,BLACK,BLUE);
                        this.solid(x,-1.7,z+.5,1.35,2.5,0,BLACK,WARM);
                    } else {
                        for (let k=0; k<2; k++) {
                            const a=x+s*(k-.45)*1.6, b=3.45+h*.15+k*.8;
                            this.solid(a,b,z,2,.95,.53,NEON,[.6,.12,.58],0,6);
                            this.solid(a,b,z,2,-1.35,.15,[.55,.11,.44],STEEL,0,6);
                        }
                    }
                    this.flat(s*(this.w+3),this.level(z)-.26,z,6,3,STEEL,PATH);
                } else if (theme==='ice') {
                    this.solid(x,-3.2,z,1.42,6+rand()*7,0,BLUE,WHITE,s*(rand()*2-.8));
                    this.solid(d,-3.2,z,3.2,12+rand()*8,0,STEEL,NEON,-s*3);
                    this.solid(x,-2,z-.9,.95,3+rand()*3,0,WARM,WHITE,-s*.48);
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
                this.quad(x,y-.2,z, 0,dy,3, 0,h+.5,0, tomb ? WARM:STEEL,tomb ? STONE:PANEL,BLACK);
                if (tomb) {
                    // Tapered sandstone pylons, torches, incised lines and stepped cornices.
                    this.solid(x,y-.25,z+.34,.39,h+.2,.72,STEEL,WARM,0,6,STONE);
                    for (let k=0; k<3; k++) {
                        this.front(x,y+h-.74+k*.22,z,.83+k*.3,.225,k===1 ? BLUE:WARM,STONE);
                    }
                    this.front(x-s*.26,y+1.13,z-.02,.34,.21,BLACK,0,BLUE);
                    this.solid(x-s*.26,y+1.34,z,.14,.53+rand()*.21,0,GOLD,WHITE,.07,4,LIGHT);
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
                this.front(x*.7,y+2.18,z,.27,.54,WHITE,LIGHT);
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
            if (this.words===0) {
                this.quad(near,y+.99,z, 0,dy,3, 0,1.24,0, a,TICKER);
            } else if (!dy && this.words===3 && decor===1) {
                this.side(near,y+1.06,mid,2.4,.84,NEON,SIGN);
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
    room(rand,exit) {
        const z=this.end, y=this.rise, t=this.turn, h=6+rand()*2.5;
        const isStone=this.theme==='tomb', city=this.theme==='city', natural=this.theme==='forest'||this.theme==='shrine';
        const wall=isStone ? STONE : city ? WINDOWS : this.open ? SKY : PANEL;
        if (this.open) {
            this.front(0,y+h,z-4,8,21-y-h,BLACK,SKY);
            this.front(0,-15,z-4,8,15+y,BLACK,SKY);
        }
        this.flat(0,y,z,8,8,STEEL,natural || isStone ? PATH : FLOOR);
        this.flat(0,y+h,z,8,8,BLACK,this.open ? SKY : PANEL);
        this.front(0,y,z+4,8,h,isStone?WARM:STEEL,wall,BLACK);
        this.side(-4*t,y,z,8,h,STEEL,wall,BLACK);
        if (!natural) this.side(-3.92*t,y+.85,z,3.8,3.8,WHITE,COVER);
        for (const s of SIDES) {
            // Door frames hide the joins. The exit matches the following
            // passage, which is already visible while rounding this corner.
            this.front(s*(4+this.w)/2,y,z-4,4-this.w,h,STEEL,wall,BLACK);
            this.side(4*t,y,z+s*(4+exit)/2,4-exit,h,STEEL,wall,BLACK);
            this.side(3.96*t,y,z+s*(exit+.08),.16,3.34,GOLD,STRIP);
            if (natural) {
                this.solid(s*3.23,y,z+3.33,.38,h,.69,BLACK,STEEL);
                this.solid(s*3.23,y+h*.54,z+3.33,1.58,2.4,0,STEEL,NEON);
            } else if (isStone) {
                this.solid(s*3.34,y,z+3.57,.61,h,.52,BLUE,WARM,0,6,STONE);
                this.front(s*3.33,y+1,z+2.93,.11,3.4,GOLD,LIGHT);
            } else {
                this.front(s*3.63,y,z+3.64,.42,h,BLACK,PANEL,BLUE);
                this.front(s*3.63,y,z+3.61,.34,h,NEON,STRIP);
            }
        }
        this.side(4*t,y+3.34,z,2*exit,h-3.34,STEEL,wall,BLACK);
        this.side(3.96*t,y+3.33,z,2*exit+.32,.1,GOLD,LIGHT);
        this.front(0,y+3.34,z-4,2*this.w,h-3.34,STEEL,wall,BLACK);
        this.front(0,y+1.33,z+3.12,6.1,1.64,BLACK);
        this.front(0,y+1.4,z+3.08,5.94,1.49,NEON,SIGN);
        this.front(0,y+.34,z+3.08,t*2.35,.8,GOLD,ARROWS);
        if (isStone) {
            this.front(0,y+3.12,z+3.28,5.6,.7,GOLD,RELIEF);
            for (let k=0; k<9; k++) this.front(0,y+3.9+k*.22,z+3.2,5.35-k*.58,.21,k%2 ? WARM:BLUE,STONE);
        } else if (natural || this.theme==='orbit') {
            this.front(0,y+3.21,z+3.83,2.35,2.35,GOLD,ORB);
        } else {
            for (let i=0; i<31; i++) this.front((i-15)*.19,y+3.12,z+3.1,.14,.15,i%4===0 ? GOLD:NEON,BAR+i,WHITE);
        }
        for (let i=0; i<4; i++) this.flat(t*(i-.5),y+.02,z+.2,.32,.82,NEON,CHASE);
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
        const bank = new Float32Array([1,0]);
        paintMetal(metal);
        const uniforms = {
            eye:{value:eye}, facing:{value:facing}, lens:{value:lens}, pixel:{value:pixel},
            primary:{value:primary}, accent:{value:accent}, bands:{value:bands},
            lettering:{value:null}, artwork:{value:artwork}, metal:{value:metal},
            bank:{value:bank}, haze:{value:null}, clock:{value:0}, scroll:{value:0}, flicker:{value:0},
            pulse:{value:0}, bass:{value:0}, air:{value:0}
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
        const sections = [new Section(gl), new Section(gl)];
        const normalDraw = {program}, gateDraw = {program:gate};
        let key = null, announced = null, seed = 0, art, text, artist, step = 0, rate = PACE, position = -1;
        let section, next, x=0, y=0, z=0, yaw=0, transition=1, dirty=true, reduced=false;

        function updateTrack(track) {
            if (key !== track.key) {
                key = track.key;
                seed = hash(key || track.title);
                sections[0].id = sections[1].id = -1;
                position = -1; rate = PACE;
                artist = track.artist || track.release || 'FURUMI';
                art = text = undefined;
            }
            if (art !== track.art) {
                art = track.art;
                const p = track.palette;
                tint(primary, p.hue);
                const separation = Math.abs(p.hue-p.hue2);
                tint(accent, Math.min(separation,360-separation)<45 ? p.hue+150 : p.hue2);
                paintCover(artwork,track);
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
                // Follow nearby eighth notes. Quiet music and half-time
                // detections still keep the runner close to a sprint.
                const pace = locked ? clamp(2/a.period,3.88,4.17) : PACE;
                rate = damp(rate,pace + .21*a.energy,3,elapsed);
                step += elapsed * rate;
                if (locked) {
                    const error = 2*a.phase - step;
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
            const angle = HALF_PI * clamp((at-length+TURN)/TURN);
            x = section.turn*R*(1-Math.cos(angle));
            z = R + STRIDE*Math.min(at,length-TURN) + R*Math.sin(angle);
            const stride = f.reduced ? 0 : Math.sin(step*Math.PI);
            y = section.level(z)+1.61 - .062*stride*stride;
            yaw = section.turn*(angle - .175*Math.sin(angle*4));
            const lean = section.turn*.087*Math.sin(angle*2) + stride*.009;
            bank[0]=Math.cos(lean); bank[1]=Math.sin(lean);
            x += .07*stride*Math.cos(yaw);
            z -= .07*stride*Math.sin(yaw);
            uniforms.clock.value = f.reduced ? 0 : pb.position;
        }
        function draw(part, px, py, pz, angle) {
            if (!part.tinted) {
                tint(part.primary,part.zone.main+part.shift);
                tint(part.accent,part.zone.trim+part.shift);
                const album = part.theme==='city' ? .92 : .12;
                for (let i=0; i<3; i++) {
                    part.primary[i] += (primary[i]-part.primary[i])*album;
                    part.accent[i] += (accent[i]-part.accent[i])*album;
                    part.haze[i] = part.theme==='city' ? primary[i]*.26+accent[i]*.13+.055 : part.zone.haze[i];
                }
                part.tinted=true;
            }
            if (part.label!==text) {
                paintSign(part.sign,text,artist,part.face);
                part.label=text;
            }
            uniforms.haze.value=part.haze;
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
            resize(w,h) {
                const aspect=w/h, focal=Math.min(1.48,1.28*aspect);
                lens[0]=focal/aspect; lens[1]=focal;
                scale[0]=Math.min(1,aspect); scale[1]=Math.min(1,1/aspect);
                const radius = Math.max(1,(scale[0]+scale[1])*Math.SQRT1_2);
                scale[0]/=radius; scale[1]/=radius;
                pixel[0]=1/canvas.width; pixel[1]=1/canvas.height;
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
                        dirty=true;
                    }
                    if (!dirty && transition===1 && (reduced || (!pb.playing && position===pb.position))) return;
                    move(f);
                    const audio = pb.playing && !reduced;
                    uniforms.pulse.value = audio ? a.pulse : 0;
                    uniforms.bass.value = audio ? a.bass : .12;
                    uniforms.air.value = audio ? a.treble : 0;
                    for (let i=0; i<31; i++) {
                        bands[i] = audio && !pb.remote ? a.bands[i] : .38+.25*Math.sin(i*3+uniforms.pulse.value);
                    }
                }
                dirty=false;
                renderer.setDepthMask(true);
                gl.clearColor(.027,.024,.061,1);
                gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
                draw(section,x,y,z,yaw);
                if (z>section.end-7) {
                    const t=section.turn;
                    draw(next,t*(section.end-z),y-section.rise,t*x,yaw-t*HALF_PI);
                }
                if (transition<1) {
                    gate.uniforms.progress.value=transition;
                    gate.use(); screen.draw(gateDraw);
                }
            },
            stats() { return 'Maze '+section?.theme+' '+canvas.width+'×'+canvas.height+' #'+section?.id; },
            dispose() {
                for (const part of sections) part.mesh.remove();
                screen.remove();
                for (const tex of [sections[0].sign,sections[1].sign,artwork,metal]) gl.deleteTexture(tex.texture);
                for (const p of [program,gate]) {
                    gl.deleteShader(p.vertexShader); gl.deleteShader(p.fragmentShader);
                    p.remove();
                }
                gl.getExtension('WEBGL_lose_context')?.loseContext();
            }
        };
    }
});
})();
