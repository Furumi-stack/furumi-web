// Run with PLAYWRIGHT_MODULE and CHROME_PATH as for browser-typeset.cjs.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function run(page, webgl1) {
    return page.evaluate(webgl1 => {
        const canvas = document.querySelector('canvas');
        if (webgl1) {
            const context = canvas.getContext.bind(canvas);
            canvas.getContext = (type, options) => type==='webgl2' ? null : context(type, options);
        }
        const source = {
            track:{key:'b3:'+'0'.repeat(64), title:'Orbit', artist:'Furumi'},
            lyrics:[{ms:500, text:'В городе ночь'}], remote:true,
            duration:240, position:0, playing:false,
        };
        const runner = FurumiViz.mount(canvas,null,()=>source);
        runner.setScene('maze');
        const {ctx:gl,scene,f} = runner;
        const pixels = new Uint8Array(canvas.width*canvas.height*4);
        const draw = gl.drawElements.bind(gl);
        let draws = 0, maxDraws = 0;
        gl.drawElements = (...args) => { draws++; draw(...args); };
        function frame(time) {
            source.position = time;
            runner.gather(1/60);
            draws = 0;
            scene.frame(gl,f);
            f.n++;
            maxDraws = Math.max(maxDraws,draws);
            const error=gl.getError();
            if (error!==gl.NO_ERROR) throw Error('GL error '+error+' at ' + time);
        }
        function signature() {
            gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
            let sum=0;
            for (let i=0; i<pixels.length; i+=68) sum=Math.imul(sum,31)+pixels[i]|0;
            return sum;
        }
        const pictures = new Set(), zones = new Set();
        frame(0);
        const first=signature();
        const worldDuration=20/2.6;
        for (let i=0; i<8; i++) {
            frame(i*worldDuration+.78);
            pictures.add(signature());
            zones.add(scene.stats().split(' ')[1]);
            frame((i+1)*worldDuration-.18); // Near the exit, with a second world visible.
            if (draws!==2) throw Error('Missing exit passage at turn '+i);
        }
        frame(0);
        const repeat = signature();
        frame(0);
        const pausedDraws = draws;
        source.playing=true;
        for (let i=1; i<=60; i++) frame(i/60);
        const running = signature();
        f.reduced=true;
        frame(1.1); frame(1.25);
        const reducedDraws = draws;
        f.reduced=false;
        source.track={key:'other',title:'New world'};
        source.lyrics=null;
        frame(0);
        const gate = signature();
        for (let i=1; i<=85; i++) frame(i/60);
        const after=signature();
        const isGL2=gl.renderer.isWebgl2;
        runner.destroy();
        return {isGL2,first,repeat,running,gate,after,pausedDraws,reducedDraws,
            maxDraws,worlds:zones.size,pictures:pictures.size};
    },webgl1);
}

(async () => {
    const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {})});
    try {
        for (const webgl1 of [false,true]) {
            const page=await browser.newPage({viewport:webgl1?{width:218,height:410}:{width:480,height:270}});
            page.on('console',message=>{if (/WebGL|shader|uniform/i.test(message.text())) console.log(message.text());});
            await page.route('http://maze.test/',request=>request.fulfill({contentType:'text/html',
                body:'<style>body{margin:0}canvas{width:100vw;height:100vh}</style><canvas></canvas>'}));
            await page.goto('http://maze.test/');
            for (const file of ['templates/player/viz/engine.js','src/player/vendor/ogl-1.0.11.min.js','templates/player/viz/maze.js']) {
                await page.addScriptTag({path:path.resolve(__dirname,'..',file)});
            }
            const result = await run(page,webgl1);
            assert.equal(result.isGL2,!webgl1);
            assert.equal(result.worlds,8);
            assert.equal(result.pictures,8);
            assert.equal(result.repeat,result.first,'seeking back rebuilds the same route');
            assert.notEqual(result.first,result.running);
            assert.notEqual(result.gate,result.after);
            assert.equal(result.maxDraws,2);
            assert.equal(result.pausedDraws,0);
            assert.equal(result.reducedDraws,0);
            console.log('Maze WebGL '+(webgl1?1:2)+' passed all eight zones, seeks, pause and transition');
            await page.close();
        }
    } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
