const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function exercise(page) {
    return page.evaluate(async () => {
        const canvas = document.querySelector('canvas');
        const controls = Object.fromEntries(['header','footer','menu'].map(id => [id,document.getElementById(id)]));
        const runner = FurumiViz.mount(canvas, new Audio(), () => ({}), controls);
        const {f, ctx} = runner;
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
        runner.scene.onTrack(f);

        const drawImage = ctx.drawImage.bind(ctx), fillText = ctx.fillText.bind(ctx);
        let counts = new Map(), duplicates = 0, coverTime = 0;
        function count(name) {
            counts.set(name,(counts.get(name) || 0) + 1);
            if (counts.get(name) > 1) duplicates++;
        }
        ctx.drawImage = (source,...args) => {
            count(source === art ? 'cover' : 'spectrogram');
            drawImage(source,...args);
        };
        ctx.fillText = (text,...args) => {
            // A wrapped display title can contain the same word as its metadata label.
            if (ctx.font.includes('monospace') && ['TRACK','ARTIST','RELEASE'].includes(text)) count(text);
            fillText(text,...args);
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
            runner.scene.frame(ctx,f);
            if (counts.has('cover') && i>=8) coverTime+=f.dt;
        }
        runner.destroy();
        return {duplicates,coverTime,fits,avoidsMenu};
    });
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
            const result=await exercise(page);
            assert.equal(result.duplicates,0,'only one active instance of each widget');
            assert.ok(result.coverTime>=60,'cover visible for at least half the sequence');
            assert.ok(result.fits && result.avoidsMenu,'layout tracks the controls and open menu');
            console.log(`${viewport.width}×${viewport.height}: ${result.coverTime}s of cover in 120s, no duplicate draws`);
            await page.close();
        }
    } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
