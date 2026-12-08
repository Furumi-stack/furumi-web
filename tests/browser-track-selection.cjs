const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs=require('node:fs'), assert=require('node:assert/strict');
const html=fs.readFileSync('target/podcast-player-fixture.html','utf8');
const track=(id,title)=>({id,title,artists:[{id:1,name:'Artist'}],release_id:1,release_title:'Album',duration_seconds:123});
const tracks=[track(11,'First recording with a long title'),track(12,'Second recording'),track(11,'First recording with a long title')];
async function check(browser,width){
 const page=await browser.newPage({viewport:{width,height:840},hasTouch:width===320}),errors=[],requests=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url()), data=route.request().postDataJSON();
  if(route.request().method()==='POST')requests.push([u.pathname,data]);
  if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
  const lists=[{id:7,title:'Source',kind:'user',is_own:true},{id:9,title:'Destination',kind:'user',is_own:true}];
  if(u.pathname==='/api/player/playlists/7')return route.fulfill({json:{...lists[0],tracks:tracks.map((t,i)=>({...t,playlist_track_id:i+1}))}});
  if(u.pathname==='/api/player/playlists')return route.fulfill({json:lists});
  if(u.pathname==='/api/player/shares')return route.fulfill({json:{url:'/share/test'}});
  if(u.pathname==='/api/player/similarity')return route.fulfill({json:{seed_tracks:[tracks[0],tracks[1]],tracks:[track(14,'Radio result')],federation_tracks:[]}});
  if(u.pathname==='/api/player/me')return route.fulfill({json:{name:'Demo'}});
  if(u.pathname==='/api/player/track-archive')return route.fulfill({contentType:'application/zip',body:Buffer.from('test archive')});
  return route.fulfill({json:[]});
 });
 await page.goto('http://selection.test/#playlist/7');
 const list=page.locator('.playlist-detail-view'),rows=list.locator('.playlist-track-row');
 await rows.last().waitFor();
 const heights=()=>rows.evaluateAll(els=>els.map(el=>el.offsetHeight));
 const toolbar=list.locator('.selection-toolbar');
 const idle=await toolbar.boundingBox(), header=await list.locator('.track-list-header').boundingBox();
 assert.ok(idle.width<=44 && idle.y<header.y+header.height && header.y<idle.y+idle.height,'idle toggle shares the column header');
 const initial=await heights();
 if(width===320){
  const session=await page.context().newCDPSession(page);
  const title=rows.first().locator('.track-title'), box=await title.boundingBox();
  const point={x:box.x+5,y:box.y+5};
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  await list.getByRole('status').filter({hasText:'1 selected'}).waitFor();
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert.equal(await rows.first().locator('.pick-check input').isChecked(),true);
  assert.equal(await page.evaluate(()=>Alpine.store('player').currentTrack?.id??null),null);
  await list.getByRole('button',{name:'Select tracks',exact:true}).click();
  await session.detach();
 }
 await list.getByRole('button',{name:'Select tracks',exact:true}).click();
 await page.evaluate(() => {
  const playlist=Alpine.store('library').currentPlaylist;
  window.shortPlaylist=playlist.tracks;
  playlist.tracks=[...playlist.tracks,...Array.from({length:42},(_,i)=>({...playlist.tracks[0],id:100+i,playlist_track_id:100+i}))];
 });
 await rows.nth(35).scrollIntoViewIfNeeded();
 const pinned=await toolbar.boundingBox(),contentBounds=await page.locator('#center-scroll').boundingBox();
 assert.ok(Math.abs(pinned.y-contentBounds.y)<=1 && pinned.height<=44 && pinned.width>idle.width*3,'selection actions stay at the top after scrolling');
 await page.evaluate(()=>{Alpine.store('library').currentPlaylist.tracks=window.shortPlaylist;document.querySelector('#center-scroll').scrollTop=0;});
 const checkboxes=rows.locator('.pick-check input');
 await checkboxes.nth(2).check();await checkboxes.nth(0).check();
 await list.getByRole('status').filter({hasText:'2 selected'}).waitFor();
 assert.deepEqual(await heights(),initial,'checkboxes preserve row heights');
 async function action(name){
  await list.locator('.selection-actions').click();
  const button=page.locator('#track-action-menu [data-action="'+name+'"]');
  await button.click({timeout:4000}).catch(async e=>{console.error(errors,await page.evaluate(()=>({anchor:Alpine.store('trackActions').anchor?.outerHTML,selected:Alpine.store('selection').rows.size,menu:document.querySelector('#track-action-menu').outerHTML.slice(0,350)})));throw e;});
 }
 await action('queue');assert.deepEqual(await page.evaluate(()=>Alpine.store('queue').tracks.map(t=>t.id)),[11,11]);
 await checkboxes.nth(1).check();await action('info');
 const modal=page.locator('.info-modal');
 await modal.locator('.info-pager').getByText('1 / 3').waitFor();
 await modal.locator('.info-pager').getByRole('button',{name:'Next'}).click();
 await modal.locator('.info-modal-body').getByText('Second recording',{exact:true}).waitFor();
 await modal.getByRole('button',{name:'Close',exact:true}).click();
 await action('playlist');await page.locator('.modal-playlist-item').filter({hasText:'Destination'}).click();
 await page.waitForFunction(()=>!Alpine.store('playlists').picker);
 assert.deepEqual(requests.find(([url])=>url.endsWith('/9/tracks'))[1].track_ids,[11,12,11]);
 await action('share');assert.deepEqual(requests.find(([url])=>url.endsWith('/shares'))[1].track_ids,[11,12,11]);
 const download=page.waitForEvent('download');await action('download');assert.equal((await download).suggestedFilename(),'furumi-tracks.zip');
 assert.deepEqual(requests.find(([url])=>url.endsWith('/track-archive'))[1].tracks,[11,12,11]);
 await action('similar');await page.waitForURL('**/#similar?tracks=11,12');
 await page.waitForFunction(()=>Alpine.store('queue').tracks[0]?.id===14);
 assert.deepEqual(requests.filter(([url])=>url.includes('/similarity')).map(([,body])=>body.track_ids),[[11,12]]);
 const sources = page.locator('.similarity-source');
 assert.deepEqual(await sources.locator('.source-title').allTextContents(),tracks.slice(0,2).map(t=>t.title));
 await page.reload();
 await sources.nth(1).getByRole('button',{name:'Play · Second recording'}).click();
 await page.waitForFunction(()=>Alpine.store('queue').tracks[Alpine.store('queue').currentIndex]?.id===12);
 await sources.nth(1).locator('.track-more-btn').click();
 await page.locator('#track-action-menu [data-action="info"]').click();
 await page.locator('.info-modal').getByText('Second recording',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Close',exact:true}).click();
 await page.evaluate(()=>{
  const q=Alpine.store('queue'), player=Alpine.store('player');
  const track=q.tracks[0];
  q.tracks=Array.from({length:45},(_,i)=>({...track,id:i===5||i===15?14:100+i,title:'Queue track '+i}));
  q.currentIndex=15;player.currentTrack=q.tracks[15];
  q.visible=true;
 });
 const queue=page.locator('.queue-panel'),scroller=queue.locator('.queue-tracks');
 await queue.locator('.queue-track.current[data-queue-index="15"]').waitFor();
 await scroller.evaluate(el=>el.scrollTop=el.scrollHeight);
 const locate=scroller.getByRole('button',{name:'Go to playing track'});await locate.click();
 await page.waitForFunction(()=>{const el=document.querySelector('.queue-track.current'),s=document.querySelector('.queue-tracks');
  return el.getBoundingClientRect().top>=s.getBoundingClientRect().top && el.getBoundingClientRect().bottom<=s.getBoundingClientRect().bottom;});
 const before=await page.evaluate(()=>Alpine.store('queue').tracks.map(t=>t.id));
 await page.evaluate(()=>Alpine.store('queue').removeMany([5,12,16]));
 const undo=page.getByRole('button',{name:'Undo',exact:true});await undo.click();
 assert.deepEqual(await page.evaluate(()=>Alpine.store('queue').tracks.map(t=>t.id)),before);
 assert.equal(await page.evaluate(()=>Alpine.store('queue').currentIndex),15);
 await queue.locator('.queue-clear-btn').click();await undo.click();
 assert.deepEqual(await page.evaluate(()=>Alpine.store('queue').tracks.map(t=>t.id)),before);
 assert.equal(await page.evaluate(()=>Alpine.store('queue').currentIndex),15);
 assert.deepEqual(errors,[]);await page.close();
}
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{for(const width of [320,1440])await check(browser,width);console.log('Selection, duplicates, info paging, playlist, queue, share, download and multi-seed radio passed.');}
 finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
