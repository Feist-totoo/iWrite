import test from 'node:test'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {draftArchive} from '../web/export.mjs'

test('ZIP preserves duplicate and unsafe titles, branches and blank chapters without deleted text',()=>{
  const rows=[
    {id:1,kind:'book',title:'../书',parent:null},
    {id:2,kind:'volume',title:'CON',parent:1},
    {id:3,kind:'volume',title:'CON',parent:1},
    {id:4,kind:'chapter',title:'章节',text:'正文🌊',parent:2,rev:'a'},
    {id:5,kind:'chapter',title:'章节',text:'',parent:2,rev:'b'},
    {id:6,kind:'chapter',title:'章节',text:'另一卷',parent:3,rev:'c'},
    {id:7,kind:'chapter',title:'旧稿',text:'删除',parent:2,gone:true},
    {id:8,kind:'material',title:'笔记',text:'素材',parent:1},
    {id:9,kind:'volume',title:'删除卷',parent:1,gone:true},
    {id:10,kind:'chapter',title:'旧章',text:'不可见',parent:9}
  ]
  const result=draftArchive(rows,[...rows,{...rows[3],rev:'d',text:'分支稿'}])
  const files=unzipSync(result.data)
  assert.equal(result.count,3)
  assert.equal(result.branches,1)
  assert.deepEqual(Object.values(files).map(s=>new TextDecoder().decode(s)),['正文🌊','分支稿','','另一卷'])
  for(const name of Object.keys(files)){
    assert.equal(name.split('/').length,3)
    assert.ok(name.split('/').every(part=>/^\d+ /.test(part)))
  }
  assert.throws(()=>draftArchive([],[]),/没有/)
})
