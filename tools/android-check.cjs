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
   if(task==='editor'){
     await act('begin')
     await set('bookname','山海来信')

     await run('document.querySelector("form").requestSubmit()')
     for(let tries=0;tries<60 && await run('document.querySelector("main").hidden');tries++)await wait(200)
     await set('body','南方的夏天来得很慢。\\n海风吹进来，门上的风铃轻轻响了两声。'.replace('\\n','\n'))
     await run('document.querySelector("[data-edit=format]").click()');await wait(1100)
   }
   if(task==='export'||task==='png'){await act('export');await act(task==='png'?'long':'txt2');await wait(500)}
   if(task==='sync'){await act('sync')}
   if(task==='scan')await act('scan')
   if(task==='camera'){
     await wait(1200)
     const info=await run('[document.querySelector("video")?.videoWidth,document.querySelector(".connect-error")?.innerText]')
     console.log('camera',info)
     if(!info[0])throw Error('No video')
     await act('manual')
     if(await run('!!document.querySelector("video")'))throw Error('camera still open')
   }
   if(task==='import'){if(!await run('document.body.classList.contains("drawer")'))await act('panel');await act('import')}
   if(task==='dismiss'){await act('dismiss')}
   if(task==='save'){
     await run('document.querySelector("dialog form").requestSubmit()');await wait(1000)
     await run('Array.from(document.querySelectorAll(".entry.chapter button:first-child")).at(-1).click()')
     const text=await run('document.querySelector("#body").value')
     if(!text.includes('茶香飘出了小屋。')||!text.includes('春天\t河岸'))throw Error('missing paragraph or table')
     console.log('second chapter and table verified')
   }
   console.log(await run('JSON.stringify({title:document.title,crypto:!!crypto.subtle,width:innerWidth,height:innerHeight,body:document.body.innerText.slice(0,260),errors:document.querySelector("#notice").innerText,overflow:Array.from(document.querySelectorAll("#tools,header,.intro,.welcome,main")).map(e=>e.scrollWidth-e.clientWidth)})'))
   if(task==='shelf'){
     await act('library')
     for(const name of ['冬至来信','镜湖','昨日重现','北方来客','岛屿之间','听雨集']){
       await act('newbook');await set('name',name)
       await run('document.querySelector("dialog form").requestSubmit()')
       await wait(200)
       await set('body','远处，雨落在屋檐上。'.repeat(32))
       await act('library')
     }
     await act('sSearch');await run('document.querySelector(".s-index input").value="岛屿";document.querySelector(".s-index input").dispatchEvent(new Event("input"))')
     await run('document.querySelector(".s-results button").click()')
     await act('sPin');await wait(750)
     if(!await run('document.querySelector(".s-name h2").textContent==="岛屿之间"'))throw Error('wrong book')
     console.log('PASS Android shelf, creation, search, favorite')
     fs.writeFileSync('test-results/android-shelf.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
   }
   if(task==='features'){
     const check=async expr=>{if(!await run(expr))throw Error(expr)}
     await act('tools');await run('document.querySelector("dialog [data-act=notes]").click()')
     await check('document.querySelector("#notes").offsetWidth>0')
     await act('addNote');await set('noteName','林溪')
     await run('document.querySelector("dialog form").requestSubmit()');await wait(300)
     await run('document.querySelector("#notes .put").click()')
     await check('document.querySelector("#body").value.includes("林溪")')
     await act('stats');await act('track')
     await act('tools');await run('document.querySelector("dialog [data-act=notes]").click()');await act('materials');await act('addNote')
     await set('noteName','地点');await set('noteText','南岸')
     await run('document.querySelector("dialog form").requestSubmit()');await wait(300)
     await run('document.querySelector("#notes .put").click()')
     await act('stats');await check('document.querySelector("#net").textContent==="+2 字"')
     await act('reset');await act('go');await act('stop')
     for(const k of ['paper','yellow','green','dark']){
       await act('tools');await act('themes');await act(k)
       await check('document.documentElement.dataset.skin==="'+k+'"')
     }
     console.log('PASS: Android notes, insertion, stats, themes')
   }
   if(['drawer','paneltools','right'].includes(task)){
     if(task==='drawer')await act('panel')
     else{await act('tools');if(task==='right')await run('document.querySelector("dialog [data-act=notes]").click()')}
     await wait(400)
     const png=await send('Page.captureScreenshot',{format:'png'})
     fs.writeFileSync('test-results/'+task+'.png',Buffer.from(png.data,'base64'))
   }
   if(task==='screen'){
     const png=await send('Page.captureScreenshot',{format:'png'})
     fs.writeFileSync('test-results/mobile.png',Buffer.from(png.data,'base64'))
   }
 }finally{ws.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
