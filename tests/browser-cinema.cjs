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
        runner.setScene('cinema');
        const {ctx:gl,scene,f} = runner;
        const pixels = new Uint8Array(canvas.width*canvas.height*4);
        let draws = 0, maxDraws = 0;
        for(const [object,name] of [[gl,'drawElements'],[gl,'drawArrays'],[gl.renderer,'drawElementsInstanced']]) {
            const draw=object[name].bind(object);
            object[name]=(...args)=>{ draws++; draw(...args); };
        }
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
        const pictures = new Set(), shots = new Set();
        frame(0);
        const first=signature();
        for (const time of [2,9,15,20,26,32,38,43,46,49,54,65,71,77]) {
            frame(time);
            pictures.add(signature());
            shots.add(scene.stats().split(' ')[1]);
        }
        frame(0);
        const repeat = signature();
        frame(0);
        const pausedDraws = draws;
        source.playing=true;
        frame(1);
        const running = signature();
        f.reduced=true;
        frame(1.1); frame(1.25);
        const reducedDraws = draws;
        f.reduced=false;
        source.track={key:'other',title:'No cover'};
        source.lyrics=null;
        frame(0);
        const after=signature();
        const isGL2=gl.renderer.isWebgl2;
        runner.destroy();
        return {isGL2,first,repeat,running,after,pausedDraws,reducedDraws,
            maxDraws,shots:[...shots],pictures:pictures.size};
    },webgl1);
}

(async () => {
    const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {})});
    try {
        for (const webgl1 of [false,true]) {
            const page=await browser.newPage({viewport:webgl1?{width:218,height:410}:{width:480,height:270}});
            page.on('console',message=>{if (/WebGL|shader|uniform/i.test(message.text())) console.log(message.text());});
            await page.route('http://cinema.test/',request=>request.fulfill({contentType:'text/html',
                body:'<style>body{margin:0}canvas{width:100vw;height:100vh}</style><canvas></canvas>'}));
            await page.goto('http://cinema.test/');
            for (const file of ['templates/player/viz/engine.js','src/player/vendor/ogl-1.0.11.min.js','templates/player/viz/cinema.js']) {
                await page.addScriptTag({path:path.resolve(__dirname,'..',file)});
            }
            const result = await run(page,webgl1);
            assert.equal(result.isGL2,!webgl1);
            assert.deepEqual(result.shots,['Crane','Taxi','Vending','Alley','Scramble','Platform','Express',
                'Tracking','Viaduct','Vinyl','Records','Rooftop','Pavement','Boom']);
            assert.equal(result.pictures,14);
            assert.equal(result.repeat,result.first,'seeking back restores the camera and traffic');
            assert.notEqual(result.first,result.running);
            assert.notEqual(result.first,result.after);
            assert.ok(result.maxDraws>0 && result.maxDraws<=18,'bounded geometry and post-processing passes');
            assert.equal(result.pausedDraws,0);
            assert.equal(result.reducedDraws,0);
            console.log('Cinema WebGL '+(webgl1?1:2)+' passed both shot sequences, seeks, pause and track change');
            await page.close();
        }
    } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
