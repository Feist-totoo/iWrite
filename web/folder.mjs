import {extract,split} from './import.mjs'
import {un64,validate,insert,maxBytes,count} from './core.mjs'
import {importHelp,classifyNames} from './agent.mjs'

export function classify(path,mode='tree'){
 const parts=path.split('/'),title=parts.pop().replace(/\.(docx?|txt)$/i,'').slice(0,150)||'未命名'
 const book=mode==='file'?title:parts.shift()||title
 return {book:book.slice(0,100),volume:(parts.join(' / ')||'第一卷').slice(0,150),title}
}
export function compile(db,files,auto){
 const next={...db,rows:[...db.rows]},books=new Map(),volumes=new Map()
 const names=new Set(db.rows.filter(r=>r.kind==='book'&&!r.gone).map(r=>r.title))
 let chapters=0
 for(const f of files){
   if(!f.checked||f.error)continue
   const book=f.book.trim(),volume=f.volume.trim()
   if(!book||!volume)throw Error('请填好选中文件的书名和卷名')
   if(!books.has(book)){
     let name=book,n=1
     while(names.has(name))name=book+'（导入 '+n+++'）'
     names.add(name);books.set(book,insert(next,'book',name))
   }
   const b=books.get(book),key=b.id+volume
   if(!volumes.has(key))volumes.set(key,insert(next,'volume',volume,b.id))
   for(const p of split(f.text,f.title,auto)){
     if(++chapters>4000)throw Error('超过 4000 章，请分批导入或关闭分章')
     const c=insert(next,'chapter',p.title,volumes.get(key).id,p.text)
     if(chapters===1)next.current=c.id
   }
 }
 if(!chapters)throw Error('请勾选至少一份有效稿件')
 validate(next.rows)
 if(new TextEncoder().encode(JSON.stringify(next)).length>maxBytes)throw Error('导入后书库将超过 128 MiB，未写入。请减少勾选')
 return {next,summary:books.size+' 本 · '+volumes.size+' 卷 · '+chapters+' 章'}
}
export function folderUI({$,esc,modal,close,submit,toast,attempt,android,invoke,vault,apply}){
 let busy=false,group='tree'
 const picker=$('#directory')
 picker.onchange=()=>{
   const files=Array.from(picker.files,f=>({name:f.name,path:f.webkitRelativePath?.split('/').slice(1).join('/')||f.name,size:f.size,bytes:()=>f.arrayBuffer()}))
   picker.value=''
   attempt(()=>scan(files))
 }
 function start(mode='tree'){
   if(busy)return toast('正在读取文件夹')
   group=mode
   modal('按目录导入','<p>'+importHelp+'</p><div class="folder-example">选中「存稿」文件夹<br>存稿 / 长篇 A / 番外 / 雨天.docx<br>→ 书《长篇 A》 · 卷「番外」 · 章「雨天」</div><p>根目录的散稿按文件名建书。最多 1000 份，单个文件不超过 32 MB。不会移动或改写原件。</p><button class="primary" data-act="chooseDir">选择文件夹</button>',{
     chooseDir:async()=>{
       close()
       if(!android)return picker.click()
       try{await scan(await invoke('folder'))}catch(e){toast(e.message==='limit'?'目录过大，请选一个子目录':'无法打开目录，请选择本机可读文件夹')}
       finally{await invoke('release')}
     }
   })
 }
 async function scan(list){
   if(busy||!list.length)return
   const db=vault()
   const files=list.filter(f=>/\.(docx?|txt)$/i.test(f.name)&&!f.path.split('/').some(n=>!n||n.startsWith('.')||n.startsWith('~$')||n.includes('\\')))
     .sort((a,b)=>a.path.localeCompare(b.path,'zh-CN',{numeric:true}))
   if(!files.length||files.length>1000)return toast('请选择含 1 至 1000 份 Word 或 TXT 的目录')
   busy=true
   modal('本机读取','<p id="scanText">准备提取文字…</p>')
   const progress=$('#scanText'),seen=new Set(db.rows.filter(r=>!r.gone&&r.kind==='chapter').map(r=>r.text))
   let bytes=0
   try{
     for(const [i,f] of files.entries()){
       if(!progress.isConnected||db!==vault())return
       progress.textContent=(i+1)+' / '+files.length+'　'+f.name
       if(i%10===0)await new Promise(r=>setTimeout(r,5))
       try{
         if(f.size>32*1024*1024)throw Error('超过 32 MB')
         const data=android?un64(await invoke('file',f.token)):new Uint8Array(await f.bytes())
         const text=extract(f.name,data)
         bytes+=new TextEncoder().encode(text).length
         f.text=text;f.duplicate=seen.has(text);seen.add(text)
         f.checked=!f.duplicate;f.words=count(text)
       }catch(e){f.error=/[\u4e00-\u9fff]/.test(e.message)?e.message:'读取失败，请另存为 DOCX'}
       if(bytes>maxBytes){if(progress.isConnected)close();return toast('提取的文字已超过 128 MiB，请分批导入')}
     }
     if(progress.isConnected&&vault()===db)preview(files,db)
   }finally{busy=false}
 }
 function preview(files,db){
   modal('核对分类','<form id="batch"><select aria-label="分类方式" id="group"><option value="tree">首层目录为书，子目录为卷</option><option value="file">文件名为书，目录为卷</option></select><p>同名分组会合在一起。与书库重名时新建副本。全文相同的文件默认跳过。</p><details id="classify"><summary>可选 · 用 DeepSeek 建议分类</summary><p>只发送勾选文件的相对目录名、文件名及序号，不发送正文。名称可能包含私人信息。每次最多 60 份，按调用计费。结果会替换下方书名和卷名，可修改或切换规则重置。</p><button type="button" id="suggestGroups">同意发送名称并生成建议</button></details><div id="batchList"></div><label><input type="checkbox" id="divide" checked> 按“第 X 章”自动分章</label><p id="batchCounts"></p>'+submit('确认导入')+'</form>',{},async()=>{
     if(db!==vault())throw Error('书库已变化，请重新选择')
     if($('#suggestGroups').disabled)throw Error('请等待分类结果')
     const {next,summary}=compile(db,files,$('#divide').checked)
     close();await apply(next);toast('已导入 '+summary)
   })
   const root=$('#batchList')
   function stats(){
     const selected=files.filter(f=>f.checked)
     $('#batchCounts').textContent='已选 '+selected.length+' / '+files.length+' 份 · '+new Set(selected.map(f=>f.book.trim())).size+' 本 · 失败 '+files.filter(f=>f.error).length+' 份'
     $('#batch .submit').disabled=!selected.length
   }
   function draw(){
     root.innerHTML=files.map((f,i)=>{
       Object.assign(f,classify(f.path,$('#group').value))
       return '<div data-index="'+i+'">'+(f.error?'<p>'+esc(f.path)+' · '+esc(f.error)+'</p>':'<label><input type="checkbox" '+(f.checked?'checked':'')+'> '+esc(f.path)+' · '+f.words+' 字'+(f.duplicate?' · 全文重复':'')+'</label><div class="row"><input aria-label="书名" name="book" maxlength="100" value="'+esc(f.book)+'"><input aria-label="卷名" name="volume" maxlength="150" value="'+esc(f.volume)+'"></div>')+'</div>'
     }).join('')
     stats()
   }
   root.oninput=e=>{
     const f=files[e.target.closest('[data-index]').dataset.index]
     if(e.target.type==='checkbox')f.checked=e.target.checked
     else f[e.target.name]=e.target.value
     stats()
   }
   $('#group').value=group;$('#group').onchange=draw;draw()
   const ask=$('#suggestGroups'),rule=$('#group')
   ask.onclick=async()=>{
     if(ask.disabled)return
     const chosen=files.filter(f=>f.checked)
     if(!chosen.length||chosen.length>60)return toast('请勾选 1 到 60 个文件')
     const label=ask.innerText
     ask.disabled=true;rule.disabled=true;root.inert=true;ask.textContent='正在生成分类…'
     try{
       if(!await invoke('has'))return toast('请先通过「更多 → DeepSeek 设置」配置密钥')
       const plan=await classifyNames(chosen,body=>invoke('request',JSON.stringify(body)))
       if(!root.isConnected)return
       for(const {i,book,volume} of plan)Object.assign(chosen[i],{book,volume})
       const option=new Option('DeepSeek 建议 · 请核对','suggestion',false,true)
       rule.querySelector('[value=suggestion]')?.remove()
       option.disabled=true;rule.add(option);rule.value='suggestion'
       root.querySelectorAll('[data-index]').forEach(el=>{
         const f=files[Number(el.dataset.index)]
         if(f.checked)for(const n of ['book','volume'])el.querySelector('[name='+n+']').value=f[n]
       })
       $('#classify').open=false;stats();toast('已填入分类建议，请核对后再导入')
     }catch(e){if(root.isConnected)toast(({'401':'密钥无效','402':'余额不足',size:'名称太长，请减少勾选'})[e.message]||'未取得完整建议，原分类已保留')}
     finally{root.inert=false;ask.disabled=false;ask.textContent=label;rule.disabled=false}
   }
 }
 return start
}
