import test from 'node:test'
import assert from 'node:assert/strict'
import {blank,addBook,count,derive,edit,merge,pack,primary,txt,uid,unpack,validate} from '../web/core.mjs'
import {indexBooks} from '../web/shelf.mjs'

test('optional intros and jackets survive encrypted backup, independent edits and old rows',async()=>{
 const source=blank()
 addBook(source,'夜行线')
 delete source.rows[0].cover
 const chapter=source.rows[2]
 edit(source,chapter,{text:'正文三字'})
 const password='ink-browse-qa-test'
 const key=await derive(password)
 const legacy=(await unpack(password,await pack(key,source))).vault
 assert.equal(legacy.rows[0].intro,undefined)
 const second=structuredClone(legacy)
 second.device=uid()
 edit(legacy,legacy.rows[0],{intro:'书籍简介',cover:7})
 edit(second,second.rows[1],{intro:'分卷简介'})
 edit(second,second.rows[2],{intro:'章节简介'})
 legacy.rows=merge(legacy.rows,second.rows)
 const raw=await pack(key,legacy)
 assert.doesNotMatch(raw,/简介/)
 const {vault}=await unpack(password,raw)
 const rows=primary(vault.rows),book=rows.find(r=>r.kind==='book')
 assert.equal(book.cover,7)
 assert.deepEqual(rows.map(r=>r.intro).sort(),['分卷简介','书籍简介','章节简介'].sort())
 assert.equal(indexBooks(rows,vault,r=>count(r.text))[0].words,4)
 assert.doesNotMatch(txt(rows,book),/简介/)
 assert.match(txt(rows,book),/正文三字/)
})

test('concurrent edits to a synopsis and chapter preserve both heads',()=>{
 const a=blank()
 addBook(a,'远山')
 const b=structuredClone(a)
 b.device=uid()
 edit(a,a.rows[2],{intro:'第一幕'})
 edit(b,b.rows[2],{text:'另一端续写'})
 const chapters=merge(a.rows,b.rows).filter(r=>r.kind==='chapter')
 assert.equal(chapters.length,2)
 assert.ok(chapters.some(r=>r.intro==='第一幕'))
 assert.ok(chapters.some(r=>r.text==='另一端续写'))
})

test('reject invalid cover slots and malformed or oversized introductions',()=>{
 const db=blank()
 addBook(db,'海灯')
 for(const meta of [{intro:{}},{intro:'文'.repeat(4001)},{cover:-1},{cover:9},{cover:'2'}])
   assert.throws(()=>validate([{...db.rows[0],...meta}]))
 validate([{...db.rows[0],intro:'文'.repeat(4000),cover:8}])
})
