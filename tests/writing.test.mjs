import test from 'node:test'
import assert from 'node:assert/strict'
import {matchShortcut,binding,validKey,freeKey,mergeTimes,WritingSession} from '../web/writing.mjs'
test('idle limit, pause, optional net edits and monotonic merged totals',()=>{
 let now=0
 const device='a'.repeat(32), peer='b'.repeat(32),db={device}
 const s=new WritingSession(db,()=>now)
 s.type(10);now=500;s.pause();now=10000;s.tick()
 assert.equal(s.elapsed,500);assert.equal(s.net,0)
 s.tracking=true;s.type(6);s.type(-4);now=500000;s.tick()
 assert.equal(s.net,2);assert.equal(s.elapsed,90500)
 const times={[device]:20,[peer]:2000}
 assert.ok(mergeTimes(db.times,times));assert.ok(!mergeTimes(db.times,times))
 assert.equal(new WritingSession(db).total,92500)
})
test('Alt single keys, old bindings, repeats and IME',()=>{
 const list=[{shortcut:'Ctrl+M+1'},{shortcut:'Alt+K'},{shortcut:'Alt+;'}]
 assert.equal(binding(list[0]),'Alt+1')
 assert.equal(freeKey(list),'Alt+2')
 for(const k of ['Alt+F4','Alt+Tab','Ctrl+1','Alt+Shift+1','Alt+Space'])assert.ok(!validKey(k))
 const down=(code,flags={})=>matchShortcut({code,altKey:true,preventDefault(){},...flags},list)
 assert.equal(down('KeyK'),'Alt+K')
 assert.equal(down('Digit1'),'Alt+1')
 assert.equal(down('Semicolon'),'Alt+;')
 for(const flag of ['repeat','isComposing','ctrlKey','shiftKey','metaKey'])assert.equal(down('KeyK',{[flag]:true}),'')
 assert.equal(down('KeyK',{altKey:false}),'')
})
