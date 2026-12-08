// Render with FURU_PODCAST_RENDER_FIXTURE=1 cargo test renders_podcast_navigation_and_views.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const html = readFileSync('target/podcast-player-fixture.html', 'utf8');
const alpine = readFileSync('target/podcast-alpine.min.js', 'utf8');
const artwork = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><rect width="640" height="640" fill="green"/></svg>';
const localCover = '/api/player/cover/10/medium';

async function setTrack(page, id, cover) {
    await page.evaluate(([id, cover]) => {
        Alpine.store('player').currentTrack = {
            id, title: 'Track ' + id, artists: [], featured_artists: [], cover_url: cover,
        };
    }, [id, cover]);
}

async function setup(browser, options) {
    const page = await browser.newPage({ ...options, reducedMotion: 'reduce' });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
        const { pathname, hostname } = new URL(route.request().url());
        if (hostname === 'artwork.test' && pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
        if (hostname === 'cdn.jsdelivr.net' && pathname.includes('alpine')) return route.fulfill({ contentType: 'application/javascript', body: alpine });
        if (route.request().resourceType() === 'image') return route.fulfill({ contentType: 'image/svg+xml', body: artwork });
        if (pathname.startsWith('/api/player/likes/toggle/')) return route.fulfill({json:{liked:true,track_ids:[1]}});
        if (pathname.startsWith('/api/player/similarity/')) return route.fulfill({json:{tracks:[],federation_tracks:[]}});
        if (pathname === '/api/player/artists') return route.fulfill({ json: { items: [], total: 0, has_more: false } });
        return route.fulfill({ json: [] });
    });
    await page.goto('http://artwork.test/');
    await page.waitForFunction(() => window.Alpine?.store('player'));
    await setTrack(page, 1, localCover);
    return { page, errors, cover: page.locator('button.player-cover'), preview: page.locator('dialog.artwork-viewer') };
}

async function viewer(browser,width) {
    const {page,errors,cover,preview}=await setup(browser,{viewport:{width,height:850},hasTouch:width<740});
    await page.evaluate(()=>{
        Object.assign(Alpine.store('player').currentTrack,{artists:[{id:1,name:'Artist'}],release_id:1,release_title:'Release',source_url:'https://example.test/recording'});
    });
    await cover.click();
    await preview.getByRole('heading',{name:'Track 1'}).waitFor();
    await preview.getByRole('link',{name:'Artist',exact:true}).waitFor();
    assert.equal(await preview.getByRole('link',{name:'example.test'}).getAttribute('href'),'https://example.test/recording');
    const image=preview.locator('img[src="/api/player/cover/10/large"]');
    const box=await image.boundingBox();
    assert.ok(box.width <= 104 && box.width >= 72, 'track details and actions fit beside compact artwork');
    await preview.getByRole('button',{name:'Album cover'}).click();
    assert.ok((await image.boundingBox()).width > 250, 'cover can still be inspected at full size');
    await preview.getByRole('button',{name:'Album cover'}).click();
    const like = preview.getByRole('button',{name:'Like',exact:true});
    await like.click();
    assert.equal(await like.getAttribute('aria-pressed'),'true');
    await preview.getByRole('button',{name:'Add to Playlist'}).click();
    await page.waitForFunction(()=>Alpine.store('playlists').picker?.trackIds[0]===1);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await cover.click();
    await preview.getByRole('button',{name:'Find similar tracks'}).click();
    await page.waitForURL('**/#similar/1');
    await page.locator('.similarity-source').getByRole('button',{name:'Play · Track 1'}).waitFor();
    assert.equal(await preview.isVisible(),false);
    await cover.click();
    const shared='/api/player/shares/test-token/cover/2';
    await setTrack(page,2,shared);
    await preview.locator('img[src="'+shared+'"]').waitFor();
    await preview.getByRole('heading',{name:'Track 2'}).waitFor();
    await setTrack(page,3,null);
    assert.equal(await preview.locator('.artwork-stage').count(),0);
    await preview.getByRole('heading',{name:'Track 3'}).waitFor();
    await page.keyboard.press('Escape');
    await preview.waitFor({state:'hidden'});
    assert.ok(await cover.evaluate(el=>el===document.activeElement));
    await cover.focus();await page.keyboard.press('Enter');
    await preview.getByRole('button',{name:'Close',exact:true}).click();
    await preview.waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);await page.close();
}

async function artworkLoading(browser) {
    const {page, errors, cover} = await setup(browser, {viewport: {width: 1000, height: 800}});
    const image = cover.locator('img');
    await cover.locator('img.artwork-loaded').waitFor();
    await image.evaluate(img => {
        img.addEventListener('load', () => {
            img.dataset.fadeDurations = img.getAnimations().map(a => a.effect.getTiming().duration).join(',');
        });
    });

    let receiveRequest;
    const requested = new Promise(resolve => { receiveRequest = resolve; });
    await page.route('**/pending-art', receiveRequest);
    await setTrack(page, 2, '/pending-art');
    const route = await requested;
    assert.equal(await image.isVisible(), false, 'keep the pending image hidden');
    await route.fulfill({contentType: 'image/svg+xml', body: artwork});
    await cover.locator('img.artwork-loaded').waitFor();
    assert.equal(await image.getAttribute('data-fade-durations'), '', 'reduced motion skips the fade');

    await page.emulateMedia({reducedMotion: 'no-preference'});
    const cachedCover = 'data:image/svg+xml,' + encodeURIComponent(artwork);
    await page.evaluate(async src => { const img = new Image(); img.src = src; await img.decode(); }, cachedCover);
    await setTrack(page, 3, cachedCover);
    await page.waitForFunction(() => document.querySelector('.player-cover img')?.dataset.fadeDurations === '100');
    await image.evaluate(img => {
        img.dataset.sourceChanges = '0';
        new MutationObserver(changes => { img.dataset.sourceChanges = String(changes.length); })
            .observe(img, {attributes: true, attributeFilter: ['src']});
    });
    await setTrack(page, 4, cachedCover);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    assert.equal(await image.getAttribute('data-source-changes'), '0', 'shared cover stays visible across tracks');

    await page.route('**/broken-art', route => route.fulfill({status: 404, body: ''}));
    await setTrack(page, 5, '/broken-art');
    await page.waitForFunction(() => {
        const img = document.querySelector('.player-cover img');
        return img.getAttribute('src') === '/broken-art' && img.complete && !img.naturalWidth;
    });
    assert.equal(await image.isVisible(), false, 'broken images remain hidden');
    await setTrack(page, 6, localCover);
    await cover.locator('img.artwork-loaded').waitFor();
    assert.deepEqual(errors, []);
    await page.close();
}

(async () => {
    const browser = await chromium.launch({
        headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
    });
    try {
        for (const width of [1366,820,390,320]) await viewer(browser,width);
        await artworkLoading(browser);
        console.log('Player artwork preview, touch, loading, fallback and fade checks passed.');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
