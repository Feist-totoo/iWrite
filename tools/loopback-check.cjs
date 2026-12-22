const {_electron}=require('playwright-core')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'yinmo-loopback-'))
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function main(){
 let ws,id=0,handlers={}
 async function connect(){
 const data=await(await fetch('http://127.0.0.1:19874/json/list')).json()
 ws=new WebSocket(data.find(t=>t.url==='https://appassets.androidplatform.net/index.html').webSocketDebuggerUrl)
 await new Promise(resolve=>ws.onopen=resolve)
 ws.onmessage=e=>{
   const m=JSON.parse(e.data)
   if(!handlers[m.id])return
   const r=m.result
   if(m.error||r?.exceptionDetails)handlers[m.id].reject(Error(m.error?.message||r.exceptionDetails.exception.description))
   else handlers[m.id].resolve(r.result.value)
 }
 }
 await connect()
 const run=expression=>new Promise((resolve,reject)=>{
   handlers[++id]={resolve,reject}
   ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true,userGesture:true}}))
 })
 const until=async q=>{
   for(let i=0;i<100;i++){if(await run(q))return;await wait(130)}
   throw Error('phone timeout '+q)
 }
 const act=id=>run('document.querySelector("[data-act='+id+']").click()')
 const set=(id,text)=>run('(()=>{const el=document.querySelector("#'+id+'");el.value='+JSON.stringify(text)+';el.dispatchEvent(new Event("input",{bubbles:true}))})()')
 const application=await _electron.launch({executablePath:require('electron'),args:['test-results/loopback'],env:{...process.env,LOCALAPPDATA:tmp}})
 try{
   const p=await application.firstWindow()
   p.setDefaultTimeout(8000)
   const click=s=>p.click('[data-act="'+s+'"]')
   const sample='清晨的山间有一条河流。'.repeat(8000)
   await click('begin');await p.fill('#bookname','电脑联调')

   await p.click('button.submit');await p.fill('#body',sample)
   await click('sync');await p.fill('#username','local-qa');await p.fill('#password','sync-example-1234');await p.fill('#again','sync-example-1234')
   await p.click('dialog button.submit');await p.waitForSelector('[data-act=change]')
   assert.ok((await p.innerText('dialog')).includes('127.0.0.1'));const pairing=await p.evaluate(()=>window.testPairing);await p.locator('dialog').screenshot({path:'test-results/pc-connect.png'});await click('dismiss')
   await act('begin');await set('bookname','手机联调')
   await run('document.querySelector("form").requestSubmit()')
   await until('!document.querySelector("main").hidden')
   await set('body','手机上写好的开头')
   await act('sync')
   if(process.env.QR_TEST){
     assert.ok(pairing)
     await run(`(async()=>{
       const {matrix}=await import('./pairing.mjs')
       const qr=matrix(${JSON.stringify(pairing)}),n=qr.getModuleCount()
       const c=document.createElement('canvas'),ctx=c.getContext('2d')
       c.width=c.height=(n+8)*8
       ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height)
       ctx.fillStyle='black'
       for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect((x+4)*8,(y+4)*8,8,8)
       navigator.mediaDevices.getUserMedia=async()=>{
         const stream=c.captureStream(4),track=stream.getVideoTracks()[0]
         const timer=setInterval(()=>{
           if(!stream.active)return clearInterval(timer)
           track.requestFrame();ctx.drawImage(c,0,0)
         },250)
         return stream
       }
     })()`)
     await act('scan')
     await until('!!document.querySelector("#password")')
     assert.ok(await run('document.querySelector("dialog").innerText.includes("local-qa")'))
     console.log('PASS QR decoding from synthetic video into Android login')
   }else{
     await act('manual');await set('ip','100.64.0.10');await set('username','local-qa')
   }
   await set('password','sync-example-1234')
   await run('document.querySelector("dialog form").requestSubmit()')
   await until('!document.querySelector("dialog").open && document.querySelector("#quick").textContent.includes("已同步")')
   await act('switchBooks')
   await until('document.querySelectorAll(".manuscript").length===2')
   await click('library')
   await p.waitForFunction(()=>document.querySelectorAll('.s-book').length===2)
   await p.click('[data-act=sOpen]')
   console.log('PASS phone login & merge in both directions')
   await act('findBook')
   await run('Array.from(document.querySelectorAll(".book-results button")).find(x=>x.innerText.includes("电脑联调")).click()')
   assert.equal(await run('document.querySelector("#body").value.length'),sample.length)
   await set('body','来自 Android 的修改')
   async function sync(){
     await act('sync');await act('retry')
     await until('document.querySelector("#quick").textContent.includes("已同步")')
     await act('dismiss')
   }
   await sync()
   await p.waitForFunction(()=>document.querySelector('#body').value==='来自 Android 的修改')
   console.log('PASS long chapter to Android; edited chapter back to Windows')
   await p.fill('#body','离线分支 A');await set('body','离线分支 B');await sync()
   await p.waitForSelector('#warning:visible')
   assert.equal(await run('document.querySelector("#warning").hidden'),false)
   await click('conflict');await p.fill('#mergedText','离线分支 A + 离线分支 B')
   await p.click('dialog button.submit');await p.waitForSelector('dialog',{state:'hidden'})
   await sync()
   await until('document.querySelector("#body").value==="离线分支 A + 离线分支 B" && document.querySelector("#warning").hidden')
   console.log('PASS manual branch merge propagated')
   await p.fill('#body','启动自动同步')
   ws.close()
   const adb=(...args)=>require('node:child_process').execFileSync(path.join(process.env.LOCALAPPDATA,'Android/Sdk/platform-tools/adb.exe'),['-s',process.env.ANDROID_SERIAL||'emulator-5584',...args],{encoding:'utf8',windowsHide:true}).trim()
   const appid='ink.yinmo.writer.localtest'
   adb('shell','am','force-stop',appid)
   adb('shell','am','start','-W','-n',appid+'/ink.yinmo.writer.MainActivity')
   adb('forward','tcp:19874','localabstract:webview_devtools_remote_'+adb('shell','pidof',appid))
   await wait(2000)
   await connect()
   await until('document.querySelector("#body")?.value==="启动自动同步"')
   console.log('PASS Android vault auto-open and bound device startup sync')
   await until('document.querySelector("#quick").textContent.includes("已同步")')
   await click('sync');await p.waitForSelector('[data-act=unbind0]')
   await click('edit')
   await p.fill('#adminPwd','sync-example-1234')
   await p.fill('#password','updated-password');await p.fill('#again','updated-password')
   await p.click('dialog button.submit');await p.waitForSelector('[data-act=change]')
   assert.equal(await p.locator('[data-act=unbind0]').count(),0)
   await act('sync');await act('retry')
   await until('document.querySelector("#quick").textContent.includes("离线")')
   console.log('PASS previous binding rejected after password change')
 }catch(e){
   if(ws.readyState===1)console.log(await run('document.body.innerText.slice(-210)+document.querySelector("#quick").textContent'))
   throw e
 }finally{ws.close();await application.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
