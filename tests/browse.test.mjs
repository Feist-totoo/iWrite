import test from 'node:test'
import assert from 'node:assert/strict'
import {blank,addBook,count,derive,edit,merge,pack,primary,txt,uid,unpack,validate} from '../web/core.mjs'
import {indexBooks} from '../web/shelf.mjs'

test('text covers replace generated artwork without losing explicit choices on reorder',()=>{
 const db=blank()
 for(let i=0;i<11;i++)addBook(db,'书稿'+i)
 const covers=()=>indexBooks(db.rows,db,r=>count(r.text)).map(b=>b.cover)
 assert.ok(covers().every(x=>x===null))
 const books=db.rows.filter(r=>r.kind==='book')
 books.forEach((b,i)=>b.cover=i%9)
 books[1].cover=0
 assert.ok(covers().every(x=>x===null))
 edit(db,books[0],{order:2});edit(db,books[1],{order:1})
 assert.deepEqual(covers().slice(0,2),[null,null])
 edit(db,books[0],{coverStyle:1})
 assert.equal(covers()[0],1)
 edit(db,books[0],{coverStyle:null})
 assert.equal(covers()[0],null)
 validate(db.rows)
})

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
 for(const meta of [{intro:{}},{intro:'文'.repeat(4001)},{coverStyle:4},{coverStyle:'0'},{cover:-1},{cover:9},{cover:'2'},{coverChosen:'false'}])
   assert.throws(()=>validate([{...db.rows[0],...meta}]))
 validate([{...db.rows[0],intro:'文'.repeat(4000),cover:8}])
})
