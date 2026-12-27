import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,uid,edit,insert,addBook,derive,merge,pack,unpack} from '../web/core.mjs'
import {compact,expand,revisionStore} from '../web/revisions.mjs'
import {anthology} from '../web/workbench.mjs'
import {respond} from '../web/agent.mjs'
import {palette,presets} from '../web/palette.mjs'
import {addTime,addCount,report} from '../web/journal.mjs'
import {scoped,checkScope} from '../web/sync.mjs'

test('selective account grants exclude other manuscripts, including reparented rows',()=>{
 const db=blank(),v=addBook(db,'A'),w=addBook(db,'B')
 const grant=[v.parent],r=db.rows.at(-1)
 assert.equal(scoped(db.rows,grant).length,3)
 assert.deepEqual(scoped(db.rows,[]),[])
 assert.throws(()=>checkScope(db.rows,[{...r,parent:v.id}],grant))
 assert.throws(()=>checkScope(db.rows,[{...db.rows[2],parent:w.id}],grant))
 checkScope(db.rows,[{...db.rows[2],text:'new'}],grant)
 const next=structuredClone(db)
 edit(next,next.rows[2],{text:'edited'})
 assert.deepEqual(merge(db.rows,[next.rows[2]]),merge(db.rows,next.rows))
})

test('old YM upgrades, 1.2M Chinese characters, daily rollback and isolated revision writes',async()=>{
 const storage=new Map(),writes=[]
 const io=async(op,batch)=>{
   if(op==='get')return batch.map(id=>[id,storage.get(id)])
   if(op==='put'){writes.push(batch.length);for(const [k,v] of batch)storage.set(k,v)}
   if(op==='sweep'){for(const key of storage.keys())if(!batch.includes(key))storage.delete(key)}
 }
 const db=blank(),v=addBook(db,'版本测试',false),keys=await derive('test-only-pass-2026')
 let day=1700000000000
 const store=revisionStore(io,()=>day)
 const legacy=await pack(keys,db)
 assert.deepEqual((await store.open('test-only-pass-2026',legacy)).vault,db)
 for(let i=0;i<600;i++){
   const chapter=insert(db,'chapter','章节 '+i,v.id,'测'.repeat(2000))
   for(let j=0;j<6;j++)edit(db,chapter,{text:String.fromCharCode(0x4e00+j)+'试'.repeat(1999)},true)
 }
 assert.ok(Buffer.byteLength(JSON.stringify(db))>24*1024*1024)
 let raw=await store.stage(keys,db);await store.committed()
 const old=store.points()[0]
 assert.equal(writes.reduce((a,b)=>a+b,0),602)
 writes.length=0
 const book=db.rows.at(-1)
 for(let i=0;i<9;i++){
   day+=86400000;edit(db,book,{text:'过了一天'+i},true)
   raw=await store.stage(keys,db);await store.committed()
 }
 assert.deepEqual(writes,Array(9).fill(1))
 assert.equal(store.points().length,7)
 const {vault}=await revisionStore(io).open('test-only-pass-2026',raw)
 assert.deepEqual(vault,db)
 assert.equal((await store.loadRows(keys,store.points()[1].ids)).at(-1).text,'过了一天7')
 assert.ok(!raw.includes('过了一天'))
 assert.equal(old.ids.length,602)
 const first=store.points()[0].ids[0]
 storage.delete(first)
 await assert.rejects(revisionStore(io).open('test-only-pass-2026',raw))
})
test('history patches round trip emoji, deletions, combinations and line breaks',()=>{
 const row={text:'a🙃b',history:['a😏b','', '问\n题','x\n问\n题','x\n问','x\n问😀'].map(text=>({text}))}
 assert.deepEqual(expand(JSON.parse(JSON.stringify(compact(row)))),row)
})
test('anthology ordering, optional headers, BOM and Windows newlines',()=>{
 const rows=[{title:'乙',text:'二\r\n三'},{title:'甲',text:'一'}]
 assert.equal(anthology(rows,true,false),'\ufeff乙\r\n\r\n二\r\n三\r\n\r\n甲\r\n\r\n一')
 assert.equal(anthology(rows,false,false),'\ufeff二\r\n三\r\n\r\n一')
 assert.throws(()=>anthology([]))
})
test('journaling across midnight and calendar year, filtering and pasted deltas',()=>{
 const db=blank(),at=new Date(2026,0,1,0,0,1)
 addTime(db,3000,+at,'a');addCount(db,22,+at,'a','insertFromPaste')
 addCount(db,-3,+at,'a');addCount(db,10,+at,'b')
 assert.equal(report(db.journal,'a','year',at).net,19)
 assert.equal(report(db.journal,'a','year',at).total.pasted,22)
 assert.equal(report(db.journal,'','week',at).total.ms,3000)
 assert.equal(report(db.journal,'','week',at).best,2)
 assert.equal(report(db.journal,'','year',at).total.ms,1000)
})
test('theme MCP can propose without manuscript access and cannot inject CSS or change the theme',async()=>{
 for(const [name,paper,ink] of Object.values(presets))assert.ok(palette({name,paper,ink}))
 assert.throws(()=>palette({name:'色',paper:'url(unsafe)',ink:'#121212'}))
 assert.throws(()=>palette({name:'色',paper:'#121212',ink:'#121212'}))
 const draft={name:'青瓷',paper:'#eefafa',ink:'#173239'}
 let calls=0
 const result=await respond({thread:{kind:'assistant',log:[{role:'user',text:'定制青瓷主题'}]},request:async body=>{
   assert.ok(body.tools.some(t=>t.function.name==='suggest_theme'))
   if(++calls===1)return {message:{tool_calls:[{id:'1',function:{name:'suggest_theme',arguments:JSON.stringify(draft)}}]}}
   return {message:{content:'请预览'}}
 }})
 assert.deepEqual(result.actions,[{type:'theme',...draft}])
})
