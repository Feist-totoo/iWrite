import {blank,addBook,derive,pack,unpack,uid,primary} from './core.mjs'
import {helloMessage} from './pairing.mjs'

export function privacyUI({$,desktop,esc,modal,field,pwdField,submit,close,toast,changed,db,open,link,choice,flush}){
 async function verify(){
   const code=await desktop.hello(true)
   if(code!==0)throw Error(helloMessage(code))
 }
 function overview(){
   const d=db(),books=primary(d.rows).filter(r=>r.kind==='book'&&!r.gone)
   const records=d.privateBooks??=[],s=d.settings
   modal('隐私与私密书籍',choice('lock','新建私密书籍','独立口令保护 · 本机加密 · 不同步、不生成 TXT','sealNew')+
     records.map((v,i)=>choice('key',v.alias,'输入独立口令打开','sealed'+i)).join('')+
     '<p>这里只显示代号。私密书籍不参与书库同步、明文 ZIP 或 AI 引用。普通书库的 YM 备份包含私密书籍密文，请保管好各自的口令。</p>'+
     (desktop?choice('shield','Windows Hello 打开验证 · '+(s.gate?'已开启':'已关闭'),'启动应用时验证。此选项无法隐藏普通 TXT 文件。','gate'):'')+
     '<h3>DeepSeek</h3><div class="access-list"><label><input type="checkbox" id="previewAI" '+(s.previewAI?'checked':'')+'>助手发送前预览每次请求</label></div>'+
     '<p>勾选下列书籍，禁止助手引用。已发送的内容和旧对话不会自动清除，手动粘贴的文字仍可能被发送。</p><div class="access-list">'+
     books.map(b=>'<label><input type="checkbox" data-forbid="'+b.id+'" '+(s.noAI?.includes(b.id)?'checked':'')+'>'+esc(b.title)+'</label>').join('')+'</div>'+
     link('完成','dismiss'),{
       gate:async()=>{await verify();if(db()!==d)return;s.gate=!s.gate;changed();await flush();overview()},
       sealNew:()=>enter(),...Object.fromEntries(records.map((v,i)=>['sealed'+i,()=>enter(v)]))
     })
   $('#previewAI').onchange=e=>{s.previewAI=e.target.checked;changed()}
   for(const el of document.querySelectorAll('[data-forbid]'))el.onchange=()=>{
     const set=new Set(s.noAI||[])
     if(el.checked)set.add(el.dataset.forbid);else set.delete(el.dataset.forbid)
     s.noAI=[...set];changed()
   }
 }
 function enter(record,source){
   const owner=db()
   modal(record?'打开私密书籍':'新建私密书籍','<form>'+
     (record?'<p>'+esc(record.alias)+'</p>':field('书架代号（不显示真实书名）','alias','','text','maxlength="40" required')+
       (source?'<p>将《'+esc(source.title)+'》复制到私密空间。普通原稿、已同步内容、TXT 和旧备份仍然保留。</p>':field('书名','secretName','','text','maxlength="120" required')))+
     pwdField('独立口令','secretPass','required minlength="10"')+
     (record?'':pwdField('再次输入','secretAgain','required minlength="10"'))+
     '<p>口令至少 10 位，遗忘后无法恢复。进入后暂停普通书库同步，点顶栏的锁返回。</p>'+submit(record?'打开':'创建并打开')+'</form>',{},async()=>{
       const pass=$('#secretPass').value,form=$('#secretPass')
       let entry=record,key,inner
       if(record){
         try{const state=await unpack(pass,record.raw);key=state.keys;inner=state.vault}
         catch{throw Error('口令错误或私密书籍损坏')}
       }else{
         const alias=$('#alias').value.trim(),name=source?.title||$('#secretName').value.trim()
         if(!alias||!name)throw Error('请填写代号和书名')
         if(pass.trim().length<10||pass!==$('#secretAgain').value)throw Error('请检查两次输入的口令')
         inner=blank();inner.settings.skin=owner.settings.skin;inner.settings.palettes=structuredClone(owner.settings.palettes||[])
         if(source){
           const ids=new Set([source.id])
           for(let i=0;i<2;i++)for(const r of owner.rows)if(ids.has(r.parent))ids.add(r.id)
           inner.rows=structuredClone(owner.rows.filter(r=>ids.has(r.id)))
           inner.current=inner.rows.find(r=>r.kind==='chapter'&&!r.gone)?.id
         }else addBook(inner,name)
         key=await derive(pass)
         entry={alias,id:uid(),raw:await pack(key,inner)}
       }
       if(owner!==db()||!form.isConnected)return
       inner.sync=null;inner.settings.shelfOpen=false;inner.settings.switchOpen=false
       await open({entry,key,inner,create:!record})
     })
 }
 return {overview,verify,copy:book=>enter(null,book)}
}
