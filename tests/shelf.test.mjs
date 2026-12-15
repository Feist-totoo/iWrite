import test from 'node:test'
import assert from 'node:assert/strict'
import {indexBooks} from '../web/shelf.mjs'
import {blank,addBook,insert,primary,count} from '../web/core.mjs'

test('shelf counts visible manuscripts only and recalls the last chapter for each book',()=>{
 const db=blank(),v=addBook(db,'初雪'),first=db.current
 db.rows.find(r=>r.id===first).text='风雪'
 const second=insert(db,'chapter','归途',v.id,'回家了')
 second.at+=500
 insert(db,'person','阿七',v.parent,'角色笔记')
 insert(db,'material','北风',v.parent,'未使用素材')
 const gone=insert(db,'volume','删去',v.parent)
 insert(db,'chapter','隐去',gone.id,'回收站内容')
 gone.gone=true
 const other=addBook(db,'南岸')
 db.settings.lastChapter={[v.parent]:first}
 db.settings.pins={[other.parent]:true}
 const books=()=>indexBooks(primary(db.rows),db,r=>count(r.text))
 assert.equal(books().length,2)
 const [a,b]=books()
 assert.deepEqual([a.volumes,a.chapters,a.words,a.last.id,b.saved],[1,2,5,first,true])
 db.rows.find(r=>r.id===first).gone=true
 assert.equal(books()[0].last.id,second.id)
 db.rows.find(r=>r.id===v.parent).gone=true
 assert.equal(books().length,1)
})
