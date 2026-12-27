// Exercise the actual WebView2 executable or an APK's packaged assets with a local bridge.
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {unzipSync}=require('fflate')
const {chromium}=require('playwright-core')
const {launchWebView2}=require('./wv2-driver.cjs')
const file=process.argv[2],mobile=file.endsWith('.apk')
const label=mobile?'tablet':'windows'
const errors=[]
async function android(){
 const apk=unzipSync(fs.readFileSync(file),{filter:f=>f.name.startsWith('assets/')})
 const b=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']})
 const ctx=await b.newContext({hasTouch:true,isMobile:true,viewport:{width:1180,height:760},serviceWorkers:'block'})
 await ctx.route('**/*',route=>{
   const u=new URL(route.request().url()),data=apk['assets'+u.pathname]
   if(!data||u.hostname!=='appassets.androidplatform.net')return route.abort()
   const types={html:'text/html',mjs:'text/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png'}
   return route.fulfill({body:Buffer.from(data),contentType:types[u.pathname.split('.').pop()]})
 })
 const page=await ctx.newPage()
 await page.addInitScript(()=>{
   window.AndroidInk={theme(){},load(){return localStorage.vault||''},deviceKey(){return JSON.stringify({secret:'tablet-only',wrapped:'test'})},save(x){localStorage.vault=x;return true}}
   addEventListener('DOMContentLoaded',()=>window.applyInsets?.(28,22,8,8,false,true))
 })
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto('https://appassets.androidplatform.net/index.html')
 return {page,close:()=>b.close()}
}
async function run(){
 const localAppData=fs.mkdtempSync(path.join(os.tmpdir(),'iwrite-round-'))
 const app=mobile?await android():await launchWebView2({exe:file,localAppData})
 const p=app.page
 p.setDefaultTimeout(10000)
 p.on('pageerror',err=>errors.push(err.message))
 const click=sel=>mobile?p.tap(sel):p.click(sel)
 const act=id=>click('[data-act="'+id+'"]:visible')
 const wait=ms=>p.waitForTimeout(ms)
 const shot=async(n,sel='body')=>{await wait(350);await p.locator(sel).screenshot({path:'test-results/'+label+'-'+n+'.png',scale:'css'})}
 const save=()=>p.waitForFunction(()=>/已保存 TXT|已加密保存/.test(document.querySelector('#saved').textContent))
 const esc=async()=>{await p.keyboard.press('Escape');await wait(80)}
 const edit=async text=>{await p.focus('#body');await p.keyboard.insertText(text)}
 const key=async k=>{await p.focus('#body');await p.keyboard.press(k)}
 const stat=()=>key('Control+Shift+e')
 async function checkMenu(wide){
   await act('tools')
   await p.waitForSelector('dialog.sheet')
   const actions=await p.locator('dialog .grid button:visible,dialog .dock button:visible').evaluateAll(els=>els.map(e=>e.dataset.act))
   assert.deepEqual(actions,['copyMenu','clock','importMenu','focus',wide?'shortcuts':'notes','help','split','share','themes','tune'])
   await shot(wide?'tools':'tools-small','dialog')
   await act('importMenu')
   assert.ok(await p.isVisible('dialog [data-act=folder]'))
   await esc()
 }
 try{
   await act('begin');await p.fill('#bookname','江上的几封信');await click('button.submit');await click('#skipTour')
   await edit('这是之前写下的文字。')
   await checkMenu(true)
   await stat();await p.waitForSelector('#practice')
   await shot('start','dialog')
   assert.equal(await p.locator('#net').count(),0)
   await p.selectOption('#idleSeconds','30')
   await p.fill('#targetWords','5');await p.fill('#targetMinutes','1')
   await act('track');await p.waitForSelector('footer.recording')
   await edit('春江花月夜。')
   await wait(1250)
   await stat()
   assert.equal(await p.innerText('#net'),'+5 字')
   assert.notEqual(await p.innerText('#roundTime'),'00:00:00')
   assert.equal(await p.locator('#wordProgress').evaluate(e=>e.position),1)
   await shot('progress','dialog')
   await act('hold');await p.waitForSelector('footer .held')
   const frozen=await p.innerText('#roundTime')
   await esc();await edit('停笔时的文字。')
   await stat()
   assert.equal(await p.innerText('#net'),'+5 字')
   assert.equal(await p.innerText('#roundTime'),frozen)
   await act('hold')
   await edit('潮起')
   await p.keyboard.press('Backspace')
   await p.evaluate(()=>window.pauseInk())
   await save()
   await p.reload()
   await p.waitForSelector('footer.recording')
   await stat()
   assert.equal(await p.innerText('#net'),'+6 字')
   assert.equal(await p.inputValue('#idleSeconds'),'30')
   await esc()
   console.log('PASS opt-in goals, pause/resume, deletion, background, restart and progress')
   await key('Control+n');await click('dialog .submit')
   await edit('江月年年望相似。')
   await key('Control+PageUp')
   assert.match(await p.inputValue('#body'),/春江花月夜/)
   await key('Control+PageDown')
   assert.equal(await p.inputValue('#body'),'江月年年望相似。')
   await key('Control+Shift+f')
   await key('Control+z')
   await stat();assert.equal(await p.innerText('#net'),'+13 字')
   await esc();await key('Control+/');await p.waitForSelector('.key-list');await esc()
   await key('Control+Shift+d');assert.ok(await p.isVisible('#catalog'))
   await key('Control+Shift+m');assert.ok(await p.isVisible('#notes'))
   await shot('docked')
   await esc()
   await p.locator('#body').evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{isComposing:true,ctrlKey:true,shiftKey:true,key:'E',bubbles:true})))
   assert.equal(await p.isVisible('dialog'),false)
   if(mobile){
     await p.focus('#body')
     await p.evaluate(()=>window.tabletShortcut('PageUp',false))
     assert.match(await p.inputValue('#body'),/春江花月夜/)
     await key('Control+]');assert.equal(await p.inputValue('#body'),'江月年年望相似。')
     await p.evaluate(()=>window.tabletShortcut('e',true))
     await p.waitForSelector('#practice');await esc()
     await p.focus('#body')
     await p.evaluate(()=>{
       const el=document.querySelector('#body')
       el.dispatchEvent(new CompositionEvent('compositionstart'))
       window.tabletShortcut('e',true)
       el.dispatchEvent(new CompositionEvent('compositionend'))
     })
     assert.equal(await p.isVisible('dialog'),false)
     await p.evaluate(()=>{
       const el=document.querySelector('#body')
       el.setSelectionRange(el.value.length,el.value.length)
       el.dispatchEvent(new CompositionEvent('compositionstart'))
       el.setRangeText('A',el.selectionStart,el.selectionEnd,'end')
       el.dispatchEvent(new InputEvent('input',{data:'A',inputType:'insertText',isComposing:false}))
       window.tabletShortcut('e',true)
       el.dispatchEvent(new CompositionEvent('compositionend'))
     })
     await p.waitForSelector('#practice')
     assert.equal(await p.innerText('#net'),'+14 字')
     await esc()
     await key('Control+z')
     for(const [width,height] of [[810,1080],[690,740],[390,735],[320,550],[1024,430],[1180,760]]){
       await p.setViewportSize({width,height})
       await p.evaluate(ime=>window.applyInsets(28,ime?0:22,8,8,ime,!ime),height===430)
       await wait(220)
       assert.equal(await p.inputValue('#body'),'江月年年望相似。')
       assert.ok(await p.isVisible('footer.recording'))
       const sizes=await p.evaluate(()=>['header','#quick [data-act=tools]','#editbar','#body','#running'].map(sel=>{
         const e=document.querySelector(sel),r=e.getBoundingClientRect()
         return {sel,x:r.left,y:r.top,b:r.bottom,r:r.right,w:r.width,h:r.height}
       }))
       for(const el of sizes){
         assert.ok(el.x>=0&&el.r<=width+1&&el.y>=27&&el.b<=height-(height===430?0:21),JSON.stringify({width,height,el}))
       }
       assert.ok(sizes[3].h>95)
       if(width===390||width===810||height===430)await shot('viewport-'+width)
       if(width===390)await checkMenu(false)
     }
     console.log('PASS portrait, landscape, split view, virtual keyboard, safe areas and phone menu')
   }
   await stat();await act('reset');await act('go')
   assert.equal(await p.innerText('#net'),'0 字')
   assert.equal(await p.innerText('#roundTime'),'00:00:00')
   await esc();await edit('潮汐');await stat();await act('stop')
   assert.equal(await p.isVisible('footer.recording'),false)
   await save();await p.reload();await p.waitForSelector('#body')
   await stat();await click('details.round-log summary')
   assert.match(await p.innerText('.round-log'),/\+2 字/)
   assert.deepEqual(errors,[])
   console.log('PASS shortcut navigation, IME exclusion, reset, finish and saved history')
 }catch(e){
   console.error('Page errors:',errors)
   await shot('failure').catch(()=>{})
   throw e
 }finally{await app.close()}
}
run().catch(e=>{console.error(e.stack.slice(0,900));process.exitCode=1})
