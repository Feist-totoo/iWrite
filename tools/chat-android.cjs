const fs=require('node:fs')
async function main(){
 const data=await (await fetch('http://127.0.0.1:19873/json/list')).json()
 const target=data.find(t=>t.url==='https://appassets.androidplatform.net/index.html')
 const ws=new WebSocket(target.webSocketDebuggerUrl)
 await new Promise(resolve=>ws.onopen=resolve)
 let id=0,handlers={}
 const send=(method,params={})=>new Promise((resolve,reject)=>{
   handlers[++id]={resolve,reject}
   ws.send(JSON.stringify({id,method,params}))
 })
 ws.onmessage=e=>{
   const m=JSON.parse(e.data)
   if(!handlers[m.id])return
   if(m.error)handlers[m.id].reject(Error(m.error.message))
   else handlers[m.id].resolve(m.result)
 }
 const run=async expression=>{
   const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true})
   if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||'expression failed')
   return r.result.value
 }
 try{
   const act=id=>run('document.querySelector("[data-act='+id+']").click()')
   const set=(id,text)=>run('(()=>{const el=document.querySelector("#'+id+'");el.value='+JSON.stringify(text)+';el.dispatchEvent(new Event("input",{bubbles:true}))})()')
   const wait=ms=>new Promise(r=>setTimeout(r,ms))
   const task=process.argv[2]
   const assert=require('node:assert/strict')
   const click=sel=>run('document.querySelector('+JSON.stringify(sel)+').click()')
   const has=sel=>run('!!document.querySelector('+JSON.stringify(sel)+')')
   const screen=async name=>{
     await wait(450)
     const png=await send('Page.captureScreenshot',{format:'png'})
     fs.writeFileSync('test-results/phone-'+name+'.png',Buffer.from(png.data,'base64'))
   }
   const until=async expression=>{
     for(let i=0;i<50;i++){if(await run(expression))return;await wait(150)}
     throw Error('Timeout waiting for '+expression+' '+await run('document.querySelector("#notice").textContent'))
   }
   if(task==='drag'){
     await act('panel');await wait(380)
     const {x,y,bottom}=await run('(()=>{const r=document.querySelector("#currentBook [data-ref]").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,bottom:innerHeight-64}})()')
     const move=(type,y)=>send("Input.dispatchTouchEvent",{type,touchPoints:y?[{x,y}]:[]})
     await move('touchStart',y);await wait(650)
     await until('!!document.querySelector("#dropZone")')
     await move('touchMove',bottom);await wait(120);await move('touchEnd')
     await until('!!document.querySelector("#refList button")')
     console.log('PASS mobile touch drag, book chip')
     await click('[data-chat=close]')
   }
   if(task==='initial'){
     if(await has('#skipTour'))await click('#skipTour')
     await act('chat');await until('!!document.querySelector("#prompt")')
     await set('prompt','怎么批量导入旧稿？')
     await click('[data-chat=send]');await until('document.querySelector("#messages").innerText.includes(".docx")')
     await screen('chat')
     await click('[data-chat=refs]')
     await click('[data-select]')
     assert.ok(await has('#refList button'))
     await click('[data-chat=role]')
     assert.ok(!await has('#refList button'))
     await click('[data-chat=new]');await set('threadName','阿夏');await set('persona','简短回答')
     await click('dialog .submit');await click('[data-chat=key]')
     await set('apiKey','sk-localOnly00');await click('#consent');await click('dialog .submit')
     await until('document.querySelector("#chatState").innerText.includes("联网")')
     await screen('card')
     console.log('PASS Mobile: reference picker, chat modes, local Word help, credential save')
   }
   if(task==='restart'){
     await act('chat');await until('!!document.querySelector("#prompt")')
     assert.equal(await run('document.querySelector("#thread").selectedOptions[0].textContent'),'阿夏')
     await click('[data-chat=assistant]')
     assert.ok(await run('document.querySelector("#messages").innerText.includes(".docx")'))
     await click('[data-chat=key]');await act('forget');await act('go')
     await until('document.querySelector("#chatState").innerText.includes("未设置")')
     await click('[data-chat=help]');await set('docSearch','主动消息');await screen('docs');await act('dismiss')
     await click('[data-chat=close]')
     console.log('PASS Mobile: restart, role, chat, credential removal, manual')
   }
   if(task==='pick'){
     await act('tools');await act('importMenu');await act('folder');await act('chooseDir')
   }
   if(task==='verify'){
     await until('!!document.querySelector("#batch")');await screen('preview')
     const summary=await run('document.querySelector("#batchCounts").innerText')
     assert.match(summary,/2 \/ 2 份 · 1 本 · 失败 0/)
     await click('#batch button.submit')
     await until('document.querySelector("#body").value.includes("山路延伸")')
     assert.equal(await run('document.querySelectorAll(".chapter").length'),4)
     console.log('PASS Android SAF DOC and DOCX, 4 chapters')
   }
 }finally{ws.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
