/* global FurumiViz, OGL */
// Cinema • night crossing. Distances are in metres, +Y up, camera looks down -Z.
// Scenery and vehicles share a single procedural atlas. Only instance poses,
// lighting and camera uniforms change during a shot.
(() => {
'use strict';
const {hash, mulberry32, clamp, lerp, smoothstep, hsl} = FurumiViz.util;
const PI = Math.PI, TAU = 2*PI, QUARTER = PI/2;
function texture(gl, width, height, repeat = false) {
    const image = gl.canvas.ownerDocument.createElement('canvas');
    image.width = width; image.height = height;
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    const tex = new OGL.Texture(gl, {image, wrapS:wrap, wrapT:wrap, minFilter:gl.LINEAR_MIPMAP_LINEAR});
    // OGL 1.0.11 otherwise sets TEXTURE_WRAP_R even for WebGL 1's 2D textures.
    if (!gl.renderer.isWebgl2) tex.state.wrapR = tex.wrapR;
    return tex;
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
            gl.renderbufferStorage(gl.RENDERBUFFER,this.renderer.isWebgl2?gl.DEPTH_COMPONENT24:gl.DEPTH_COMPONENT16,w,h);
            gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,this.depth);
        }
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error('Cinema framebuffer unavailable');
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


// One 2K sheet: four office facades, an illustrated festival poster, eight
// blade signs and eight shop interiors. All lettering is rasterized just once.
const office = i => [512*i,176,512,848];
const taxiSign = [0,0,216,54];
const plate = i => [216+146*i,0,146,54];
const blade = i => [1024+128*i,1024,128,512];
const shop = i => [512*(i%4),1536+256*(i>>2),512,256];
const poster = [0,1024,1024,512];
function paintCity(texture) {
    const g = texture.image.getContext('2d'), rand = mulberry32(87);
    function rect(color,x,y,w,h) {
        g.fillStyle=color; g.fillRect(x,y,w,h);
    }
    function label(str,x,y,size,color,w,font='Arial, sans-serif') {
        g.fillStyle=color; g.font='900 '+size+'px '+font;
        g.fillText(str,x,y,w);
    }
    function area([x,y,w,h],draw) {
        g.save(); g.translate(x,y);
        g.beginPath(); g.rect(0,0,w,h); g.clip();
        draw(); g.restore();
    }
    g.textBaseline='middle'; g.textAlign='center';
    for (let k=0;k<4;k++) area(office(k),()=>{
        rect(['#142339','#202137','#102038','#08182a'][k],0,0,512,1024);
        const cols=[6,8,4,10][k], dx=512/cols, dy=k===2?128:1024/12;
        for (let y=0;y<1023;y+=dy) {
            const warm=rand()<.4, lit=rand()<.65;
            rect('#091126',0,y,512,dy*.11);
            rect('#99cbfb30',0,y+dy*.11,512,1.8);
            for (let x=0;x<511;x+=dx) {
                const w=dx-(k===1?17:5), h=dy*(k===0?.73:.61);
                const left=x+(dx-w)/2, top=y+dy*.17;
                const on=rand()<(lit?.68:.15);
                const glaze=g.createLinearGradient(0,top,0,top+h);
                glaze.addColorStop(0,on?(warm?'#ffd397':'#a6ecff'):'#294464');
                glaze.addColorStop(1,on?(warm?'#a95a43':'#367ca7'):'#0d192e');
                rect('#070e1f',left-2,top-3,w+4,h+6);
                rect(glaze,left,top,w,h);
                if (on) {
                    rect('#fffde4',left+3,top+3,w*.71,3);
                    for (let j=0;j<7;j++) rect('#11172f9c',left+rand()*w,top+h,rand()*8,-rand()*h*.47);
                    if (rand()<.5) for(let j=0;j<h*.65;j+=4) rect('#10172e88',left,top+j,w,2);
                }
                rect('rgba(5,11,26,'+rand()*.65+')',left,top,w,h);
                rect('#0b1428',left+w*.64,top,3,h);
                rect('#0c142b',left,top+h*.28,w,2);
                if (k===2) {
                    rect('#090f20',x,y+dy*.81,dx,15);
                    for (let j=1;j<dx;j+=6) rect('#4a5673',x+j,y+dy*.68,2,22);
                    rect('#617496',x,y+dy*.68,dx,2);
                }
            }
        }
    });
    area(taxiSign,()=>{
        rect('#ffd677',0,0,216,54);
        label('T A X I',108,29,44,'#391e23',178);
    });
    for(let i=0;i<12;i++) area(plate(i),()=>{
        rect('#feeecd',0,0,146,54);
        label((23+i*7)+' - '+(37+i*13)%89,73,29,40,'#104346',122);
    });
    area([0,56,512,118],()=>{
        rect('#122237',0,0,512,118);rect('#009fbc',0,0,112,118);
        label('2',56,62,88,'white',92);
        label('夜行線    中央駅',314,36,39,'#fffae2',363);
        label('MIDNIGHT LINE    →    CENTRAL',315,86,24,'#c7fcff',365);
    });
    // Three different carriage interiors, with straps, passengers and seats.
    for(let i=0;i<3;i++) area([512+i*160,56,160,118],()=>{
        rect('#ede3ce',0,0,160,118);rect('#567386',0,28,160,52);
        rect('#d95743',0,81,160,37);rect('#faffff',0,3,160,8);
        for(let x=14;x<160;x+=39) {
            rect('#364763',x,12,2,17);
            g.strokeStyle='#eee8be';g.lineWidth=3;
            g.beginPath();g.arc(x,35,6,0,TAU);g.stroke();
        }
        for(let j=0;j<=i;j++) {
            const x=28+j*47+i*7,y=50+(i+j)%2*19;
            g.fillStyle='#19273e';g.beginPath();g.arc(x,y,12,0,TAU);g.fill();
            rect('#19273e',x-16,y+11,32,63);
        }
    });
    area(poster,()=>{
        const sky=g.createLinearGradient(0,0,0,512);
        sky.addColorStop(0,'#700e41'); sky.addColorStop(.57,'#ff4538'); sky.addColorStop(1,'#ffae46');
        rect(sky,0,0,1024,512);
        g.fillStyle='#ffedb9'; g.beginPath(); g.arc(656,238,187,0,TAU); g.fill();
        for (let i=0;i<34;i++) rect('#ff9974a0',rand()*1024,rand()*368+50,rand()*196,rand()*5);
        for (let k=0;k<3;k++) {
            g.beginPath(); g.moveTo(0,512);
            for (let x=0;x<=1024;x+=4) {
                const y=390+k*38-Math.max(0,130-Math.abs(x-697)*.54)*(1-k*.42);
                g.lineTo(x,y+21*Math.sin(x*.017+k*3)+8*Math.cos(x*.035)+rand()*8);
            }
            g.lineTo(1024,512); g.fillStyle=['#a52349','#4a1636','#0c1327'][k];g.fill();
        }
        // Flock in silhouette over the disk.
        for (let i=0;i<13;i++) {
            const x=540+rand()*420,y=45+rand()*178,w=5+rand()*28;
            g.fillStyle='#30132e'; g.beginPath(); g.moveTo(x-w,y-w*.29);
            g.quadraticCurveTo(x,y-w*.2,x,y+w*.13);g.quadraticCurveTo(x+w*.6,y-w*.39,x+w,y-w*.37);
            g.lineTo(x,y+w*.36);g.fill();
        }
        label('夜行',246,218,206,'#fff2dc',439,'"Yu Gothic", sans-serif');
        label('M I D N I G H T    E X P R E S S',246,353,24,'#ffebc1',418);
        label('F U R U M I     /     2 4 : 0 0',202,465,17,'#ffdbbc',325);
    });
    const signs=[
        ['カラオケ','#fe3455','#fffbe7','KARAOKE'],['ホテル','#09244c','#54f6ff','HOTEL'],
        ['純喫茶','#fff4cf','#9e1d27','CAFE'],['レコード','#271654','#ff7ada','VINYL'],
        ['ラーメン','#e52b26','#ffefa8','RAMEN'],['地下鉄','#24ced6','#051a32','METRO'],
        ['深夜営業','#0e244a','#ff9650','24H'],['シネマ','#392147','#ffe9b0','CINEMA']
    ];
    const names=['夜市食堂','BLUE  WAVE','COFFEE','電気街','ラーメン','MART  24','RECORDS','夜  シネマ'];
    signs.forEach(([text,bg,fg,sub],i)=>{
        area(blade(i),()=>{
            rect(bg,0,0,128,512);
            g.strokeStyle=fg; g.lineWidth=3;g.strokeRect(7,7,114,498);
            for (let j=0;j<text.length;j++) label(text[j],64,26+(j+.5)*406/text.length,89,fg,99);
            label(sub,64,465,22,fg,104);
        });
        area(shop(i),()=>{
            const hot=i%2===0;
            rect('#111427',0,0,512,256);
            for (let x=6;x<509;x+=84) {
                const grad=g.createLinearGradient(0,76,0,256);
                grad.addColorStop(0,hot?'#ffcd88':'#cdfeff');grad.addColorStop(1,hot?'#902a23':'#286694');
                rect(grad,x,76,80,170);
                for(let y=116;y<238;y+=31) {
                    for(let j=1;j<74;j+=9) {
                        rect(['#281931a0','#fff3adab','#bb352da6','#152743a4'][Math.floor(rand()*4)],x+j,y,7,-rand()*19-4);
                    }
                    rect('#282036',x,y,80,4);
                }
                rect('#ffffff30',x+2,76,15,168);
                if (rand()<.4) rect('#122139ad',x,78,80,164);
                rect('#fff6dc',x+6,82,66,5);
            }
            rect('#142244',0,206,512,8);rect(bg,0,5,512,62);
            label(names[i],256,37,48,fg,466);
            rect(fg,0,64,512,4);
        });
    });
}

function paintStreet(map,noise) {
    const g=map.image.getContext('2d'), rand=mulberry32(721);
    const n=noise.image.getContext('2d'), data=n.createImageData(256,256);
    for(let i=0;i<data.data.length;i+=4) {
        data.data[i]=rand()*255; data.data[i+1]=rand()*255;
        data.data[i+2]=rand()*255; data.data[i+3]=255;
    }
    n.putImageData(data,0,0);
    g.fillStyle='#000'; g.fillRect(0,0,2048,2048);
    g.translate(1024,1024); g.scale(32,32);
    // White paint, lane dividers, arrows, drains and ironwork.
    for(let k=0;k<4;k++) {
        g.rotate(QUARTER);
        g.fillStyle='#dae5f1';
        for(let i=-8;i<=8;i++) g.fillRect(i*.89-.235,8.05,.47,3.3);
        g.fillRect(-7.65,11.98,7.67,.33);
        g.fillRect(-7.63,11.36,.1,21);
        g.fillRect(7.53,11.36,.1,21);
        g.fillStyle='#ff9f35';
        g.fillRect(-.15,12,.1,22);g.fillRect(.05,12,.1,22);
        g.fillStyle='#c2cfde';
        for(const x of [-3.88,3.88]) for (let y=12.4;y<32;y+=4) g.fillRect(x,y,.12,2.38);
        for (const x of [-1.97,-5.7]) {
            g.fillRect(x-.1,21,.2,3.3);
            g.beginPath();g.moveTo(x,19.5);g.lineTo(x-.57,21.82);g.lineTo(x,21.27);g.lineTo(x+.57,21.82);g.fill();
        }
        for(const x of [-7.8,7.8]) for(let y=12;y<32;y+=6) {
            for(let j=0;j<11;j++) g.fillRect(x-.12,y+j*.056,.24,.022);
        }
        g.strokeStyle='#7d8499';g.lineWidth=.035;
        for(let i=0;i<5;i++) {
            g.beginPath();g.arc(4.85,4.2,.36-.065*i,0,TAU);g.stroke();
        }
    }
    for(let i=0;i<26000;i++) {
        g.fillStyle='rgba(0,0,0,'+rand()*.82+')';
        g.fillRect(rand()*64-32,rand()*64-32,.03+rand()*.12,.02+rand()*.06);
    }
}

// Quad builder in nested street, building and prop coordinate systems.
// One index buffer per batch, no per-frame mesh rebuilding.
const SOLID=0, ATLAS=1, LED=2, ART=3, EMIT=4, SIGNAL=5, LANTERN=11,
    CLADDING=12, BEACON=13, SPECTRUM=14, WALK=15, PAINT=20, GLASS=21, WHEEL=22,
    BRAKE=23, BUMPER=24, TAXI=25, UMBRELLA=26, LEG=27, COAT=28,
    SHADOW=29, BEAM=30, TAIL=31, FOOT=32, HALO=33, CONE=34, SPILL=35, LICENSE=36;
const AD=37, MARQUEE=38, REACH=39, VEND=40, BUTTON=41, BOTTLE=42,
    EXPRESS=43, CARRIAGE=44, VINYL=45, SKY=46, METER=47,
    SLEEVE=48;
const metal=0x20324b, iron=0x11182a, dark=0x080f20, trim=0x445470,
    white=0xffffff, aqua=0x5ceaff, gold=0xffb05b, red=0xff2943;
const sides=[-1,1], unit=[0,0,2048,2048];
class Batch {
    constructor() {
        this.p=[]; this.n=[]; this.t=[]; this.c=[]; this.index=[];
        this.x=this.y=this.z=this.sin=0; this.cos=1;
    }
    at(x,y,z,angle,draw) {
        const {x:ox,y:oy,z:oz,sin:s,cos:c}=this;
        this.x+=c*x+s*z; this.y+=y; this.z+=c*z-s*x;
        this.sin=s*Math.cos(angle)+c*Math.sin(angle);
        this.cos=c*Math.cos(angle)-s*Math.sin(angle);
        draw();
        this.x=ox;this.y=oy;this.z=oz;this.sin=s;this.cos=c;
    }
    quad(a,b,c,d,color,kind=SOLID,region=unit) {
        const [x,y,w,h]=region, inset=region===unit?0:2;
        const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2];
        const vx=d[0]-a[0],vy=d[1]-a[1],vz=d[2]-a[2];
        const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
        const l=Math.hypot(nx,ny,nz)||1, first=this.p.length/3;
        let i=0;
        for(const v of [a,b,c,d]) {
            this.p.push(this.x+this.cos*v[0]+this.sin*v[2],this.y+v[1],this.z+this.cos*v[2]-this.sin*v[0]);
            this.n.push((nx*this.cos+nz*this.sin)/l,ny/l,(nz*this.cos-nx*this.sin)/l);
            this.t.push((x+(i===1||i===2?w-inset:inset))/2048,1-(y+(i<2?h-inset:inset))/2048,kind);
            this.c.push((color>>16)/255,(color>>8&255)/255,(color&255)/255);
            i++;
        }
        this.index.push(first,first+1,first+2,first,first+2,first+3);
    }
    // Vertical faces use their bottom centre. Horizontal faces use their centre.
    face(x,y,z,w,h,color,kind,region) {
        const l=x-w/2,r=x+w/2;
        this.quad([l,y,z],[r,y,z],[r,y+h,z],[l,y+h,z],color,kind,region);
    }
    flat(x,y,z,w,d,color,kind) {
        const l=x-w/2,r=x+w/2,a=z+d/2,b=z-d/2;
        this.quad([l,y,a],[r,y,a],[r,y,b],[l,y,b],color,kind);
    }
    box(x,y,z,w,h,d,color,kind,bottom=false) {
        this.face(x,y,z+d/2,w,h,color,kind);
        this.face(x,y,z-d/2,-w,h,color,kind);
        for(const s of sides) {
            const a=x+s*w/2,b=z+s*d/2,c=z-s*d/2;
            this.quad([a,y,b],[a,y,c],[a,y+h,c],[a,y+h,b],color,kind);
        }
        this.flat(x,y+h,z,w,d,color,kind);
        if(bottom) this.flat(x,y,z,w,-d,color,kind);
    }
    tube(x,y,z,r,h,color,kind=SOLID,segments=8,r2=r) {
        for(let i=0;i<segments;i++) {
            const a=i*TAU/segments,b=(i+1)*TAU/segments;
            const point=(angle,r,h)=>[x+r*Math.sin(angle),y+h,z+r*Math.cos(angle)];
            this.quad(point(a,r,0),point(b,r,0),point(b,r2,h),point(a,r2,h),color,kind);
        }
    }
    mesh(gl,count=0) {
        if(this.p.length/3>65536) throw Error('Cinema batch exceeds 16-bit index range');
        const attr=data=>({size:3,data:new Float32Array(data)});
        const attributes={position:attr(this.p),normal:attr(this.n),ink:attr(this.c),tex:attr(this.t),
            index:{data:new Uint16Array(this.index)}};
        if(count) for(const name of ['pose','style']) {
            attributes[name]={size:4,data:new Float32Array(count*4),instanced:1,usage:gl.DYNAMIC_DRAW};
        }
        return new OGL.Geometry(gl,attributes);
    }
}

function shopFront(b,width,index) {
    b.face(0,.18,.04,width,3.8,white,ATLAS,shop(index));
    b.box(0,3.92,.17,width,.24,.89,metal,SOLID,true);
    b.face(0,3.94,.626,width,.075,index%2?aqua:gold,EMIT);
    for(let i=0;i<=4;i++) b.box((i/4-.5)*width,.16,.13,.105,2.77,.23,iron);
    if(index%2===0) {
        // Slanted fabric canopy and a string of paper lanterns.
        const w=width/2;
        b.quad([-w,2.52,1.08],[w,2.52,1.08],[w,2.98,.14],[-w,2.98,.14],0x931a33);
        b.face(0,2.36,1.08,width,.18,0xd63131);
        for(let i=0;i<8;i++) {
            const x=width*((i+.5)/8-.5);
            b.tube(x,1.88,.83,.174,.47,0xff6330,LANTERN);
            b.box(x,1.85,.83,.23,.055,.23,iron);
        }
    } else {
        for(const s of sides) b.face(s*(width/2-.16),.32,.27,.065,2.49,aqua,EMIT);
    }
}

function highSign(b,x,y,z,width,index) {
    b.at(x,y,z,QUARTER,()=>{
        b.box(0,0,0,width,width*4,.26,iron,SOLID,true);
        for(const s of sides) b.face(0,0,.137*s,s*width,width*4,white,LED,blade(index));
    });
}
function district(b,k,rand) {
    // Chamfered corner. Its three faces meet at the edges of the LED marquee.
    const edge=11.85, cut=6.9, centre=edge+cut/2, diagonal=cut*Math.SQRT2;
    const h=[32,51,25,42][k], neon=[red,aqua,gold,0xff688b][k];
    b.box(-53,0,-53,90,.16,90,metal,CLADDING);
    b.at(-centre,0,-centre,PI/4,()=>{
        b.face(0,.16,0,diagonal,h,white,ATLAS,office(k));
        shopFront(b,diagonal,k*2);
        b.box(0,4.35,.27,diagonal+.45,6.04,.59,dark,SOLID,true);
        if(k%2===0) b.face(0,4.64,.58,diagonal,5.46,white,MARQUEE);
        else {
            b.face(0,4.55,.59,5.6,5.6,white,ART);
            for(const s of sides) b.face(3.88*s,4.55,.59,1.4,5.6,white,LED,blade(k+2));
        }
        for(const y of [4.23,10.48,10.79]) b.box(0,y,.31,diagonal+.42,.073,.68,neon,EMIT);
        b.face(0,10.93,.16,diagonal-1.6,1.63,neon,SPECTRUM);
        for(const s of sides) for(let j=0;j<3;j++)
            b.box(s*(diagonal/2-.29*j),11,.14,.088,h-11,.26,j===1?neon:trim,j===1?EMIT:SOLID);
        b.box(0,h,.02,diagonal,.56,.45,metal);
    });
    for(let side=0;side<2;side++) {
        const dir=side?-1:1;
        b.at(side?-edge:-edge-cut,0,side?-edge-cut:-edge,side*QUARTER,()=>{
            // Lines of shops receding along both streets.
            let distance=0;
            for(let j=0;j<7;j++) {
                const w=j===0?10:9+rand()*9, height=j===0?h:13+rand()*43;
                const index=(k+side+j)%4, id=(k*2+j+side+1)%8;
                b.at(-dir*(distance+w/2),0,0,0,()=>{
                    const floors=Math.ceil(height/25);
                    for(let n=0;n<floors;n++) b.face(0,n*height/floors,0,w,height/floors,white,ATLAS,office(index));
                    b.box(0,height,-4,w,.56,8,metal);
                    b.box(1,height+.52,-3,w*.38,2.8,4,iron);
                    b.box(-w*.24,height,-1.7,.1,4.4,.1,trim);
                    b.face(-w*.24,height+4.4,-1.62,.26,.27,red,BEACON);
                    if (j>0) b.at(dir*w/2,0,-6,QUARTER,()=>{
                        b.face(0,0,0,12,height,0x69768e,ATLAS,office((index+1)%4));
                    });
                    if(j<3) shopFront(b,w,id);
                    else b.face(0,0,.05,w,4,white,ATLAS,shop(id));
                    if(j<5) {
                        highSign(b,(w*.5-.46)*dir,j===0?4.7:5+rand()*5,1.06,1.23+rand()*.65,id);
                        b.box(0,4,.09,w,.17,.4,metal);
                    }
                    if(j<2) {
                        if(j===0 && side===1) b.face(0,5,.12,w*.8,4.42,white,AD);
                        else b.face(0,5,.12,w*.66,4.42,white,LED,shop((id+3)%8));
                        if(j===0 && side===0) b.face(0,11.3,.13,w*.81,8.1,white,ART);
                        for (let n=0;n<6;n++) {
                            const x=dir*(w*.5-.54),y=5+n*3.86;
                            b.box(-x,y,.27,1.02,.64,.59,trim);
                            for(let t=0;t<4;t++) b.face(-x,y+.12+t*.112,.57,.88,.055,iron);
                        }
                        b.box(-dir*(w*.5-.06),0,.14,.14,height,.19,iron);
                        for(let y=10;y<height;y+=4) b.box(0,y,.12,w,.15,.4,metal);
                    }
                });
                distance+=w+.08;
            }
        });
    }
    // Second skyline, seen through the road canyons.
    for(let j=0;j<15;j++) {
        const x=-107+rand()*115, y=28+rand()*73,z=-105+rand()*40;
        b.at(x,0,z,rand()*.7,()=>{
            b.face(0,0,0,15,y,0x8197b7,ATLAS,office(j%4));
            b.box(0,y,-2,15,.3,4,trim);
            b.face(0,y+.34,0,.46,.39,red,BEACON);
        });
    }
}

function streets(b,glow,k) {
    for(let i=0;i<36;i++) {
        const d=9.02+2*i;
        b.box(-8.14,.11,-d,.26,.115,1.98,0x8293a5);
        b.box(-d,.11,-8.14,1.98,.115,.26,0x8293a5);
    }
    for(const dir of [0,1]) {
        b.at(-8,0,-8,dir*QUARTER,()=>{
            const s=dir?-1:1;
            for (let j=0;j<20;j++) {
                b.flat(-.85*s,.167,-1.03-2*j,.29,1.978,0x95602e);
                if (j>1) b.box(-.38*s,.16,-1.02-2*j,.104,.75,.104,trim);
            }
            for(const z of [-11,-29]) {
                b.box(-.38*s,.79,z,.062,.1,12,metal);
                b.box(-.38*s,.46,z,.05,.06,12,metal);
            }
        });
    }
    // Suspended signals, street names and curved-arm sodium lamps.
    b.at(-8.54,0,-12.1,0,()=>{
        b.tube(0,.15,0,.13,6.37,metal,SOLID,8,.08);
        b.tube(0,.15,0,.21,.76,iron);
        b.box(2.44,5.51,0,5,.11,.14,trim);
        b.box(4.24,4.87,0,1.72,.71,.39,iron,SOLID,true);
        b.face(4.24,4.93,.202,1.63,.58,0x374051);
        for(let i=0;i<3;i++) {
            const x=4.24+(i-1)*.52;
            b.box(x,5.43,.34,.47,.045,.36,dark,SOLID,true);
            b.face(x,5.01,.22,.435,.435,[0x40ffac,0xffad29,0xff263a][i],SIGNAL+i+3*(k%2));
            glow.face(x-8.54,3.54,-11.72,3.4,3.4,[0x14ffac,0xff9f13,0xff1e27][i],SIGNAL+i+3*(k%2));
        }
        b.face(1.43,4.78,.09,2.13,.68,white,ATLAS,[512,1539,512,68]);
        b.box(.03,2.37,0,.45,.82,.39,dark);
        b.face(.03,2.4,.207,.36,.76,white,WALK);
        b.box(0,6.44,-.64,.11,.12,1.42,trim);
        b.box(0,6.36,-1.46,.36,.17,.98,0xffe6bd,EMIT,true);
    });
    for(let i=0;i<5;i++) {
        const z=-18-i*13;
        b.box(-8.51,.12,z,.13,7.36,.13,metal);
        b.box(-7.31,7.41,z,2.54,.12,.13,trim);
        b.box(-5.84,7.3,z,.96,.16,.4,i%2?gold:0xb4eaff,EMIT,true);
        glow.face(-5.84,5.36,z+.22,5.4,4,i%2?gold:0x84e7ff,HALO);
        glow.face(-5.84,.01,z,7.3,7.31,i%2?gold:0x8acfff,CONE);
        glow.flat(-5.84,.012,z,9,12,i%2?gold:aqua,SPILL);
    }
    glow.face(-8.54,4.4,-12.91,5,4,0xffb05b,HALO);
    glow.at(-15,0,-15,PI/4,()=>{
        glow.face(0,.15,1.1,18,14,k%2?aqua:red,SPILL);
        glow.flat(0,.2,3.4,14,9,k%2?aqua:0xff8133,SPILL);
    });
    // Paired utility lines sag between poles.
    for(let j=0;j<4;j++) {
        const z=-16-j*.37;
        const height=x=>6.65+.012*x*x+.16*j;
        for(let x=-10;x<10;x+=2) {
            const y=height(x),v=height(x+2);
            b.quad([x,y,z],[x+2,v,z],[x+2,v+.034,z],[x,y+.034,z],dark);
        }
    }
    // Drinks machine, illuminated timetable, roadside utility cabinet.
    b.at(-14.86,0,-10.65,0,()=>{
        b.box(0,.17,0,1.43,2.15,.84,0x941b32);
        b.face(0,.94,.43,1.26,1.23,white,ATLAS,[522,1628,316,132]);
        b.face(0,.33,.43,.65,.14,dark);
        b.face(.48,.58,.43,.17,.14,aqua,EMIT);
    });
    b.box(-9.17,.16,-16,1.44,.93,.62,metal);
    b.box(-10.56,.16,-19,.24,2.23,1.84,iron);
    b.at(-10.42,.26,-19,QUARTER,()=>b.face(0,0,0,1.72,2.04,white,LED,blade((k+4)%8)));
    // Steel viaduct and guard rail, leaving a gap for the passing train.
    b.box(0,6.6,-47,24,1.1,4.8,iron,SOLID,true);
    for(const s of sides) b.box(8.9*s,.16,-47,1.26,6.46,3.54,metal);
    for(let j=0;j<24;j++) b.box(j-11.5,6.62,-44.55,.085,1.94,.09,trim);
    b.face(0,8.52,-44.51,24,.065,trim);
    b.face(0,7.08,-44.51,24,.095,0xff8550,EMIT);
}

function train(b) {
    for(let i=0;i<5;i++) {
        const x=(i-2)*13.2;
        b.box(x,7.83,0,12.92,2.95,2.93,0x697995);
        b.box(x,8.12,0,12.96,.28,2.97,0xe55026);
        for(const s of sides) {
            for(let j=0;j<8;j++) b.face(x+(j-3.5)*1.56,8.96,s*1.48,1.29,1.13,white,ATLAS,[515,1619,164,128]);
        }
        b.box(x,10.78,0,8,.26,1.7,trim);
    }
}

// Build the car body from bevelled rings. Windows slope in both axes.
function vehicle(b,van) {
    function ring(y,w,back,front,d) {
        return [[-w+d,y,front],[w-d,y,front],[w,y,front-d],[w,y,back+d],
            [w-d,y,back],[-w+d,y,back],[-w,y,back+d],[-w,y,front-d]];
    }
    function join(a,c,kind,color=white) {
        for(let i=0;i<8;i++) {
            const j=(i+1)%8;
            b.quad(a[i],a[j],c[j],c[i],color,kind);
        }
    }
    const a=ring(.16,.88,-2.16,2.26,.19),m=ring(.54,.955,-2.3,2.32,.19);
    const t=ring(.82,.92,-2.29,2.27,.14),u=ring(.945,.88,-2.12,2.05,.14);
    join(a,m,PAINT,0x9898a5);join(m,t,PAINT);join(t,u,PAINT);
    // Close the chamfered bonnet without coplanar overlap at the fenders.
    b.quad(u[0],u[1],u[4],u[5],white,PAINT);
    b.quad(u[1],u[2],u[3],u[4],white,PAINT);
    b.quad(u[5],u[6],u[7],u[0],white,PAINT);
    const roof=van?1.95:1.47, rear=van?-2.13:-1.67, nose=van?1.68:1.19;
    const bottom=ring(.944,.858,rear,nose,.105);
    const top=ring(roof,.723,van?-2.04:-1.15,van?1.22:.52,.118);
    join(bottom,top,GLASS);
    b.box(0,roof,(top[0][2]+top[4][2])*.5,1.36,.047,top[0][2]-top[4][2],white,PAINT);
    if(!van) {
        b.box(0,roof+.04,-.11,.7,.195,.31,0xffcb43,TAXI);
        for(const s of sides) b.face(0,roof+.05,-.11+s*.162,.68*s,.18,white,TAXI,taxiSign);
    }
    b.face(0,.44,2.333,.83,.33,0x899eae);
    b.face(0,.456,2.34,.796,.297,dark);
    for(let i=0;i<7;i++) b.face(0,.47+i*.04,2.345,.78,.013,trim);
    b.face(0,.566,2.352,.083,.086,0xc0b89f);
    for(const s of sides) {
        b.face(0,.18,s*2.302,1.44,.153,iron);
        b.face(0,.36,s*2.306,1.62,.038,0x99a9b3);
        b.face(0,.265,s*2.36,s*.5,.173,white,LICENSE,plate(0));
    }
    for(const s of sides) {
        b.face(s*.629,.5,2.328,.436,.247,dark);
        b.face(s*.629,.523,2.331,.407,.195,0xecfff9,EMIT);
        b.face(s*.835,.52,2.337,.06,.201,gold,EMIT);
        b.face(s*.631,.524,2.338,.018,.194,trim);
        b.face(s*.605,.57,-2.315,.53,.2,red,BRAKE);
        b.face(s*.605,.63,-2.321,.54,.035,0xffb565,EMIT);
        b.face(s*.842,.394,2.296,.135,.08,gold,EMIT);
        b.box(s*.937,1.02,nose-.34,.244,.117,.146,iron);
        b.face(s*.946,1.026,nose-.418,.177,.088,0x415370);
        for(const j of [0,1,2,3,4,5,6,7]) {
            const p=bottom[j],q=top[j];
            if(p[0]*s<0) continue;
            const sign=p[2]>0?.049:-.049;
            b.quad([p[0]+s*.012,p[1],p[2]+sign],p,q,[q[0]+s*.012,q[1],q[2]+sign],white,PAINT);
        }
        b.quad([s*.87,.937,-.3],[s*.87,.937,-.18],[s*.733,roof,-.18],[s*.733,roof,-.3],iron);
        b.at(.959*s,0,0,s*QUARTER,()=>{
            b.face(0,.515,0,4.19,.092,iron,BUMPER);
            b.face(0,.896,-.043,3.77,.028,0x839bb4);
            b.face(s*.24,.24,.013,.012,.644,iron);
            b.face(0,.26,-.013,3.98,.055,trim);
            for(const z of [-1.46,1.47]) {
                b.face(z,0,.021,.744,.744,white,WHEEL);
                // Tread spans the gap between the rim and the chassis.
                for(let j=0;j<8;j++) {
                    const tread=(i,t)=>[z+.36*Math.cos(i*PI/8),.37-.36*Math.sin(i*PI/8),t];
                    b.quad(tread(j,-.24),tread(j,.02),tread(j+1,.02),tread(j+1,-.24),dark);
                }
                b.face(-s*z*.38-.28*s,.772,-.017,.222,.045,trim);
            }
        });
    }
}
function walker(b) {
    for(const s of sides) {
        b.tube(s*.099,.066,0,.054,.36,0x0b1021,LEG,6,.067);
        b.tube(s*.099,.42,0,.067,.37,iron,LEG,6,.084);
        b.box(s*.099,0,.048,.132,.096,.234,0x090c13,LEG);
        b.tube(s*.205,.9,.03,.064,.35,metal,COAT,6,.085);
    }
    b.tube(-.21,.69,.07,.048,.23,metal,COAT,6,.065);
    b.box(.19,.91,.14,.108,.103,.23,metal,COAT);
    b.tube(0,.56,0,.238,.41,metal,COAT,8,.167);
    b.tube(0,.97,0,.167,.305,metal,COAT,8,.214);
    b.tube(0,1.275,0,.214,.08,trim,COAT,8,.11);
    b.tube(0,1.34,.012,.087,.164,0x815052,SOLID,8,.128);
    b.tube(0,1.46,0,.141,.129,dark,SOLID,8,.101);
    b.tube(0,1.589,0,.101,.04,dark,SOLID,8,.02);
    b.box(.16,.91,.21,.023,1.08,.023,trim);
    b.tube(.16,1.68,.21,.656,.137,white,UMBRELLA,10,.48);
    b.tube(.16,1.817,.21,.48,.145,white,UMBRELLA,10,.048);
    b.tube(.16,1.958,.21,.041,.092,iron);
}

// Forty-second light cycle. The two directions have protected green phases,
// followed by an all-pedestrian crossing. Absolute time also handles seeks.
const carColors=[0xe57d0a,0xafb8c2,0x19526c,0x901932,0x272d43,0x606a7b,0x26406f,0x4c263d];
const umbrellaColors=[0xe12238,0x186c85,0xf7b948,0x243864,0xb3cce4,0x111730,0xc43254];
const cycle=t=>t-40*Math.floor(t/40);
const offset=3.63;
function distanceFromStop(t) {
    // Smooth acceleration from rest, with a matching approach to the red light.
    return t<=0?0:t<2?t*t*2.35:9.4*(t-1);
}

function cast(gl,build,count) {
    const b=new Batch(); build(b);
    const mesh=b.mesh(gl,count);
    return {
        mesh, count:0,
        add(x,z,angle,action,color,flag=0) {
            const at=this.count++*4, p=mesh.attributes.pose.data,s=mesh.attributes.style.data;
            p[at]=x; p[at+1]=z; p[at+2]=angle; p[at+3]=action;
            s[at]=(color>>16)/255; s[at+1]=(color>>8&255)/255; s[at+2]=(color&255)/255; s[at+3]=flag;
        },
        upload() {
            mesh.attributes.pose.needsUpdate=mesh.attributes.style.needsUpdate=true;
            mesh.setInstancedCount(this.count);
            this.count=0;
        }
    };
}

function animate(city,time,seed) {
    const phase=cycle(time+offset);
    const {cars,vans,people,train,lights,feet}=city;
    for(let k=0;k<4;k++) {
        const angle=k*QUARTER,c=Math.cos(angle),s=Math.sin(angle);
        const t=cycle(phase-(k%2)*13);
        for(let lane=0;lane<2;lane++) for(let i=0;i<6;i++) {
            const id=k*12+lane*6+i, variant=variantFor(id,seed);
            const delay=i*.6+lane*.43+(k>=2?.34:0);
            const local=t-delay;
            const approach=local-22-i*.34;
            const position=-14.85-i*6.28+(t<18?distanceFromStop(local):-distanceFromStop(-approach));
            if(Math.abs(position)>100) continue;
            const lateral=1.95+lane*3.76;
            const x=c*lateral+s*position,z=c*position-s*lateral;
            const van=i>0 && variant%6===1;
            const taxi=i===0 && lane===(k===2?1:0);
            const color=taxi?carColors[0]:carColors[1+variant%7];
            const brake=t>=18?smoothstep(-2,0,approach):1-smoothstep(0,.42,local);
            // Cars encode the plate slot and taxi bit below zero. Pedestrians
            // use the positive half of the same instance field for height.
            (van?vans:cars).add(x,z,angle,brake,color,-(taxi?1:0)-variant%12*2);
            lights.add(x,z,angle,brake,color);
        }
        // Opposing streams use separate halves of each zebra crossing.
        for(let i=0;i<10;i++) {
            const way=i<5?1:-1;
            const rand=variantFor(i+41*k,seed), row=i%5;
            const start=25.07+row*.45+(rand%23)*.026;
            const end=36.5+row*.58+(rand%29)*.026;
            const progress=clamp((phase-start)/(end-start));
            const travel=way*lerp(-8.66-row*.96,12.5-row*.96,progress);
            const lane=9.68+way*(.35+(rand%8)*.133);
            const x=c*travel-s*lane,z=-s*travel-c*lane;
            const step=progress>0&&progress<1 ? Math.sin((phase-start)*8.6+rand%31) : 0;
            people.add(x,z,angle+way*QUARTER,step,umbrellaColors[rand%7],.89+(rand%18)*.01);
            feet.add(x,z,angle,step,dark);
        }
    }
    const rail=(time+1)%16*13-61;
    train.add(rail,-47,0,0,white);
    train.add(-47,-rail,QUARTER,0,white);
    train.add(-rail,47,0,0,white);
    train.add(47,rail,QUARTER,0,white);
    for(const group of city.animated) group.upload();
}

function variantFor(id,seed) {
    let v=Math.imul(id+17,0x45d9f3b)^seed;
    v=Math.imul(v^(v>>>16),0x45d9f3b);
    return (v^(v>>>16))>>>0;
}

// Additional sets each occupy their own local coordinate system. Only the
// current set is submitted, even for the reflection. The street atlas, player
// artwork and live broadcast stay resident throughout the edit.
function screenWall(b,x,y,z,w,kind=AD) {
    b.box(x,y-.08,z-.12,w+.19,w*.5+.16,.23,iron,SOLID,true);
    b.face(x,y,z+.01,w,w*.5,white,kind);
    b.face(x,y-.052,z+.014,w,.025,aqua,EMIT);
}
function skyline(b,seed) {
    const rand=mulberry32(seed);
    for(let row=0;row<3;row++) {
        let x=-97;
        while(x<100) {
            const w=4+rand()*12;
            const canyon=1-.52*Math.exp(-Math.pow((x+w/2-4)/13,2));
            const h=7+(row*6+rand()*(row===2?33:15))*canyon;
            b.at(x+w/2,-8,-23-row*18-rand()*6,.33*rand(),()=>{
                const floors=Math.ceil(h/22), id=Math.floor(rand()*4);
                for(let i=0;i<floors;i++) b.face(0,i*h/floors,0,w,h/floors,white,ATLAS,office(id));
                for(const s of sides) b.at(s*w/2,0,-4,s*QUARTER,()=>b.face(0,0,0,8,h,0x83a3bf,ATLAS,office((id+1)%4)));
                b.box(0,h,-2,w,.32,4,iron);
                b.box(0,h,-1.5,w*.54,1.44,2.7,metal);
                b.box(w*.32,h,-1,.094,3.8,.094,trim);
                b.face(w*.32,h+3.8,-1,.22,.21,red,BEACON);
                if(id%2) b.face(-w*.41,0,.03,.096,h,id===1?aqua:red,EMIT);
                if(id===1 || id===3) {
                    b.face(0,h-2,.04,w,.078,id===3?red:gold,EMIT);
                    b.face(w*.24,h-6.1,.04,1.3,5.2,white,LED,blade((id+row*2)%8));
                }
            });
            x+=w+.36;
        }
    }
}

function alley(b,glow) {
    const JACKET=49,jeans=50;
    // Jidōhanbaiki outside a ramen bar. The illuminated shelves and selection
    // buttons are independent of the customer and the dispensed drink.
    b.face(0,0,-.96,17,9,white,ATLAS,office(2));
    b.box(-1.07,.06,-.44,1.87,2.36,.86,0xc21629);
    b.face(-1.07,.13,.001,1.74,2.2,0xdd2540);
    b.face(-1.07,1.05,.014,1.68,1.21,0x699198);
    const colors=[0xf32438,0x16819f,0x11285e,0xff9832,0xffeee0,0x328c58];
    for(let j=0;j<3;j++) {
        const y=1.14+j*.37;
        b.box(-1.07,y-.066,.053,1.64,.073,.107,metal);
        for(let i=0;i<9;i++) {
            const x=-1.77+i*.175;
            b.tube(x,y,.084,.063,.211,colors[(i+j*3)%6],BOTTLE,8);
            b.tube(x,y+.21,.084,.062,.032,0xdbebfc,BOTTLE,8,.042);
            b.tube(x,y+.089,.084,.065,.037,0xf5ebca,BOTTLE,8);
            b.face(x,y-.052,.116,.095,.029,0x54faff,i===7&&j===0?BUTTON:EMIT);
        }
    }
    b.face(-1.6,.38,.025,.59,.59,white,ART);
    b.face(-.79,.335,.027,.668,.289,dark);
    b.face(-.79,.365,.039,.64,.04,trim);
    b.face(-.46,.76,.022,.29,.16,iron);
    b.face(-.46,.8,.029,.21,.038,aqua,EMIT);
    b.tube(-.545,.418,.15,.058,.19,0xff4444,VEND,10);
    b.tube(-.545,.5,.15,.061,.04,0xfff5e2,VEND,10);
    b.tube(-.545,.605,.15,.059,.02,0xffebad,VEND,10,.02);
    for(const s of sides) b.box(-1.07+s*.72,0,-.44,.24,.085,.58,dark);
    glow.face(-1.06,.1,.23,3.25,3.19,0x347898,SPILL);
    glow.flat(-1.04,.02,.57,3.3,3.1,0x8ddfff,SPILL);
    screenWall(b,-.28,2.67,-.267,3.86);
    b.at(7.16,0,1.59,-QUARTER,()=>shopFront(b,5.02,5));
    b.at(8.43,0,2.5,-QUARTER,()=>b.face(0,0,0,14,24,white,ATLAS,office(0)));
    b.at(4.44,0,-.91,0,()=>shopFront(b,5.74,0));
    b.at(-5.45,0,-.91,0,()=>shopFront(b,6.32,3));
    for(let i=0;i<5;i++) {
        b.tube(1.41-i*.15,0,-.66,.052,6.5,i%2?metal:trim);
        b.box(.62,2.26+i*.088,-.44,1.62,.054,.04,iron);
    }
    for(const s of sides) {
        b.box(s*2.52,0,-.02,.16,6.47,.15,iron);
        b.face(s*2.52,.47,.067,.082,3.1,s>0?red:aqua,EMIT);
    }
    b.box(-2.87,.02,.138,.62,1.08,.56,0x214865);
    b.box(-2.87,1.1,.138,.65,.14,.6,trim);
    b.face(-2.87,.914,.422,.47,.09,dark);
    b.box(0,5.07,-.04,9,.12,1.33,iron,SOLID,true);
    // Hood, rain shell, shoulder bag, trouser cuffs and trainers.
    const shell=0xff9526;
    for(const s of sides) {
        const x=.29+s*.114,z=.74-s*.106;
        b.tube(x,.135,z,.086,.74,0x1d2c49,jeans,8,.107);
        b.box(x-.04,.012,z-.032,.17,.121,.263,0x1a2039);
        b.box(x-.04,.016,z-.036,.18,.039,.284,0x99a9c5);
    }
    b.tube(.26,.712,.737,.263,.64,shell,JACKET,9,.223);
    b.tube(.26,1.355,.737,.222,.086,shell,JACKET,9,.123);
    b.tube(.194,1.38,.699,.124,.258,0x98614a,JACKET);
    b.tube(.26,1.406,.747,.178,.239,0xd66d16,JACKET,9,.196);
    b.tube(.26,1.645,.747,.196,.123,shell,JACKET,9,.082);
    b.tube(.26,1.767,.747,.082,.023,shell,JACKET,9,.01);
    b.tube(.128,1.504,.646,.117,.13,0x21263c,JACKET,8);
    b.tube(.306,.975,.526,.089,.39,shell,JACKET);
    b.tube(.023,1.029,.746,.094,.306,shell,JACKET,8,.104);
    b.box(-.163,1.04,.634,.42,.14,.166,shell,REACH);
    b.tube(-.411,1.042,.603,.077,.128,0x553239,REACH);
    b.at(.453,.811,.886,.79,()=>{
        b.box(0,0,0,.391,.49,.172,0x192644,JACKET);
        b.box(0,.044,.102,.3,.172,.07,0x384766,JACKET);
        b.face(0,.248,.096,.184,.174,white,ART);
        b.face(0,.14,.142,.126,.024,gold,EMIT);
    });
    glow.flat(.29,.012,.74,1.57,1.32,dark,FOOT);
}

function commuter(b,x,z,coat) {
    b.at(x,0,z,PI*.95,()=>{
        for(const s of sides) {
            b.tube(s*.096,.066,s*.072,.064,.781,dark,SOLID,6,.086);
            b.box(s*.096,.002,s*.072+.031,.12,.094,.226,iron);
            b.tube(s*.218,.746,.018,.063,.583,coat,SOLID,6,.084);
        }
        b.tube(0,.662,0,.243,.685,coat,SOLID,8,.21);
        b.tube(0,1.347,0,.212,.09,trim,SOLID,8,.14);
        b.tube(0,1.431,0,.106,.217,0x8e5142);
        b.tube(0,1.5,-.043,.148,.207,iron,SOLID,8,.088);
        b.box(.235,.45,-.03,.11,.342,.413,0x683e38);
        b.box(0,.87,-.25,.331,.422,.175,iron);
        b.face(0,.981,-.344,-.199,.204,white,ART);
    });
}
function station(b,glow) {
    skyline(b,751);
    b.at(38,0,0,-QUARTER,()=>b.face(0,0,0,77,32,white,ATLAS,office(0)));
    b.at(-38,0,0,QUARTER,()=>b.face(0,0,0,77,32,white,ATLAS,office(1)));
    for(let i=-6;i<=6;i++) {
        b.face(i*6,0,5.3,-6,5.1,white,ATLAS,shop(i%2?3:6));
        b.face(i*6,.4,-11.6,6,6.24,white,ATLAS,office(0));
        b.face(i*6,1.21,-11.43,5.38,2.68,white,i%2?MARQUEE:AD);
        b.box(i*6,5.2,-11.6,6,.17,.99,iron,SOLID,true);
        b.face(i*6,5.37,-11.06,5.97,.083,aqua,EMIT);
    }
    for(const x of [-21.2,-14.5,-10.7,-9.6,-4.6,1.71,5.8,11.44,12.41,19.5]) {
        commuter(b,x,-1.62,x>0?0x664035:0x273753);
        glow.flat(x,.014,-1.62,1.37,.97,dark,FOOT);
    }
    // Steel canopy ribs, fluorescent strips, platform tiles and tactile edge.
    b.box(0,4.76,1,77,.18,11,metal,SOLID,true);
    for(let i=-6;i<=6;i++) {
        const x=i*6;
        b.box(x,0,-.63,.32,4.81,.32,0x528399);
        b.box(x,.01,-.63,.54,.52,.52,iron);
        b.box(x,1.34,-.63,.336,.19,.336,0xff8438,EMIT);
        b.box(x,4.31,1,.25,.44,11,iron,SOLID,true);
        b.box(x+3,4.36,-1.37,4.62,.106,.23,0xbaeeff,EMIT,true);
        glow.face(x+3,2.94,-1.22,7.44,2.84,0x72ddff,SPILL);
        glow.flat(x+3,.018,-1.23,7.6,6.1,0x5ad9ff,SPILL);
        if(i%2===0) {
            screenWall(b,x+3,1.11,-.62,4.64);
            b.box(x+3,.43,.224,3.58,.13,.58,0xb64c34);
            for(const s of sides) b.box(x+3+s*1.35,0,.22,.13,.44,.49,iron);
            for(let j=0;j<5;j++) b.box(x+1.6+j*.7,.545,-.02,.646,.45,.082,0xc0502e);
        } else {
            b.box(x+3,3.24,.13,3.21,.83,.18,iron,SOLID,true);
            b.face(x+3,3.32,.236,3,.686,white,LED,[0,56,512,118]);
            b.face(x+3,3.26,.237,3.1,.039,gold,EMIT);
        }
    }
    for(let j=0;j<9;j++) b.box(0,4.65,j-3.1,76,.08,.096,trim,SOLID,true);
    b.flat(0,.007,-2.36,88,.284,0xf3b13d);
    b.flat(0,.008,-2.92,88,.088,white,EMIT);
    for(let i=-110;i<=110;i++) b.flat(i*.286,.011,-2.36,.039,.26,0x935026);
    b.box(0,.04,-6.5,110,.21,4.65,dark);
    // Each car has its own doors, sill, destination stripe and illuminated windows.
    for(let i=-2;i<=2;i++) {
        const x=i*13.97;
        b.box(x,.26,-6.3,13.83,3.56,3.32,0x64869e,EXPRESS);
        b.face(x,.77,-4.614,13.8,.32,0xf36c28,EXPRESS);
        b.face(x,1.136,-4.609,13.8,.047,0xffd597,EXPRESS);
        b.face(x,3.38,-4.61,13.8,.18,0x192945,EXPRESS);
        for(let j=0;j<9;j++) {
            const a=x+(j-4)*1.5;
            if(j%3===1) {
                b.face(a,.334,-4.597,1.328,2.94,metal,EXPRESS);
                b.face(a,1.626,-4.585,1.02,1.343,0xb0deff,CARRIAGE,[512,56,160,118]);
                b.face(a,.34,-4.569,.059,2.93,iron,EXPRESS);
            } else {
                b.face(a,1.39,-4.59,1.398,1.74,dark,EXPRESS);
                b.face(a,1.48,-4.575,1.24,1.54,j%2?0xffdbad:0xb0deff,CARRIAGE,[512+(1+j%2)*160,56,160,118]);
            }
        }
    }
}

function recordShop(b,glow) {
    // Listening booth. The record label and the sleeve are the actual cover.
    b.face(0,0,-2.14,12,6,0x39435d,ATLAS,office(2));
    b.box(0,0,0,7,.872,1.52,0x773d38);
    b.box(0,.873,0,7,.089,1.55,0xaf6942);
    b.face(0,.821,.768,6.97,.055,0xff8826,EMIT);
    b.box(0,.96,0,1.986,.17,1.235,iron);
    b.face(0,1.073,.621,1.944,.034,0x73949a);
    b.tube(-.25,1.13,0,.554,.123,trim,SOLID,48);
    b.tube(-.25,1.152,0,.557,.026,iron,SOLID,48);
    b.flat(-.25,1.26,0,1.11,1.11,white,VINYL);
    b.tube(-.25,1.265,0,.015,.029,white);
    b.tube(.475,1.13,-.287,.094,.23,metal,SOLID,16);
    b.at(.482,1.334,-.296,-.72,()=>{
        b.box(0,0,.232,.023,.029,.768,0xb7d2ea);
        b.box(0,-.013,-.156,.098,.056,.179,iron);
        b.box(0,-.055,.613,.063,.078,.164,red);
    });
    for(let i=0;i<5;i++) {
        b.tube(.82,1.133,i*.224-.477,.064,.082,0x557091,SOLID,14);
        b.flat(.82,1.219,i*.224-.477,.012,.09,white);
    }
    b.flat(.49,1.138,.299,.322,.283,white,METER);
    b.flat(-.88,1.137,.42,.103,.119,red,EMIT);
    b.box(-1.28,.97,-.45,.95,.965,.074,dark);
    b.face(-1.28,.976,-.407,.94,.94,white,ART);
    screenWall(b,.03,1.657,-2.06,3.54,MARQUEE);
    for(const s of sides) {
        b.box(2.42*s,.851,-1.62,1.01,2.53,.81,iron);
        for(let i=0;i<3;i++) {
            const x=s*2.42,y=1.02+i*.781;
            b.face(x,y,-1.2,.72,.72,white,VINYL);
        }
        b.face(s*1.873,1.45,-1.82,.044,2.26,s>0?red:aqua,EMIT);
        glow.face(s*1.86,1,-1.142,1.68,3.26,s>0?red:aqua,SPILL);
        for(let i=0;i<4;i++) {
            const x=(1.61+i*.51)*s;
            for(let j=0;j<6;j++) {
                const z=-.34+j*.134;
                b.box(x,.97,z,.499,.493,.058,iron);
                if((i+j)%3) b.face(x,.973,z+.032,.48,.48,[red,gold,aqua,0xa54ee1][(i+j)%4],SLEEVE);
                else b.face(x,.973,z+.032,.48,.48,white,ART);
            }
        }
        b.at(s*3.59,0,-.587,-s*QUARTER,()=>b.face(0,0,0,3.14,3.9,white,ATLAS,shop(6)));
    }
    b.box(0,3.78,0,9,.16,9,iron,SOLID,true);
    for(let i=0;i<6;i++) b.box(0,3.71,i*.78-1.42,8,.042,.08,i%2?red:aqua,EMIT,true);
}

function rooftop(b,glow) {
    skyline(b,77017);
    b.face(0,-39,-107,264,181,white,SKY);
    // A roof-level relay mast, guy wires and an illuminated album hoarding.
    b.at(-2.87,0,-8,.14,()=>{
        for(const x of [-4.33,0,4.33]) b.box(x,0,-.284,.214,9,.26,metal);
        for(let j=0;j<11;j++) b.box(0,.32+j*.58,-.38,10.43,.094,.14,iron);
        b.box(0,2.34,0,11.38,.22,1.28,trim,SOLID,true);
        screenWall(b,0,2.74,0,10.84);
        b.face(0,1.54,.04,10.67,.76,aqua,SPECTRUM);
        for(let j=0;j<6;j++) b.box(-4.81+j*1.93,2.56,.538,.48,.12,.19,0xffcc88,EMIT);
        glow.face(0,-.7,.62,16,12,0xff3769,SPILL);
    });
    for(const s of sides) {
        b.box(s*13,.05,-1,.27,.68,28,iron);
        b.box(s*13,.96,-1,.09,.089,28,trim);
    }
    for(let i=0;i<35;i++) b.box(i*.75-12.75,0,-12.1,.042,1.42,.042,trim);
    b.box(0,1.34,-12.1,26,.082,.084,trim);
    b.box(0,.02,-12.1,26,.52,.22,metal);
    b.box(0,.55,-12.1,26,.038,.29,trim);
    for(let j=0;j<5;j++) {
        b.box(9.9,.016,-6+j*2.7,3.4,1.45,2.18,metal);
        for(let i=0;i<9;i++) b.box(9.89,1.49,-6.84+j*2.7+i*.206,3.24,.056,.11,iron);
        b.face(9.89,.242,-4.88+j*2.7,2.78,.901,0x526783,ATLAS,office(3));
    }
    for(const x of [-10.26,7.23]) {
        for(let j=0;j<3;j++) b.tube(x+j*.33,0,-10,.083,12-j*2,iron);
        for(let j=0;j<9;j++) b.box(x+.34,j*1.24,-10,1.3,.061,.142,trim);
        b.face(x,11.96,-9.92,.17,.19,red,EMIT);
        glow.face(x,10.31,-9.78,3.52,3.52,red,HALO);
    }
    for(let i=0;i<3;i++) b.box(-11.46+i*.39,.054,.4,.211,.12,16,trim);
}

function makeSet(gl,build) {
    const b=new Batch(), glow=new Batch();
    build(b,glow);
    return {blocks:b.mesh(gl),glow:glow.mesh(gl)};
}

function buildCity(gl) {
    const rand=mulberry32(991);
    const b=new Batch(),glow=new Batch();
    for(let k=0;k<4;k++) {
        b.at(0,0,0,k*QUARTER,()=>{
            district(b,k,rand);
            glow.at(0,0,0,k*QUARTER,()=>streets(b,glow,k));
        });
    }
    const road=new Batch(); road.flat(0,0,0,330,330,white);
    const cars=cast(gl,b=>vehicle(b,false),48);
    const vans=cast(gl,b=>vehicle(b,true),48);
    const people=cast(gl,walker,40);
    const rail=cast(gl,train,4);
    const lights=cast(gl,b=>{
        b.flat(0,.033,0,3.76,6.69,dark,SHADOW);
        for(const s of sides) {
            b.flat(.68*s,.039,5.75,3.7,7.2,0xbfe9ff,BEAM);
            b.flat(.62*s,.044,-3.98,1.77,3.86,0xff1525,TAIL);
            b.face(.62*s,-.22,2.4,1.96,1.76,0xfff0cc,HALO);
        }
    },48);
    const feet=cast(gl,b=>b.flat(0,.025,0,1.21,.98,dark,FOOT),40);
    return {blocks:b.mesh(gl),glow:glow.mesh(gl),road:road.mesh(gl),cars,vans,people,train:rail,lights,feet,
        opaque:[cars,vans,people,rail],animated:[cars,vans,people,rail,lights,feet]};
}

// Lenses and camera moves are coupled to traffic, independently of frame rate.
// Different sides of the block become the focus on successive cycles.
const CROSSING=0, VENDING=1, PLATFORM=2, SHOP=3, ROOF=4;
const cuts=[
    [[12.8,22],[30,40],[48,57],[57,68]],
    [[7.6,16.3],[20,29.3],[40,50.1],[69,78.6]],
];
function locationAt(u,time,seed) {
    const at=time%80, reel=Math.floor(time/80);
    // Intercut the street with four vignettes. A new reel rotates the
    // locations through the edit points and exposes different street shots.
    const rotate=(reel+seed)%4;
    let index=-1, start=0, duration=0;
    let nearest=1;
    const edit=cuts[reel%2];
    for(let i=0;i<edit.length;i++) {
        const [from,to]=edit[i];
        nearest=Math.min(nearest,Math.abs(at-from),Math.abs(at-to));
        if(at>=from && at<to) { index=i;start=from;duration=to-from; }
    }
    u.pan.value=1-smoothstep(0,.21,nearest);
    const set=index<0?CROSSING:1+(index+rotate)%4;
    u.sceneTime.value=duration?(at-start)/duration*10:0;
    u.setId.value=set;
    return set;
}

function camera(u,time,aspect,seed,pulse) {
    const t=cycle(time), lap=Math.floor(time/40);
    const set=u.setId.value, local=u.sceneTime.value;
    const turn=set===CROSSING?lap%2*PI:0;
    const variation=Math.sin((seed%101)+lap*3.1);
    function frame(name,x,y,z,tx,ty,tz,fov,roll=0) {
        const a=Math.sin(turn),b=Math.cos(turn),eye=u.eye.value;
        eye[0]=x*b+z*a; eye[1]=y; eye[2]=z*b-x*a;
        const yaw=Math.atan2(x-tx,z-tz)+turn;
        const pitch=Math.atan2(y-ty,Math.hypot(x-tx,z-tz));
        const s=Math.sin(yaw),c=Math.cos(yaw),p=Math.sin(pitch),q=Math.cos(pitch);
        const h=Math.cos(roll),v=Math.sin(roll),m=u.view.value;
        m[0]=c*h-s*p*v; m[1]=-s*p*h-c*v; m[2]=-s*q;
        m[3]=q*v; m[4]=q*h; m[5]=-p;
        m[6]=-s*h-c*p*v; m[7]=-c*p*h+s*v; m[8]=-c*q;
        // Keep the entire advertising panel in portrait close-ups.
        const posterShot=name==='Records' || name==='Alley' || name==='Rooftop';
        const fit=posterShot ? Math.min(1,aspect/.79) : 1;
        const focal=fit*(1+pulse*.004)/Math.tan(fov*PI/360)*Math.max(.63,Math.min(1,Math.sqrt(aspect)));
        u.lens.value[0]=focal/aspect; u.lens.value[1]=focal;
        return name;
    }
    if(set===VENDING) {
        if(local<6.9) {
            const d=smoothstep(0,7.8,local);
            return frame('Vending',-3.63+2.25*d,1.83-.68*d,4.74-1.91*d,-.48,1.8-1.095*d,0,49-6*d);
        }
        const d=(local-6.9)/3.1;
        return frame('Alley',1.64-1.43*d,1.46+1.79*d,4.62-d,-.34,1.83+1.67*d,-.4,47);
    }
    if(set===PLATFORM) {
        if(local<6.8) {
            const d=local/6.8;
            return frame('Platform',-7.37+5*d,1.34+.42*d,2.4,.48+6*d,1.96,-1.92,53,-.019+.026*d);
        }
        const d=(local-6.8)/3.2;
        return frame('Express',7.9-2.85*d,.92+.21*d,-2.14,-4,1.93,-4.66,47);
    }
    if(set===SHOP) {
        if(local<5.4) {
            const d=local/5.4;
            return frame('Vinyl',.68-.96*d,2.62-.63*d,1.48-.48*d,-.17,1.2,-.01,46,.064-.07*d);
        }
        const d=(local-5.4)/4.6;
        return frame('Records',-1.46+1.61*d,1.42+.59*d,1.69+1.06*d,-.29+.3*d,1.56+.56*d,-1.04,54-6*d);
    }
    if(set===ROOF) {
        const d=smoothstep(-1,11,local);
        return frame('Rooftop',-2.8+6.6*d,1.89+11.7*d,2.34+6.23*d,-2.61+Math.min(1,aspect)*3.26*d,4.61+5.4*d,-8-4.1*d,46+14*d,-.028+.036*d);
    }
    if(lap%2) {
        // Reverse angles follow the same traffic cycle. Start on the side
        // of a moving car, then let the train cross high in the frame.
        if(t<5.4) {
            const d=t/5.4;
            return frame('Tracking',7.23,1.58+2.7*d,-9+18*d,-2,.99,-.5+9*d,54,.024-.048*d);
        }
        if(t<10.1) {
            const d=(t-5.4)/4.7;
            return frame('Viaduct',-1.6+3*d,5.7+3.1*d,1,-1.34+2.5*d,6.38,-42,29-5*d);
        }
        if(t<16.2) {
            const d=(t-10.1)/6.1;
            return frame('Corner',-7.4+2.3*d,7.3-5.2*d,7.63,2.4*d,1.7,-2,56-6*d,-.04+.04*d);
        }
        if(t<22) {
            const d=(t-16.2)/5.8;
            return frame('Record',3.3+2*d,4.92+2.6*d,1.27-3*d,14.4,8,-14.5,50-10*d,.025);
        }
        if(t<29) {
            const d=(t-22)/7;
            return frame('Canopies',-3+5*d,16+6*d,-3,-1+4*d,.8,-9.6,49+6*d);
        }
        if(t<34.6) {
            const d=(t-29)/5.6;
            return frame('Pavement',-.6+3*d,.63+.44*d,-3.3,-1,1.42,-12,51,.028*d);
        }
        const d=(t-34.6)/5.4;
        return frame('Boom',6+3*d,4.7+8*d,5+d,1,1.38,-4,52);
    }
    if(t<7.6) {
        const d=t/7.6,angle=.34+.56*d+variation*.09,r=20-4*d;
        return frame('Crane',Math.sin(angle)*r,15-6*d,Math.cos(angle)*r,-2,1.65+d,-2,55-4*d,-.025+.04*d);
    }
    if(t<12.8) {
        const d=(t-7.6)/5.2, x=-14.85+distanceFromStop(t+offset-13);
        return frame('Taxi',x+9.4-4.4*d,1.01+.64*d,.05,x,.89,-2,42+11*d,.025-.047*d);
    }
    if(t<18) {
        const d=(t-12.8)/5.2;
        return frame('Avenue',9-8*d,1.04+.95*d,.08,-27,4.7,-1.7,44-10*d,-.012);
    }
    if(t<23.2) {
        const d=(t-18)/5.2;
        return frame('Marquee',-2-3*d,3.4+1.6*d,4.4-3*d,-14,5.64,-15,49-7*d,.032-.044*d);
    }
    if(t<30) {
        const d=(t-23.2)/6.8,a=.17+d*.72;
        return frame('Scramble',Math.sin(a)*3,31+6*d,Math.cos(a)*3,0,0,0,54,.05);
    }
    if(t<35.9) {
        const d=(t-30)/5.9;
        return frame('Umbrellas',7.4-3*d,2.4-1.42*d,-5.62,-2.5+5*d,1.49,-10.4,39+7*d,-.016);
    }
    const d=(t-35.9)/4.1;
    return frame('Departure',.04,1.5+2*d,4.4-5*d,2.7,1.84,-16,34+12*d);
}

// Reflect the geometry across the road into a small second colour buffer.
// The road and additive light cards never appear in that buffer.
const worldVertex=`
precision highp float;
attribute vec3 position, normal, tex, ink;
#ifdef ACTOR
attribute vec4 pose, style;
#endif
uniform mat3 view;
uniform vec3 eye;
uniform vec2 lens;
uniform float mirror, phase, beat, clock, sceneTime;
varying vec3 world, nrm, st, base;
void main() {
    vec3 p=position;
    nrm=normal; base=ink; st=tex;
    float k=tex.z;
#ifdef ACTOR
    float a=pose.z,s=sin(a),c=cos(a);
    mat2 rotation=mat2(c,-s,s,c);
    if(k==20.) base*=style.rgb;
    if(k==23.) base*=.61+.62*pose.w;
    if(k==36.) {
        st.z=1.;
        st.x+=floor(-style.w*.5)*146./2048.;
    }
    if(k==25. && mod(-style.w,2.)<.5) p=vec3(0.);
    if(k==24. && mod(-style.w,2.)>.5) st.z=19.;
    if(k==26.) base=style.rgb;
    if(k==27.) {
        float stepSize=sign(p.x)*pose.w;
        p.z+=stepSize*.32*(1.-p.y/.8)+.074*(1.-abs(p.y-.42)*2.5);
        p.y+=stepSize*stepSize*.06*(1.-p.y/.8);
    }
    if(k==28.) base*=mix(vec3(.48),style.rgb*2.7+.23,.62);
    if(k==31.) base*=.25+.75*pose.w;
    if((k>=26. && k<=28.) || (k==0. && style.w>.5)) {
        p.y*=style.w;
        p.y+=.034*pose.w*pose.w*smoothstep(0.,.75,p.y);
    }
    if(k==32. || (k>=26. && k<=28.) || (k==0. && style.w>.5)) {
        p.y+=.16*smoothstep(7.85,8.15,min(abs(pose.x),abs(pose.y)));
    }
    p.xz=rotation*p.xz+pose.xy;
    nrm.xz=rotation*nrm.xz;
#else
    // A button press, a drink falling into the hatch, then a stoop and lift.
    // Pose relative to the hips, with a second weight for the reaching arm.
    if(k==39. || k==40. || k==49. || k==50.) {
        float press=smoothstep(.75,2.,sceneTime)-smoothstep(2.44,3.33,sceneTime);
        float pick=smoothstep(3.43,4.84,sceneTime)-smoothstep(5.36,6.99,sceneTime);
        float hold=smoothstep(5.35,7.23,sceneTime);
        float weight=smoothstep(.14,.79,p.y);
        float angle=pick*weight*.76+press*weight*.13;
        vec3 hip=vec3(.26,.737,.737);
        vec3 d=p-hip;
        p.xy=hip.xy+mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*d.xy;
        p.z-=weight*pick*.19;
        if(k==39.) {
            float w=clamp((-position.x+.025)*2.43,0.,1.);
            vec3 shoulder=vec3(.0,1.11,.74);
            vec3 socket=hip+vec3(mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*(shoulder-hip).xy,
                shoulder.z-hip.z-pick*.19);
            vec3 hand=vec3(-.37,.91,.59)+vec3(-.173,.199,-.412)*press+
                vec3(-.155,-.401,-.41)*pick+vec3(.02,.271,-.02)*hold;
            p=mix(socket,hand,w)+vec3(0.,position.y-1.11,position.z-.62);
        }
        if(k==40.) {
            p=position;
            p.y+=.49*(1.-smoothstep(2.49,3.08,sceneTime));
            if(sceneTime<2.49) p=vec3(0.);
            p+=vec3(.20,.703,.426)*hold;
        }
    }
    if(k==43. || k==44.) p.x+=(sceneTime-4.9)*10.6;
    if(k>=5. && k<=10.) {
        float t=mod(phase-(k>=8.?13.:0.)+40.,40.);
        float bulb=t<8.5?0.:(t<10.?1.:2.);
        base*=mod(k-5.,3.)==bulb?1.32:.094;
    }
    if(k==13.) base*=.72+.28*sin(clock*4.+position.x*.76);
    if(k==2.) base*=1.+beat*.13;
#endif
    world=p;
    p.y*=mirror;
    vec3 v=view*(p-eye);
    gl_Position=vec4(v.xy*lens,v.z*1.001-.22,v.z);
}`;

const worldFragment=`
precision highp float;
varying vec3 world, nrm, st, base;
uniform sampler2D atlas,cover,broadcastMap;
uniform vec3 eye;
uniform float beat, phase, clock, sceneTime, progress;
uniform vec3 spectrum;
void main() {
    vec3 V=eye-world;
    float dist=length(V);
    V/=max(.01,dist);
    vec3 col=base, n=nrm;
    float k=floor(st.z+.5);
    vec2 uv=st.xy;
    float facing=abs(dot(n,V));
    float edge=pow(1.-min(facing,1.),3.);
    vec3 light=vec3(.62,.75,1.)*(.54+.34*n.y+.20*n.x+.095*n.z);
    // Cold skylight with warm shop spill near street level.
    light+=vec3(.43,.285,.155)*max(0.,1.-world.y*.14);
    if(k==37. || k==38.) {
        vec3 ad=texture2D(broadcastMap,uv).rgb;
        if(k==38.) {
            vec3 mountains=texture2D(atlas,uv*vec2(.497,.247)+vec2(.001,.251)).rgb;
            float wipe=sin(clock*.76-1.6)*1.61+.82;
            float d=wipe-uv.x+.14*uv.y;
            ad=mix(mountains,ad,smoothstep(-.032,.032,d));
            ad+=vec3(.86,.43,.28)*(1.-smoothstep(0.,.016,abs(d)));
        }
        float scan=sin(uv.y*579.+clock*5.);
        float shine=pow(max(0.,1.-abs(uv.x+.18*uv.y-fract(clock*.132)*1.63+.18)),24.);
        col=ad*(1.015+.084*beat+.041*scan)+shine*.12;
        if(uv.y<.027) col=mix(col,vec3(.24,.91,1.),.87*step(uv.x,progress));
    } else if(k==48.) {
        float band=sin(length(uv-.29)*53.);
        col=mix(vec3(.045,.054,.124),base,smoothstep(.22,.32,band));
        if(length(uv-.66)<.19) col=vec3(.98,.89,.73);
    } else if(k==46.) {
        vec2 sky=world.xy;
        float radius=length(sky-vec2(5.,33.));
        col=mix(vec3(.98,.31,.25),vec3(.048,.064,.209),smoothstep(4.,56.,sky.y));
        col+=vec3(.39,.101,.054)*exp(-.063*radius);
        col=mix(col,vec3(1.,.79,.56),1.-smoothstep(9.25,9.37,radius));
        vec2 star=fract(sky*.48)-.5;
        float spark=fract(sin(dot(floor(sky*.48),vec2(7.5,91.74)))*4231.);
        col+=.36*step(.77,spark)*(1.-smoothstep(.0,.072,length(star)));
        gl_FragColor=vec4(col,1.);
        return;
    } else if(k==45.) {
        vec2 p=uv-.5;
        float r=length(p);
        if(r>.5) discard;
        if(abs(n.y)>.5) {
            float a=clock*3.49;
            vec2 disc=mat2(cos(a),sin(a),-sin(a),cos(a))*p;
            float groove=.78+.15*sin(r*430.)+.07*sin(r*61.);
            float light=pow(abs(dot(normalize(p),vec2(.8,.6))),15.);
            col=vec3(.031,.041,.092)+groove*light*vec3(.39,.26,.38);
            if(r<.165) col=texture2D(cover,disc*2.96+.5).rgb;
        } else {
            col=vec3(.054,.075,.112)*(.7+.4*cos(r*40.));
            if(r<.19) col=vec3(.13,.21,.23);
            if(r>.46) col=vec3(.15,.23,.27);
        }
    } else if(k==47.) {
        float bar=step(uv.y,spectrum.x+.13*cos(floor(uv.x*14.)*3.+clock*5.)+.26*beat);
        col=mix(vec3(.07,.87,.82),vec3(1.,.26,.11),uv.y)*bar*step(.17,fract(uv.x*14.));
    } else if(k==44.) {
        col=texture2D(atlas,uv).rgb*base*1.14;
    } else if(k==43.) {
        col*=light+.36;
    } else if(k==42.) {
        col=col*(.46+.47*facing)+vec3(.15,.16,.17)*pow(facing,14.);
    } else if(k==41.) {
        col=sceneTime>2.&&sceneTime<3.36?vec3(1.,.27,.1):base;
    } else if(k==49. || k==50. || k==39.) {
        col*=light+.055;
        col+=vec3(.1,.26,.38)*edge;
    } else if(k<.5) {
        col*=light;
        col+=vec3(.042,.077,.139)*edge;
    } else if(k<3.5) {
        if(k<2.5) col*=texture2D(atlas,uv).rgb;
        else col*=texture2D(cover,uv).rgb*(1.12+.18*beat);
        if(k>1.5) {
            float scan=sin(world.y*108.);
            col*=.97+.052*scan;
        } else {
            col*=.77+.12*n.z;
            col+=vec3(.02,.047,.09)*edge;
        }
    } else if(k<10.5) {
        if(k>4.5) {
            float d=distance(uv,vec2(.5));
            if(d>.5) discard;
            col+=col*col*(1.-smoothstep(.15,.43,d));
        } else col+=col*col*.35;
    } else if(k<11.5) {
        col*=.68+.52*facing+.09*cos(uv.y*64.);
        col+=vec3(.32,.23,.09)*facing;
    } else if(k<12.5) {
        vec2 tile=fract(world.xz*1.22);
        float curb=min(min(tile.x,tile.y),min(1.-tile.x,1.-tile.y));
        col*=.6+.38*smoothstep(.0,.034,curb);
        col+=vec3(.14,.08,.04)*max(0.,1.-abs(min(abs(world.x),abs(world.z))-11.)*.5);
    } else if(k==14.) {
        float i=floor(uv.x*46.);
        float band=mix(spectrum.x,spectrum.z,uv.x);
        float amp=.16+.18*sin(i*1.78+clock*3.)+.14*cos(i*.67-clock*2.);
        float top=clamp(amp*band+beat*.23+.48*spectrum.y,.054,.89);
        float cell=step(.16,fract(uv.x*46.))*step(.11,fract(uv.y*13.));
        col=mix(vec3(.025,.037,.081),col*vec3(1.,.86,.8),cell*step(uv.y,top));
    } else if(k==15.) {
        bool go=phase>25. && phase<39.;
        vec2 p=vec2(uv.x-.5,(uv.y-(go?.27:.73))*2.);
        float head=1.-step(.088,length(p-vec2(0.,.21)));
        float leg=step(abs(abs(p.x)-max(.0,-p.y)*.52),.055);
        float body=step(abs(p.x),.128)*step(abs(p.y),.11);
        col=(go?vec3(.09,1.,.62):vec3(1.,.17,.23))*max(body,max(head,leg*step(-.31,p.y)*step(p.y,0.)));
    } else if(k==19.) {
        col=vec3(.98,.75,.32)*mod(floor(uv.x*54.)+floor(uv.y*2.),2.);
    } else if(k==20. || k==21. || k==24.) {
        // Moving ribbons of reflected windows on clear coat and tinted glass.
        vec3 R=reflect(-V,n);
        vec2 env=vec2(.128+.11*R.x+.009*world.x+.005*world.z,.78+.18*R.y+.008*world.z);
        vec3 reflection=texture2D(atlas,clamp(env,vec2(.006,.508),vec2(.992,.997))).rgb;
        vec3 stripe=mix(vec3(.98,.33,.13),vec3(.07,.87,1.),smoothstep(-.4,.4,R.x));
        reflection+=stripe*pow(max(0.,1.-abs(R.y-.18)),17.)*.52;
        if(k==21.) col=vec3(.011,.026,.057)+reflection*(.32+.41*edge)+vec3(.05,.13,.24)*edge;
        else col=base*light*(.72+n.y*.15)+reflection*(.14+.34*edge)+vec3(.13,.21,.34)*edge;
    } else if(k==22.) {
        vec2 p=uv-.5;
        float r=length(p);
        if(r>.5) discard;
        col=vec3(.026,.034,.057);
        if(r<.307) col=vec3(.26,.32,.4)*(.57+.36*sin(atan(p.y,p.x)*8.));
        if(abs(r-.296)<.019 || r<.07) col=vec3(.53,.59,.63);
    } else if(k==25. && uv.x<.11 && uv.y>.97) {
        col=texture2D(atlas,uv).rgb;
    } else if(k==26.) {
        col*=light*.85;
        col+=edge*vec3(.09,.13,.26)+vec3(.052,.085,.12)*step(uv.x,.044);
    } else if(k==28.) {
        col=col*light+vec3(.08,.14,.23)*edge;
    }
    float fog=1.-exp(-.008*max(0.,dist-13.)-.000067*dist*dist);
    vec3 mist=mix(vec3(.054,.164,.258),vec3(.215,.24,.446),smoothstep(.0,.55,-V.y));
    gl_FragColor=vec4(mix(col,mist,fog),1.);
}`;

const lightFragment=`
precision mediump float;
varying vec3 st, base;
void main() {
    vec2 p=st.xy*2.-1.;
    float k=floor(st.z+.5);
    if(k<11.) {
        float glow=pow(max(0.,1.-length(p)),3.3);
        gl_FragColor=vec4(base*glow*.58,0.);
    } else if(k==34.) {
        float t=st.y;
        float beam=(1.-smoothstep(.06,1.,abs(p.x)/(1.11-t)))*t*t;
        gl_FragColor=vec4(base*beam*.23,0.);
    } else if(k==35.) {
        gl_FragColor=vec4(base*pow(max(0.,1.-dot(p,p)),2.)*.166,0.);
    } else if(k==29. || k==32.) {
        float shadow=1.-smoothstep(.14,1.,dot(p,p));
        gl_FragColor=vec4(0.,.002,.007,shadow*.76);
    } else if(k==33.) {
        float glow=pow(max(0.,1.-length(p)),3.);
        float spike=exp(-abs(p.y)*23.)*(1.-abs(p.x));
        gl_FragColor=vec4(base*(glow*.56+spike*.31),0.);
    } else {
        float d=1.-st.y;
        float w=abs(p.x)/(.32+.68*d);
        float cone=(1.-smoothstep(.0,1.,w))*(1.-d)*(1.-d);
        gl_FragColor=vec4(base*cone*(k==30.?.39:.64),0.);
    }
}`;

const roadFragment=`
precision highp float;
varying vec3 world;
uniform sampler2D reflected, pavement, noiseMap, lettering;
uniform vec2 pixel;
uniform vec3 eye;
uniform float clock, beat, lyricAngle, drift, setId;
void main() {
    vec2 p=world.xz;
    float dist=length(world-eye);
    vec3 ray=normalize(world-eye);
    float grazing=1.-abs(ray.y);
    vec2 uv=gl_FragCoord.xy*pixel;
    vec3 grit=texture2D(noiseMap,p*.31).rgb-.5;
    vec3 wet=texture2D(noiseMap,p*.006).rgb;
    float damp=smoothstep(.21,.76,wet.r+.19*grit.b);
    vec2 streak=texture2D(noiseMap,p*.058).rg-.5;
    vec2 ripple=texture2D(noiseMap,p*.18+vec2(.0,clock*.047)).gb-.5;
    // Small ring waves open and fade around each raindrop.
    vec2 cell=p*1.73;
    vec3 rnd=texture2D(noiseMap,(floor(cell)+.5)/256.).rgb;
    float r=length(fract(cell)-.25-rnd.xy*.5);
    float age=fract(clock*1.34+rnd.b);
    float ring=(1.-smoothstep(.0,.03,abs(r-age*.28)))*(1.-age)*step(.57,rnd.r);
    vec2 distortion=(streak*.56+grit.rg+ripple*.27+ring*.55)*vec2(.018,.051);
    vec2 sampleAt=uv+distortion*(1.18-.7*damp)*min(1.25,28./max(dist,1.));
    vec3 refl=texture2D(reflected,sampleAt).rgb;
    refl+=texture2D(reflected,sampleAt+vec2(.0,.006)).rgb*.46;
    refl+=texture2D(reflected,sampleAt-vec2(.0,.006)).rgb*.46;
    refl*=.52;
    if(setId>.5) {
        if(setId==4. && (p.y< -12.1 || abs(p.x)>13.)) discard;
        vec2 tile=fract(p*1.28);
        float edge=min(min(tile.x,tile.y),min(1.-tile.x,1.-tile.y));
        vec3 floorColor=mix(vec3(.037,.045,.072),vec3(.113,.148,.192),smoothstep(.0,.017,edge));
        float gloss=setId==2.?.31:.5;
        vec3 ground=floorColor+refl*(gloss+.29*grazing+.12*damp);
        gl_FragColor=vec4(ground*(.94+.23*grit.b),1.);
        return;
    }
    vec3 color=vec3(.027,.042,.068)+(.31+.36*damp+.21*grazing)*refl;
    // Pools of sodium and LED spill under the signs.
    vec2 lights=abs(p);
    float corner=length(lights-vec2(8.));
    vec3 neon=p.x*p.y>0.?vec3(.96,.176,.072):vec3(.06,.68,.94);
    color+=neon*.23*exp(-.17*corner);
    color+=vec3(.021,.044,.074)*exp(-.043*abs(p.x+p.y));
    vec2 marking=clamp(p,-31.97,31.97);
    vec3 stripe=texture2D(pavement,vec2(.5)+vec2(1.,-1.)*marking/64.).rgb;
    color+=stripe*(.24+.2*damp+.045*refl);
    color*=.84+.24*wet.g+.36*grit.b;
    color+=ring*vec3(.12,.19,.25);
    float s=sin(lyricAngle),c=cos(lyricAngle);
    vec2 word=mat2(c,s,-s,c)*p;
    word.x+=drift;
    vec2 tile=vec2(.5)+word*vec2(1./16.,-1./3.8);
    if(max(abs(tile.x-.5),abs(tile.y-.5))<.5) {
        vec3 letter=texture2D(lettering,tile+distortion*.07).rgb;
        color+=letter*vec3(.36,.71,.87)*(.71+.11*beat+grit.g*.43);
    }
    gl_FragColor=vec4(mix(color,vec3(.054,.164,.258),smoothstep(42.,122.,dist)),1.);
}`;

const screenVertex=`
attribute vec2 position;
varying vec2 uv;
void main() {uv=position*.5+.5; gl_Position=vec4(position,0.,1.);}`;

const extractFragment=`
precision mediump float;
uniform sampler2D image;
uniform vec2 pixel;
varying vec2 uv;
void main() {
    vec2 h=pixel*1.12;
    vec3 c=(texture2D(image,uv+h).rgb+texture2D(image,uv-h).rgb+
        texture2D(image,uv+vec2(h.x,-h.y)).rgb+texture2D(image,uv+vec2(-h.x,h.y)).rgb)*.25;
    float bright=max(c.r,max(c.g,c.b));
    gl_FragColor=vec4(c*smoothstep(.35,.91,bright),1.);
}`;

const blurFragment=`
precision mediump float;
uniform sampler2D image;
uniform vec2 delta;
varying vec2 uv;
void main() {
    vec3 c=texture2D(image,uv).rgb*.228;
    c+=(texture2D(image,uv+delta*1.385).rgb+texture2D(image,uv-delta*1.385).rgb)*.316;
    c+=(texture2D(image,uv+delta*3.23).rgb+texture2D(image,uv-delta*3.23).rgb)*.07;
    gl_FragColor=vec4(c,1.);
}`;

const printFragment=`
precision highp float;
varying vec2 uv;
uniform sampler2D image, bloom, noiseMap, subtitle, credit;
uniform vec4 subtitleRect, creditRect;
uniform vec2 pixel;
uniform float clock, beat, rain, subtitleOpacity, pan;
vec3 overlay(vec3 c, sampler2D tex,vec4 rect,float opacity) {
    vec2 label=(uv-rect.xy)/rect.zw;
    if(min(label.x,label.y)>=0. && max(label.x,label.y)<=1.) {
        vec4 type=texture2D(tex,label);
        c=mix(c,type.rgb,type.a*opacity);
    }
    return c;
}
void main() {
    vec2 d=uv-.5;
    float vignette=dot(d,d);
    vec3 c=texture2D(image,uv).rgb;
    if(pan>.001) {
        vec2 shift=vec2(.042,.004)*pan*pan;
        c=(c+texture2D(image,uv-shift).rgb+texture2D(image,uv+shift).rgb+
            texture2D(image,uv-shift*1.94).rgb+texture2D(image,uv+shift*1.94).rgb)*.2;
        c=mix(c,texture2D(bloom,uv).rgb,.44*pan);
    }
    vec3 glow=texture2D(bloom,uv).rgb;
    vec3 flare=texture2D(bloom,uv+vec2(.031,0.)).rgb+texture2D(bloom,uv-vec2(.031,0.)).rgb;
    c+=glow*(.52+.14*beat)+flare*.072;
    // Long, fine drops in the plane of the lens, illuminated by the street.
    vec2 screen=uv/pixel;
    vec2 fall=vec2(screen.x+screen.y*.14,screen.y+clock*712.)/256.;
    float drops=texture2D(noiseMap,fall*vec2(.74,.036)).r;
    float fine=texture2D(noiseMap,fall*vec2(.35,.019)+clock*.027).g;
    c+=rain*(smoothstep(.832,1.,drops)*.18+smoothstep(.88,1.,fine)*.16)*(.54+glow*1.54);
    // A soft shoulder preserves lettering, window frames and colour in highlights.
    c=max(vec3(.0),(c-.05)*vec3(1.11,1.08,1.04)+vec3(.014,.019,.036));
    vec3 high=max(c-.64,vec3(0.));
    c=min(c,vec3(.64))+.39*(1.-exp(-high*2.7));
    c*=1.-vignette*.77;
    c=mix(c,vec3(.006,.011,.036),.33*pow(1.-uv.y,5.));
    float grain=texture2D(noiseMap,screen/256.+fract(clock*vec2(13.71,7.53))).r;
    c+=(grain-.5)*.043;
    c=overlay(c,subtitle,subtitleRect,subtitleOpacity);
    c=overlay(c,credit,creditRect,1.);
    gl_FragColor=vec4(clamp(c,0.,1.),1.);
}`;

function paintTrack(cover,credit,track) {
    paintCover(cover,track);
    const g=credit.image.getContext('2d');
    g.clearRect(0,0,512,128);
    const shade=g.createLinearGradient(0,0,512,0);
    shade.addColorStop(0,'#03081b00');shade.addColorStop(.07,'#03081b77');
    shade.addColorStop(.58,'#03081b66');shade.addColorStop(1,'#03081b00');
    g.fillStyle=shade;g.fillRect(0,8,512,112);
    g.shadowColor='#030715';g.shadowBlur=14;g.shadowOffsetY=3;
    g.drawImage(cover.image,12,16,96,96);
    g.textBaseline='middle';
    g.font='700 31px system-ui, sans-serif';g.fillStyle='white';
    g.fillText(track.title||'Furumi',132,43,360);
    g.font='500 26px system-ui, sans-serif';g.fillStyle='#cedce9';
    g.fillText(track.artist||track.release||'',132,84,360);
    credit.needsUpdate=true;
}

// The same broadcast feeds every LED wall and its reflection. Repaint the
// typesetting only when the line or the cover changes. The GPU runs the wipe.
function broadcast(tex,cover,track,line) {
    const g=tex.image.getContext('2d');
    const hue=track.palette.hue;
    const accent=hsl(hue,.9,.72);
    g.fillStyle='#081128';g.fillRect(0,0,1024,512);
    g.globalAlpha=.32;g.drawImage(cover.image,0,-245,1024,1024);g.globalAlpha=1;
    const fade=g.createLinearGradient(0,0,980,110);
    fade.addColorStop(0,hsl(hue,.85,.41,.8));
    fade.addColorStop(.63,'rgba(6,10,26,.76)');
    g.fillStyle=fade;g.fillRect(0,0,1024,512);
    g.drawImage(cover.image,34,60,388,388);
    g.fillStyle=accent;g.fillRect(460,60,138,39);
    g.textBaseline='middle';g.font='900 22px Arial';g.fillStyle='#07122b';
    g.fillText('ON AIR',486,81);
    g.fillStyle=accent;g.font='bold 22px monospace';
    g.fillText('F U R U M I    F M',658,82,317);
    g.fillStyle='#fff4dc';g.font='900 72px system-ui, sans-serif';
    g.fillText((track.artist||track.release||'Furumi').toUpperCase(),455,165,534);
    g.fillStyle=accent;g.font='600 37px system-ui, sans-serif';
    g.fillText(track.title||'',459,233,530);
    g.fillRect(460,275,525,3);
    const copy=line||track.release||track.title||'';
    let size=49,lines;
    do {
        g.font='700 '+size+'px system-ui,sans-serif';
        lines=wrapCaption(g,copy,518);
        if(lines.length*size*1.22<=163 || size<=14) break;
        size-=2;
    } while(true);
    g.fillStyle='white';
    lines.forEach((s,i)=>g.fillText(s,460,364+(i-(lines.length-1)*.5)*size*1.2,527));
    tex.needsUpdate=true;
}

function paintLine(subtitle,lettering,text,title,width,height) {
    const g=subtitle.image.getContext('2d');
    g.setTransform(1024/width,0,0,256/height,0,0);
    g.clearRect(0,0,width,height);
    g.textBaseline='middle';g.textAlign='center';g.fillStyle='#fffbec';
    let size=Math.min(30,Math.max(21,width*.038)),lines;
    do {
        g.font='600 '+size+'px system-ui, sans-serif';
        lines=wrapCaption(g,text,width-32);
        if(lines.length*size*1.26<height-10 || size<=12) break;
        size-=1;
    } while(true);
    g.shadowBlur=13;g.shadowColor='#000514';g.shadowOffsetY=2;
    g.strokeStyle='rgba(6,10,24,.85)';g.lineJoin='round';g.lineWidth=2.6;
    for(let i=0;i<lines.length;i++) {
        const y=height*.5+(i-(lines.length-1)*.5)*size*1.26;
        g.strokeText(lines[i],width/2,y,width-29);g.fillText(lines[i],width/2,y,width-29);
    }
    subtitle.needsUpdate=true;
    const a=lettering.image.getContext('2d');
    a.fillStyle='#000';a.fillRect(0,0,1024,256);
    a.fillStyle='#fff';a.textAlign='center';a.textBaseline='middle';
    a.font='900 128px "Arial Black", Arial, sans-serif';
    a.shadowColor='#a9fbff';a.shadowBlur=6;
    a.fillText((text||title).toUpperCase(),512,134,954);
    lettering.needsUpdate=true;
}

FurumiViz.register({
    id:'cinema', name:{en:'Cinema',ru:'Cinema'},
    create({canvas}) {
        const renderer=new OGL.Renderer({canvas,powerPreference:'low-power'});
        canvas.style.removeProperty('width');canvas.style.removeProperty('height');
        const gl=renderer.gl;
        if(!renderer.createVertexArray || !renderer.vertexAttribDivisor) throw Error('WebGL instancing unavailable');
        const atlas=texture(gl,2048,2048), pavement=texture(gl,2048,2048), noise=texture(gl,256,256,true);
        const cover=texture(gl,256,256), lettering=texture(gl,1024,256), subtitle=texture(gl,1024,256), credit=texture(gl,512,128);
        paintCity(atlas); paintStreet(pavement,noise);
        const broadcastMap=texture(gl,1024,512);
        const city=buildCity(gl);
        const sets=[city,makeSet(gl,alley),makeSet(gl,station),makeSet(gl,recordShop),makeSet(gl,rooftop)];
        let current=city;
        const screen=new OGL.Geometry(gl,{position:{size:2,data:new Float32Array([-1,-1,3,-1,-1,3])}});
        const scene=new RenderSurface(renderer,true), mirror=new RenderSurface(renderer,true);
        const bloom=new RenderSurface(renderer,false), temp=new RenderSurface(renderer,false);
        const vector=n=>({value:new Float32Array(n)});
        const u={
            eye:vector(3),view:vector(9),lens:vector(2),pixel:vector(2),delta:vector(2),spectrum:vector(3),
            subtitleRect:vector(4),creditRect:vector(4),subtitleOpacity:{value:1},
            mirror:{value:1},beat:{value:0},clock:{value:0},phase:{value:0},rain:{value:1},
            setId:{value:0},sceneTime:{value:0},broadcastMap:{value:broadcastMap},progress:{value:0},pan:{value:0},
            lyricAngle:{value:0},drift:{value:0},atlas:{value:atlas},cover:{value:cover},
            pavement:{value:pavement},noiseMap:{value:noise},lettering:{value:lettering},
            reflected:{value:mirror.color},image:{value:scene.color},bloom:{value:bloom.color},
            subtitle:{value:subtitle},credit:{value:credit}
        };
        const actorVertex='#define ACTOR\n'+worldVertex;
        function pass(fragment,vertex=screenVertex,uniforms=u,blend=false) {
            const depth=vertex!==screenVertex;
            const program=new OGL.Program(gl,{vertex,fragment,uniforms,cullFace:null,depthTest:depth,depthWrite:depth&&!blend});
            if(!program.attributeLocations) throw Error('Cinema shader unavailable');
            if(blend) program.setBlendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
            return {program};
        }
        const architecture=pass(worldFragment,worldVertex), actors=pass(worldFragment,actorVertex);
        const road=pass(roadFragment,worldVertex), spill=pass(lightFragment,actorVertex,u,true);
        const lamps=pass(lightFragment,worldVertex,u,true);
        const extract=pass(extractFragment), blur=pass(blurFragment,screenVertex,{image:{value:bloom.color},delta:u.delta});
        const print=pass(printFragment);
        let width,height,aspect,seed,previous=-1,lastText=null,shot='',dirty=true,reduced=false;
        let lowerCaption=0,upperCaption=0;

        function cityPass(target,reflection) {
            target.bind();
            renderer.setDepthMask(true);
            gl.clearColor(.083,.175,.28,1);
            gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
            u.mirror.value=reflection?-1:1;
            architecture.program.use();
            current.blocks.draw(architecture);
            if(current===city) {
                actors.program.use();
                for(const group of city.opaque) if(group.mesh.instancedCount) group.mesh.draw(actors);
            }
        }
        function fullscreen(target,draw) {
            if(target) target.bind();
            else { renderer.bindFramebuffer();renderer.setViewport(canvas.width,canvas.height); }
            draw.program.use();
            screen.draw(draw);
        }
        return {
            gl,
            resize(w,h,dpr,f) {
                aspect=w/h;
                const x=canvas.width,y=canvas.height;
                u.pixel.value[0]=1/x;u.pixel.value[1]=1/y;
                scene.resize(x,y);
                const scale=f.quality<.65?.3:.5;
                mirror.resize(Math.max(1,Math.ceil(x*scale)),Math.max(1,Math.ceil(y*scale)));
                bloom.resize(Math.ceil(x/4),Math.ceil(y/4));
                temp.resize(bloom.w,bloom.h);
                width=Math.max(1,Math.min(w*.922,800));
                const space=Math.max(1,f.stage.bottom-f.stage.top);
                height=Math.max(1,Math.min(126,space*.43));
                const bottom=1-f.stage.bottom/h;
                const creditWidth=Math.min(220,w*.55,space*.79);
                u.creditRect.value.set([Math.min(26,w*.039)/w,bottom,creditWidth/w,creditWidth*.25/h]);
                lowerCaption=bottom+creditWidth*.145/h;
                upperCaption=1-(f.stage.top+height*.84)/h;
                u.subtitleRect.value.set([.5-width/(2*w),lowerCaption,width/w,height/h]);
                lastText=null;dirty=true;
            },
            onTrack(f) {
                seed=hash(f.track.key||f.track.title);
                paintTrack(cover,credit,f.track);
                lastText=null; dirty=true;
            },
            frame(ctx,f) {
                const pb=f.playback,text=f.lyrics.line?.text||'';
                if(reduced!==f.reduced) { reduced=f.reduced;dirty=true; }
                if(!dirty && lastText===text && (reduced || (!pb.playing && previous===pb.position))) return;
                if(lastText!==text) {
                    paintLine(subtitle,lettering,text,f.track.title||f.track.artist||'Furumi',width,height);
                    broadcast(broadcastMap,cover,f.track,text);
                    lastText=text;
                }
                previous=pb.position;dirty=false;
                const time=reduced?0:pb.position;
                const pulse=pb.playing&&!reduced ? f.audio.pulse*.67+f.audio.bass*.33 : 0;
                u.clock.value=time; u.phase.value=cycle(time+offset); u.beat.value=pulse;
                u.progress.value=pb.progress;
                u.spectrum.value[0]=reduced?.2:f.audio.bass;
                u.spectrum.value[1]=reduced?.2:f.audio.mid;
                u.spectrum.value[2]=reduced?.2:f.audio.treble;
                const set=locationAt(u,time,seed);
                current=sets[set];
                u.subtitleRect.value[1]=set===ROOF && aspect>1 ? upperCaption : lowerCaption;
                u.rain.value=reduced || set===SHOP ? 0 : set===PLATFORM?.17:.85+.25*f.audio.treble;
                u.subtitleOpacity.value=reduced?1:.75+.25*smoothstep(0,.15,pb.position-f.lyrics.start);
                if(current===city) animate(city,time,seed);
                shot=camera(u,time,aspect,seed,pulse);
                u.lyricAngle.value=Math.atan2(-u.view.value[6],u.view.value[0]);
                u.drift.value=reduced?0:1.75*Math.sin(time*.49);
                cityPass(mirror,true);
                cityPass(scene,false);
                road.program.use(); city.road.draw(road);
                if(current===city) {
                    spill.program.use();
                    if(city.lights.mesh.instancedCount) city.lights.mesh.draw(spill);
                    city.feet.mesh.draw(spill);
                }
                lamps.program.use();current.glow.draw(lamps);
                fullscreen(bloom,extract);
                u.delta.value[0]=1.74/bloom.w; u.delta.value[1]=0;
                blur.program.uniforms.image.value=bloom.color;
                fullscreen(temp,blur);
                u.delta.value[0]=0;u.delta.value[1]=1.16/bloom.h;
                blur.program.uniforms.image.value=temp.color;
                fullscreen(bloom,blur);
                fullscreen(null,print);
            },
            stats() {return 'Cinema '+shot+' '+canvas.width+'×'+canvas.height;},
            dispose() {
                for(const set of sets) { set.blocks.remove();set.glow.remove(); }
                for(const group of city.animated) group.mesh.remove();
                city.road.remove();screen.remove();
                for(const target of [scene,mirror,bloom,temp]) target.dispose();
                for(const tex of [atlas,pavement,noise,cover,lettering,subtitle,credit,broadcastMap]) gl.deleteTexture(tex.texture);
                for(const {program} of [architecture,actors,road,spill,lamps,extract,blur,print]) {
                    gl.deleteShader(program.vertexShader);gl.deleteShader(program.fragmentShader);program.remove();
                }
                gl.getExtension('WEBGL_lose_context')?.loseContext();
            }
        };
    }
});
})();
