// Isolated WebView2 profile, synthetic text and Word files. No real API calls.
const {launchWebView2}=require('./wv2-driver.cjs')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict')
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ink-chat-'))
const launch=()=>launchWebView2({localAppData:tmp,exe:process.argv[2]})
async function run(){
 let app=await launch(),p=app.page
 const click=sel=>p.locator(sel+':visible').first().click({timeout:4500})
 const act=n=>click('[data-act='+n+']')
 const chat=n=>click('[data-chat='+n+']')
 const shot=n=>p.screenshot({path:'test-results/'+n+'.png'})
 const errors=[]
 p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
 p.setDefaultTimeout(5500)
 try{
   await p.addInitScript(()=>{
     // Keep the frontend's 30 s handlers but drive just the proactive scheduler with a synthetic clock.
     const schedule=window.setInterval.bind(window)
     window.setInterval=(fn,ms,...args)=>{
       if(ms===30000&&fn.name==='trigger'){window.checkProactive=fn;return -1}
       return schedule(fn,ms,...args)
     }
   })
   await p.reload()
   await act('begin');await p.fill('#bookname','风向');await click('button.submit')
   await click('#nextTour');await click('#nextTour');await click('#tour [data-act=help]')
   await p.fill('#docSearch','目录导入');await click('[data-doc="3"]');await shot('manual')
   assert.match(await p.innerText('#doc'),/雨天/)
   await act('dismiss')
   assert.equal(await p.locator('#tree .chapter').count(),1)
   assert.equal(await p.locator('#tree .book').count(),0)
   await p.fill('#body','隔离样本，明天有雨。')
   await act('chat');await p.waitForSelector('#prompt')
   await p.fill('#prompt','如何批量导入旧稿？');await chat('send')
   await p.waitForSelector('.message:not(.mine)')
   await p.waitForFunction(()=>document.querySelector('[data-chat=send]').textContent==='发送')
   assert.match(await p.innerText('#messages'),/\.docx/)
   await chat('key');await p.fill('#apiKey','sk-offlineTestKeyOnly');await p.check('#consent');await click('dialog button.submit')
   await p.waitForFunction(()=>document.querySelector('#chatState')?.innerText.includes('联网'))
   const fake=await p.evaluate(()=>{
     const real=JSON.stringify
     window.attempts=[]
     function local(raw,...rest){
       const {id,method,args}=raw||{}
       if(method!=='assistant'||args[0]!=='request')return real(raw,...rest)
       const req=JSON.parse(args[2]);window.attempts.push(req)
       if(req.response_format){
         const items=JSON.parse(req.messages.at(-1).content).map(([i])=>[i,'整理样本','第'+i+'卷'])
         setTimeout(()=>window.__iwriteResolve(id,true,{message:{content:JSON.stringify({items})}}),25)
         return real({kind:'invoke',id:0,method:'assistant',args:['has',args[1]]})
       }
       const ref=req.messages.at(-1).content.match(/iwrite:\/\/ref\/[0-9a-f]+/)?.[0]
       const message=req.messages.at(-1).content==='请配色'?
         {content:'',tool_calls:[{id:'p1',type:'function',function:{name:'suggest_theme',arguments:real({name:'松风',paper:'#e0ecea',ink:'#254035'})}}]}:
         ref?{content:'',tool_calls:['read_draft','suggest_material'].map((name,i)=>({
         id:'call'+i,type:'function',function:{name,arguments:JSON.stringify(i?{ref,title:'气象',text:'明日有雨'}:{ref})}
       }))}:{content:req.tools?'第一章提到明天有雨。':'收到。<img src=x onerror=alert(1)>'}
       setTimeout(()=>window.__iwriteResolve(id,true,{message}),25)
       return real({kind:'invoke',id:0,method:'assistant',args:['has',args[1]]})
     }
     JSON.stringify=local
     return JSON.stringify===local
   })
   assert.equal(fake,true,'Bridge not intercepted. Never run test against public endpoint.')
   await act('panel')
   await p.dragAndDrop('.chapter button:first-child','#prompt')
   await p.waitForSelector('#refList button')
   await p.fill('#prompt','天气如何？');await chat('send')
   await click('.message:last-child button')
   await p.waitForSelector('#proposal')
   assert.equal(await p.inputValue('#proposal'),'明日有雨')
   await click('dialog button.submit');await p.waitForFunction(()=>document.querySelector('#messages').innerText.includes('已存入'))
   const requests=await p.evaluate(()=>window.attempts)
   assert.equal(requests.length,2)
   assert.doesNotMatch(JSON.stringify(requests[0]),/隔离样本|offlineTestKeyOnly/)
   assert.match(JSON.stringify(requests[1]),/隔离样本/)
   await shot('chat-desk')
   await chat('role');await chat('new');await p.fill('#threadName','小夏');await p.fill('#persona','短句回复')
   await p.selectOption('#proactive','15');await click('dialog button.submit')
   await p.fill('#prompt','今天星期几？');await chat('send')
   await p.waitForFunction(()=>document.querySelector('#messages').innerText.includes('收到'))
   assert.equal(await p.locator('#messages img').count(),0)
   assert.doesNotMatch(JSON.stringify(await p.evaluate(()=>window.attempts.at(-1))),/tools|隔离样本|天气如何/)
   await p.waitForFunction(()=>document.querySelector('[data-chat=send]').textContent==='发送')
   await shot('role-desk')
   await p.bringToFront()
   await p.evaluate(()=>{
     const now=Date.now
     window.advance=ms=>{Date.now=()=>now()+ms;window.checkProactive()}
     Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>true})
     window.advance(14*60000)
   })
   assert.equal(await p.evaluate(()=>window.attempts.length),3)
   await p.evaluate(()=>window.advance(16*60000))
   await p.waitForFunction(()=>window.attempts.length===4&&document.querySelector('[data-chat=send]').textContent==='发送')
   await p.evaluate(()=>window.advance(32*60000))
   await p.waitForTimeout(170)
   assert.equal(await p.evaluate(()=>window.attempts.length),4)
   assert.equal(await p.evaluate(()=>window.attempts.at(-1).tools),undefined)
   console.log('PASS foreground proactive prompt after 15 min; no repeat before a reply')
   await chat('assistant')
   await act('tools');await act('tune');await act('privacy')
   await p.check('#previewAI');await act('dismiss')
   await p.fill('#prompt','请配色');await chat('send')
   await p.waitForSelector('[data-act=agreeRequest]')
   assert.equal(await p.evaluate(()=>window.attempts.length),4)
   await act('agreeRequest')
   await p.waitForFunction(()=>window.attempts.length===5)
   await act('agreeRequest')
   await p.getByText('预览配色 · 松风',{exact:true}).click()
   assert.equal(await p.inputValue('#pairPaper'),'#e0ecea')
   assert.equal(await p.getAttribute('html','data-skin'),'dark')
   await act('savePair')
   await p.waitForFunction(()=>document.documentElement.dataset.skin.startsWith('pair'))
   console.log('PASS theme MCP, per-request preview and explicit save')
   await chat('role')
   await p.selectOption('#thread',{label:'小夏'})
   await chat('close')
   const base=path.join(tmp,'旧稿'),vol=path.join(base,'故事','番外')
   fs.mkdirSync(vol,{recursive:true})
   for(const [name,ext] of [['10','docx'],['2','doc']])fs.copyFileSync('test-results/YinmoDemo.'+ext,path.join(vol,name+'.'+ext))
   fs.writeFileSync(path.join(base,'散稿.txt'),'待分类')
   fs.writeFileSync(path.join(base,'损坏.doc'),'invalid')
   await p.setInputFiles('#directory',base)
   await p.waitForSelector('#batch')
   assert.match(await p.innerText('#batchCounts'),/3 \/ 4 份 · 2 本 · 失败 1/)
   assert.equal(await p.locator('#batchList input[name=volume]').first().inputValue(),'番外')
   await shot('batch-preview')
   await click('#classify summary');await click('#suggestGroups')
   await p.waitForFunction(()=>document.querySelector('#group').value==='suggestion')
   assert.equal(await p.locator('#batchList input[name=book]').first().inputValue(),'整理样本')
   assert.doesNotMatch(JSON.stringify(await p.evaluate(()=>window.attempts.at(-1))),/山路延伸|茶香|待分类|明天有雨|offlineTestKeyOnly/)
   await p.selectOption('#group','tree')
   await click('#batch button.submit')
   await p.waitForSelector('#batch',{state:'hidden'})
   await act('switchBooks')
   await p.waitForFunction(()=>document.querySelectorAll('.manuscript').length===3)
   await click('.manuscript[aria-current=true]')
   console.log('PASS guide, current book, local help, native key save, drag hash, MCP read + approval, role isolation, DOC/DOCX/TXT import')
   await app.close()
   const dir=path.join(tmp,'YinmoWriter')
   for(const pattern of [/^api-.*\.bin$/,/^chat-.*\.bin$/,/^library\.ym$/]){
     const file=fs.readdirSync(dir).find(f=>pattern.test(f))
     assert.ok(file)
     assert.doesNotMatch(fs.readFileSync(path.join(dir,file),'utf8'),/小夏|如何批量|隔离样本|offlineTestKeyOnly/)
   }
   app=await launch();p=app.page;p.setDefaultTimeout(5000)
   await act('chat');await p.waitForSelector('#prompt')
   assert.match(await p.innerText('#messages'),/今天星期几/)
   await chat('assistant');assert.match(await p.innerText('#messages'),/天气如何/)
   await chat('key');await act('forget');await act('go')
   await p.waitForFunction(()=>document.querySelector('#chatState').innerText.includes('未设置'))
   assert.equal(fs.readdirSync(dir).some(f=>f.startsWith('api-')),false)
   assert.deepEqual(errors,[])
   console.log('PASS restart, encrypted chat persistence, credential removal')
 }catch(e){
   await shot('chat-failure').catch(()=>{})
   console.error(await p.evaluate(()=>[document.querySelector('#notice')?.innerText,document.body.innerText.slice(-160)]).catch(()=>{}))
   throw e
 }finally{await app.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
