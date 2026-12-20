import test from 'node:test'
import assert from 'node:assert/strict'
import {blank,insert} from '../web/core.mjs'
import {uri,createMcp,respond,asksImport,recent} from '../web/agent.mjs'
import {classify,compile} from '../web/folder.mjs'

const db=blank(), book=insert(db,'book','长篇'),v=insert(db,'volume','一',book.id)
const a=insert(db,'chapter','A',v.id,'下雨了。'.repeat(2000)),b=insert(db,'chapter','B',v.id,'未选章节')
const note=insert(db,'person','人名',book.id,'私密设定')
const thread={kind:'assistant',log:[{role:'user',text:'找出天气'}]}
test('MCP restricts grants per turn, pages chapters, excludes unrelated names',async()=>{
 const actions=[]
 const {manifest,rpc}=await createMcp(db.rows,[book.id],x=>actions.push(x))
 const send=(method,params)=>rpc({jsonrpc:'2.0',method,params,id:1})
 const call=async(name,args)=>(await send('tools/call',{name,arguments:args})).result
 assert.equal((await send('tools/list')).error.code,-32002)
 await send('initialize');await send('notifications/initialized')
 assert.equal((await send('tools/list')).result.tools.length,5)
 const ref=manifest[0].ref
 assert.match(ref,/^iwrite:\/\/ref\/[0-9a-f]{64}$/)
 assert.equal(ref,await uri({...book,title:'改名'}))
 const outline=JSON.parse((await call('outline',{ref})).content[0].text)
 assert.equal(outline.total,2)
 const first=JSON.parse((await call('read_draft',{ref:outline.items[0].ref})).content[0].text)
 assert.equal(first.next,4000)
 assert.equal((await call('read_draft',{ref:await uri(note)})).isError,true)
 assert.equal((await call('prepare_import',{path:'C:\\'})).isError,true)
 assert.equal((await call('search_draft',{ref,query:'雨',offset:-1})).isError,true)
 await call('prepare_import',{group:'tree'})
 await call('suggest_material',{ref,title:'天气',text:'雨'})
 assert.equal(actions[1].book,book.id);assert.equal(db.rows.length,5)
})
test('DeepSeek receives hashes, bounded authorized text, no foreign manuscript or raw id',async()=>{
 let calls=0
 const result=await respond({thread,rows:db.rows,ids:[a.id],request:async body=>{
   const raw=JSON.stringify(body)
   for(const word of ['未选章节','私密设定',a.id])assert.equal(raw.includes(word),false)
   assert.ok(raw.includes(await uri(a)))
   if(calls++===0)return {message:{tool_calls:await Promise.all([a,b].map(async r=>({id:r.title,function:{name:'read_draft',arguments:JSON.stringify({ref:await uri(r)})}})))}}
   assert.match(body.messages.at(-1).content,/未授权/)
   assert.match(body.messages.at(-2).content,/下雨了/)
   return {message:{content:'下雨'}}
 }})
 assert.equal(result.text,'下雨');assert.equal(calls,2)
})
test('role conversation has no tools, requests or manuscript references from assistant',async()=>{
 const t={kind:'role',persona:'短句',log:[],memo:'今日'}
 const reply=await respond({thread:t,proactive:true,rows:db.rows,ids:[a.id],request:async body=>{
   assert.ok(!body.tools);assert.doesNotMatch(JSON.stringify(body),/iwrite|下雨了/)
   return {message:{content:'最近好吗？'}}
 }})
 assert.equal(reply.text,'最近好吗？')
 assert.equal(recent([{role:'user',text:'x'.repeat(24000)}])[0].content.length,16000)
 assert.equal(asksImport('怎么把 Word 批量导入？'),true)
})
test('folder plan preserves nested groups, avoids existing books and skips unchecked rows',()=>{
 const f={...classify('长篇/番外/上篇/01.docx'),text:'第一章 雨\n今天\n第二章 雪\n明天',checked:true}
 const {next,summary}=compile(db,[f,{...f,checked:false}],true)
 assert.equal(next.rows[5].title,'长篇（导入 1）')
 assert.equal(next.rows[6].title,'番外 / 上篇')
 assert.equal(next.rows[7].text,'今天')
 assert.equal(summary,'1 本 · 1 卷 · 2 章')
 assert.equal(db.rows.length,5)
 assert.equal(classify('长篇/旧稿.doc','file').book,'旧稿')
 assert.throws(()=>compile(db,[{...f,book:'  '}],true))
})
test('optional filename classification is all-or-nothing, excludes content and handles',async()=>{
 const {classifyNames}=await import('../web/agent.mjs')
 const files=[{path:'番外/第1话.doc',token:'private-token',text:'测试机密'},{path:'番外/第2话.docx',text:'测试机密2'}]
 const model=items=>async request=>{
   assert.doesNotMatch(JSON.stringify(request),/private-token|测试机密/)
   assert.match(JSON.stringify(request),/番外/)
   return {message:{content:JSON.stringify({items})}}
 }
 const plan=await classifyNames(files,model([[1,'山海','续篇'],[0,'山海','开端']]))
 assert.equal(plan[1].i,0)
 await assert.rejects(classifyNames(files,model([[0,'山海','开端'],[0,'山海','卷一']])))
 await assert.rejects(classifyNames(files,model([[1,'山海','卷一']])))
 assert.equal(files[0].book,undefined)
})
test('cancelled turn stops before tool results or another request',async()=>{
 let ok=true,n=0
 await assert.rejects(respond({thread,rows:db.rows,ids:[a.id],alive:()=>ok,request:async()=>{
   ok=false;n++;return {message:{tool_calls:[{id:'id1',function:{name:'read_draft',arguments:'{}'}}]}}
 }}),/stop/)
 assert.equal(n,1)
})
