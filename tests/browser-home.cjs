// Use the rendered player fixture from renders_podcast_navigation_and_views.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const html = readFileSync('target/podcast-player-fixture.html', 'utf8');
const tracks = Array.from({length:9}, (_, i) => ({
    id:i+1, title:['Falling Into Place','Slow Dancing in the Dark','Last Train','Space Song','Wildflower','Cherry Waves','Over and Over','Night Shift','Silver'][i],
    artists:[{id:i+1,name:'Artist ' + (i+1)}], duration_seconds:231,
    release_id:i+1, release_title:'Album ' + (i+1), stream_url:'/audio/' + i,
}));
const data = {recent:tracks.slice(0,4), suggestions:tracks.slice(4), personalized:true};

async function check(browser, width) {
    const page = await browser.newPage({viewport:{width,height:900}});
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let resolveHome;
    let pending = new Promise(resolve => { resolveHome = resolve; });
    async function respond(response) {
        const route = await pending;
        pending = new Promise(resolve => { resolveHome = resolve; });
        await route.fulfill(response);
    }
    let artists = 0;
    await page.route('**/*', route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/') return route.fulfill({contentType:'text/html', body:html});
        if (path === '/api/player/home') { resolveHome(route); return; }
        if (path === '/api/player/artists') {
            artists++;
            return route.fulfill({json:{items:[],total:0,has_more:false}});
        }
        if (path === '/api/player/me') return route.fulfill({json:{id:1,name:'Listener'}});
        return route.fulfill({json:[]});
    });
    await page.goto('http://home.test/', {waitUntil:'domcontentloaded'});
    const home = page.locator('.music-home');
    const first = home.locator('.home-recent .home-track').first();
    await home.locator('.home-loading').waitFor();
    assert.equal(artists, 0);
    assert.equal(await home.getByRole('status').count(), 1);
    await respond({json:data});
    await first.waitFor();
    assert.equal(await home.locator('.home-track').count(), 9);
    assert.equal(await home.locator('.collection-tabs [aria-current]').innerText(), 'For you');
    assert.ok(await home.evaluate(el => el.scrollWidth <= el.clientWidth));
    if (process.env.HOME_SCREENSHOTS) await page.screenshot({path:'target/home-' + width + '.png',animations:'disabled'});
    await page.evaluate(() => { Alpine.store('player')._playLocal = () => {}; });
    const cover = await first.locator('.home-cover').boundingBox();
    await page.mouse.click(cover.x + cover.width / 2, cover.y + cover.height / 2);
    assert.deepEqual(await page.evaluate(() => Alpine.store('queue').tracks.map(t=>t.id)),[1,2,3,4]);
    await first.locator('.track-more-btn').click();
    await page.locator('#track-action-menu').waitFor();
    await page.keyboard.press('Escape');
    await first.locator('.home-play').press('Space');
    assert.equal(await page.evaluate(() => Alpine.store('queue').currentIndex),0);
    const play = home.getByRole('button',{name:'Play · Cherry Waves'});
    await play.click();
    assert.deepEqual(await page.evaluate(() => {
        const q=Alpine.store('queue');
        return [q.currentIndex, q.tracks.map(t=>t.id)];
    }), [1,[5,6,7,8,9]]);
    await home.getByRole('link',{name:'All music'}).click();
    await page.locator('.collection-tabs a[href="#artists"][aria-current]').waitFor();
    assert.equal(artists,1);
    await page.goBack();
    await first.waitFor();
    await respond({status:503});
    await home.getByRole('alert').waitFor();
    assert.ok(await first.isVisible());
    await home.getByText('Retry').click();
    await respond({json:{...data,recent:[],personalized:false}});
    await home.getByText('Recently added').waitFor();
    assert.equal(await home.locator('.home-recent .home-track').count(),0);
    await page.evaluate(() => { Alpine.store('library').loadHome(); });
    await respond({json:{recent:[], suggestions:[], personalized:false}});
    await home.locator('.empty-state').waitFor();
    await page.evaluate(() => {
        Alpine.store('offline').active = true;
        document.documentElement.classList.add('offline-active');
        Alpine.store('library')._navigateFromHash({fromHash:true});
    });
    await page.locator('.collection-tabs a[href="#artists"][aria-current]').waitFor();
    assert.equal(await page.locator('.collection-tabs [href="#home"]:visible').count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
}

(async () => {
    const browser = await chromium.launch({executablePath:process.env.CHROME_PATH});
    try {
        for (const width of [1440,390,320]) await check(browser,width);
        console.log('Home navigation, playback, loading, refresh and fallback passed.');
    } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
