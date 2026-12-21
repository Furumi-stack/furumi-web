const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function checkAnalysisCadence(page) {
    const stats = await page.evaluate(() => {
        const tap = new FurumiViz.AudioTap(null);
        let reads = 0;
        const synthesize = tap.synthesize.bind(tap);
        tap.synthesize = (...args) => { reads++; synthesize(...args); };
        for (let frame = 0; frame < 600; frame++) tap.update(1 / 60, true);
        const {histCount,histHead,hist,phase} = tap.audio;
        const before = histCount;
        tap.update(1 / 120, true);
        return {reads,before,after:tap.audio.histCount,phaseMoved:tap.audio.phase !== phase,
            wrapped:histHead === histCount % FurumiViz.util.HIST, populated:hist.every(value => value > 0)};
    });
    assert.ok(stats.reads >= 300 && stats.reads <= 301 && stats.after === stats.before);
    assert.ok(stats.phaseMoved && stats.wrapped && stats.populated,'animations advance between samples and history survives wrapping');
}

async function exercise(page, handoff) {
    return page.evaluate(async handoff => {
        const canvas = document.querySelector('canvas');
        const controls = Object.fromEntries(['header','footer','menu'].map(id => [id,document.getElementById(id)]));
        const runner = FurumiViz.mount(canvas, new Audio(), () => ({}), controls);
        const {f} = runner;
        const art = new Image();
        art.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="magenta"/></svg>';
        await art.decode();
        let seed = 42;
        f.rand = () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296);
        Object.assign(f.track, {key:'track', title:'Example title', artist:'Example artist', release:'Example release'});
        Object.assign(f.playback, {playing:true, duration:160});
        f.lyrics.has = true;
        f.dt = .25;
        runner.setScene('typeset');
        const {ctx} = runner;
        runner.scene.onTrack(f);

        const audio = f.audio;
        const remoteAudio = new Proxy(audio, {get(target,key) {
            if (['bands','peaks','wave','hist','spectrum'].includes(key)) throw Error('Read local audio buffer on controller: '+key);
            return target[key];
        }});
        const drawImage = ctx.drawImage.bind(ctx), fillText = ctx.fillText.bind(ctx);
        const strokeText = ctx.strokeText.bind(ctx);
        const clockSizes=new Set();
        let expectedTime='', timeDrawn=false, missingClock=0;
        let counts = new Map(), duplicates = 0, coverTime = 0, pausedLineVisible = false;
        function count(name) {
            counts.set(name,(counts.get(name) || 0) + 1);
            if (counts.get(name) > 1) duplicates++;
        }
        ctx.drawImage = (source,...args) => {
            if (source === art) count('cover');
            else if (source.height === FurumiViz.util.NB && source.width === FurumiViz.util.HIST * 2) count('spectrogram');
            drawImage(source,...args);
        };
        ctx.fillText = (text,...args) => {
            if (text===expectedTime && ctx.textAlign==='left') {
                timeDrawn=true;
                clockSizes.add(Math.round(ctx.getTransform().a * 64));
            }
            if (text==='Ψ') pausedLineVisible = true;
            // A wrapped display title can contain the same word as its metadata label.
            if (ctx.font.includes('monospace') && ['TRACK','ARTIST','RELEASE'].includes(text)) count(text);
            fillText(text,...args);
        };
        ctx.strokeText = (text,...args) => {
            if (text==='Ψ') pausedLineVisible = true;
            strokeText(text,...args);
        };
        let fits = true, avoidsMenu = false;
        for (let i=0; i<480; i++) {
            if (i===8) { f.track.art=art; runner.scene.onTrack(f); }
            if (i===200) canvas.style.height = '70vh';
            if (i===220) controls.menu.hidden = false;
            if (i===240) controls.menu.hidden = true;
            if ([200,220,240].includes(i)) runner.sizeNow(false);
            const {top,bottom,menu} = f.stage;
            fits &&= top >= controls.header.offsetHeight && bottom <= f.h-controls.footer.offsetHeight;
            if (i===220) {
                const box=controls.menu.getBoundingClientRect();
                avoidsMenu=menu && menu.x<=box.left && menu.y<=box.top && menu.x+menu.w>=box.right && menu.y+menu.h>=box.bottom;
            }
            counts.clear();
            f.n=i; f.t=i*f.dt; f.playback.position=f.t; f.audio.beatIndex=Math.floor(f.t*2);
            f.lyrics.index=Math.floor(i/7); f.lyrics.end=(f.lyrics.index+1)*7*f.dt;
            // Alternating long words and short lines exercises failed fits and pooled tile reuse.
            f.lyrics.line={text:f.lyrics.index%2 ? 'Короткая строка' : 'Supercalifragilisticexpialidocious '.repeat(5)};
            if (handoff && i>=20 && i<440) {
                f.playback.remote=true; f.audio=remoteAudio;
                if (i>=260 && i<=360) {
                    f.playback.playing=false; f.playback.position=65;
                    f.lyrics.index=40; f.lyrics.line={text:'Ψ'}; f.lyrics.end=68;
                    if (i===360) pausedLineVisible=false; // Still drawn after 25 seconds on pause.
                } else f.playback.playing=true;
            } else { f.playback.remote=false; f.audio=audio; }
            const sec=Math.floor(f.playback.position);
            expectedTime=Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
            f.playback.progress=f.playback.position / f.playback.duration;
            timeDrawn=false;
            runner.scene.frame(ctx,f);
            if (!timeDrawn) missingClock++;
            if (counts.has('cover') && i>=8) coverTime+=f.dt;
        }
        runner.destroy();
        return {duplicates,coverTime,fits,avoidsMenu,pausedLineVisible,missingClock,clockSizes:clockSizes.size};
    }, handoff);
}

(async () => {
    const browser = await chromium.launch({headless:true,...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {})});
    try {
        for (const viewport of [{width:390,height:844},{width:844,height:390}]) {
            const page=await browser.newPage({viewport});
            await page.route('http://typeset.test/',route=>route.fulfill({contentType:'text/html',body:
                '<style>*{margin:0}canvas{width:100vw;height:100vh}header,footer,aside{position:absolute;height:74px}header{top:0}footer{bottom:0}aside{right:12px;top:66px;width:220px}</style>'+
                '<canvas></canvas><header id="header"></header><footer id="footer"></footer><aside id="menu" hidden></aside>'}));
            await page.goto('http://typeset.test/');
            for (const file of ['engine.js','typeset.js']) await page.addScriptTag({path:path.resolve(__dirname,'../templates/player/viz',file)});
            await checkAnalysisCadence(page);
            const result=await exercise(page,false);
            assert.equal(result.duplicates,0,'only one active instance of each widget');
            assert.ok(result.coverTime>=60,'cover visible for at least half the sequence');
            assert.ok(result.fits && result.avoidsMenu,'layout tracks the controls and open menu');
            assert.ok(result.missingClock===0 && result.clockSizes>=2,'clock remains visible through compact and display formats');
            console.log(`${viewport.width}×${viewport.height}: ${result.coverTime}s of cover in 120s, no duplicate draws`);
            const remote=await exercise(page,true);
            assert.ok(remote.pausedLineVisible,'paused lyric stays on the controller');
            assert.ok(remote.coverTime>=60 && remote.duplicates===0,'artwork survives handoff in both directions');
            assert.equal(remote.missingClock,0,'remote playback and pauses keep the clock');
            await page.close();
        }
    } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
