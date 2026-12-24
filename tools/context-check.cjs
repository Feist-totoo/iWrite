// Only synthetic drafts. Verify the exact file selected by the native shell.
const {launchWebView2}=require('./wv2-driver.cjs')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'iwrite-context-'))
const dir=path.join(tmp,'YinmoWriter','书稿','0001 海岸 _样本_','0001 第一卷')
const launch=()=>launchWebView2({exe:process.argv[2],localAppData:tmp})
function checkSelection(file){
 execFileSync('powershell.exe',['-NoProfile','-Command',[
   '$shell=New-Object -ComObject Shell.Application',
   'for($i=0;$i -lt 40;$i++){',
   ' foreach($w in $shell.Windows()){',
   '  if($w.Document.Folder.Self.Path -eq $env:CHECK_DIR -and $w.Document.SelectedItems().Item(0).Path -eq $env:CHECK_FILE){$w.Quit();exit 0}',
   ' }',
   ' Start-Sleep -Milliseconds 180',
   '}',
   'exit 1'
 ].join('\n')],{windowsHide:true,env:{...process.env,CHECK_DIR:dir,CHECK_FILE:file}})
}
async function run(){
 let app=await launch(),p=app.page
 p.setDefaultTimeout(8000)
 const act=id=>p.locator('[data-act="'+id+'"]:visible').first().click()
 const right=selector=>p.locator(selector).first().click({button:'right'})
 const save=()=>p.click('dialog button.submit')
 try{
   await act('begin');await p.fill('#bookname','海岸 <样本>');await p.click('button.submit')
   await p.click('#skipTour')
   await p.fill('#title','远山/来信');await p.fill('#body','选中这一章\n第二段')
   await act('create');await act('addCh');await save()
   await p.fill('#body','另一章');await act('panel')
   const first='.chapter:not(.active) [data-ref]'
   await p.waitForFunction(()=>document.querySelector('#saved').textContent.includes('已保存 TXT'))
   const file=path.join(dir,'0001 远山_来信.txt')
   const initial=fs.statSync(file).mtimeMs
   assert.equal(fs.readFileSync(file,'utf8'),'选中这一章\n第二段')
   await right(first);await act('revealChapter')
   await p.waitForSelector('dialog',{state:'hidden'})
   assert.equal(await p.inputValue('#body'),'另一章')
   checkSelection(file)
   assert.equal(fs.statSync(file).mtimeMs,initial)
   assert.equal(fs.readdirSync(dir).length,2)
   console.log('PASS Explorer selects original non-current chapter without exporting a copy')
   await act('switchBooks');await right('.manuscript')
   assert.equal(await p.innerText('dialog h2'),'编辑封面')
   assert.equal(await p.locator('#intro').count(),0)
   const image=await p.locator('.covers label[title="松山"]').screenshot()
   await p.setInputFiles('#coverFile',{name:'sample.png',mimeType:'image/png',buffer:image})
   await p.waitForSelector('.cover-local img')
   await save();await p.waitForSelector('.manuscript img')
   await p.waitForFunction(()=>document.querySelector('#saved').textContent.includes('已保存 TXT'))
   await app.close();app=await launch();p=app.page;p.setDefaultTimeout(8000)
   await p.waitForSelector('.manuscript img')
   assert.ok(await p.locator('.manuscript img').evaluate(e=>e.naturalWidth>0&&e.naturalWidth===e.naturalHeight))
   await act('homeShelf');await right('.s-book')
   assert.equal(await p.innerText('dialog h2'),'编辑封面')
   await p.click('.covers label[title="纯字"]');await save()
   assert.equal(await p.innerText('.s-cover .lettering'),'海岸 <样本>')
   assert.equal(await p.locator('.s-cover img').count(),0)
   console.log('PASS right-click both shelves, custom local image, encrypted restart, reset to title')
   const cdp=await p.context().newCDPSession(p)
   await cdp.send('Emulation.setDeviceMetricsOverride',{width:412,height:892,deviceScaleFactor:1,mobile:true})
   await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true})
   const hold=async selector=>{
     await p.waitForTimeout(600)
     const box=await p.locator(selector).first().boundingBox()
     const point={x:box.x+box.width/2,y:box.y+box.height/2}
     await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
     await p.waitForTimeout(720)
     await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
     await p.waitForSelector('dialog[open]')
   }
   await hold('.s-book');assert.equal(await p.innerText('dialog h2'),'编辑封面')
   await act('dismiss');await act('switchBooks')
   await hold('.manuscript');assert.equal(await p.innerText('dialog h2'),'编辑封面')
   await act('dismiss');await p.click('.manuscript');await act('panel')
   await hold(first)
   assert.ok(await p.isVisible('dialog [data-act=revealChapter]'))
   await act('dismiss')
   assert.equal(await p.inputValue('#body'),'另一章')
   console.log('PASS touch hold on both shelves and the inactive chapter without switching chapters')
 }finally{await app.close()}
}
run().catch(e=>{console.error(e.stack.slice(0,1000));process.exitCode=1})
