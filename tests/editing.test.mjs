import test from 'node:test'
import assert from 'node:assert/strict'
import {History} from '../web/editing.mjs'
import {validBold,typeset,layout,lineBreak,spliceBold,formatState,difference,remapBold} from '../web/formatting.mjs'
import {blank,addBook,derive,edit,pack,unpack,validate,txt} from '../web/core.mjs'

test('incremental keyboard and IME edits form groups, commands and pauses are boundaries',()=>{
 const h=new History()
 const add=(a,b,time,type='insertText')=>h.record({text:a,start:a.length,end:a.length},{text:b,start:b.length,end:b.length},type,time)
 add('','雨',0);add('雨','雨停',100);add('雨停','雨停。',300)
 add('雨停。','雨停。云',400);add('雨停。云','雨停。云散',2100)
 add('雨停。云散','雨停。云散了',2150,'insertFromPaste')
 assert.equal(h.step().text,'雨停。云散')
 assert.equal(h.step().text,'雨停。云')
 assert.equal(h.step().text,'雨停。')
 assert.equal(h.step().text,'')
 assert.equal(h.step(true).text,'雨停。')
 add('雨停。','雨停。明',2600)
 assert.equal(h.step(true),undefined)
 const k=new History()
 k.record({text:'abc',start:3,end:3},{text:'ab',start:2,end:2},'deleteContentBackward',0)
 k.record({text:'ab',start:2,end:2},{text:'a',start:1,end:1},'deleteContentBackward',100)
 assert.equal(k.step().start,3)
})
test('paragraph, Enter and one-click options are independent and idempotent',()=>{
 const s=layout({})
 assert.equal(lineBreak(s),'\n')
 assert.equal(lineBreak({...s,enterBlank:true,enterIndent:true}),'\n\n　　')
 assert.equal(typeset(' 我 是 谁 \r\n\r\nHello World',s),'　　我是谁\n　　Hello World')
 const allOff={trimSpaces:false,trimBlank:false,indent:false,blank:false}
 const before='  甲  乙\n\n\n丙\n  '
 assert.equal(typeset(before,allOff),before)
 for(let i=0;i<16;i++){
   const o={trimSpaces:i&1,trimBlank:i&2,indent:i&4,blank:i&8}
   const result=typeset(before,o)
   assert.equal(typeset(result,o),result)
 }
 assert.deepEqual(layout({layout:{left:12,right:-4}}),{...s,left:10})
})
test('formatting, identical letters and edits outside the app keep bold offsets aligned',()=>{
 const s={text:'风 雨\n\n星月',bold:[[2,3],[5,7]],start:5,end:7}
 const result=formatState(s,layout({}))
 assert.deepEqual(result.bold,[[3,4],[7,9]])
 assert.equal(result.text.slice(result.start,result.end),'星月')
 assert.deepEqual(spliceBold([[0,4]],1,2,1,false),[[0,1],[2,4]])
 assert.deepEqual(spliceBold([[0,1],[2,4]],1,2,1,true),[[0,4]])
 assert.deepEqual(difference('哈哈','哈哈哈',1,1),[1,1,1])
 assert.deepEqual(remapBold('习作','春天的习作',[[0,2]]),[[3,5]])
 for(const bad of [[[0,2],[1,2]],[[0,3]],[[-1,1]],[[0,0]],'bad',[[0,1,2]]])assert.equal(validBold(bad,'甲乙'),false)
})
test('vault and snapshot store spans, TXT stays clean and legacy art retires',async()=>{
 const db=blank();addBook(db,'一册')
 const [book,,row]=db.rows
 edit(db,book,{coverStyle:3})
 edit(db,row,{text:'晴🌙',bold:[[1,3]]})
 edit(db,row,{text:'天晴🌙'},true)
 validate(db.rows)
 const password='editor-unit-only'
 const {vault}=await unpack(password,await pack(await derive(password),db))
 const chapter=vault.rows[2]
 assert.deepEqual(chapter.bold,[[2,4]])
 assert.deepEqual(chapter.history[0].bold,[[1,3]])
 assert.equal(txt(vault.rows,chapter),'\ufeff第一章\r\n\r\n天晴🌙')
 assert.equal(vault.rows[0].coverStyle,3)
})
