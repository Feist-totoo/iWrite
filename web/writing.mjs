import {addTime,addCount} from './journal.mjs'
// Each device owns a monotonic clock. Restored backups use a fresh device ID.
export function mergeTimes(into,other={}){
  let changed=false
  for(const [id,n] of Object.entries(other||{})){
    if(/^[0-9a-f]{32}$/.test(id)&&Number.isSafeInteger(n)&&n>0&&n<1e14&&n>(into[id]||0)){
      into[id]=n
      changed=true
    }
  }
  return changed
}
export function duration(ms){
  const n=Math.floor(ms/1000)
  return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':')
}
const validRound=r=>r&&[r.started,r.ms,r.net,r.minutes,r.words].every(Number.isSafeInteger)
  &&r.started>0&&r.started<8.64e15&&r.ms>=0&&r.ms<1e14&&r.words>=0&&r.words<=999999&&r.minutes>=0&&r.minutes<=1440
export const idleOptions=[30,60,90,180,300]
export function progress(round){
  const {net,words,minutes,ms}=round
  const targets=[]
  if(words)targets.push(net/words)
  if(minutes)targets.push(ms/(minutes*60000))
  return targets.length?Math.max(0,Math.min(1,...targets)):null
}

export class WritingSession {
  constructor(db,clock=()=>Math.trunc(performance.now())){
    this.db=db
    db.times??={}
    this.clock=clock
    this.since=null
    this.elapsed=0
    this.idle=1000*(idleOptions.includes(db.settings?.idleSeconds)?db.settings.idleSeconds:90)
    // Persist only measured intervals, never a running wall clock. The active
    // round is local to this vault, distinct from the synced lifetime clocks.
    const {active,recent}=db.practice||{}
    this.log=db.practice={
      active:validRound(active)?active:null,
      recent:Array.isArray(recent)?recent.filter(validRound).slice(0,30):[]
    }
  }
  get round(){return this.log.active}
  get tracking(){return !!this.round}
  get net(){return this.round?.net??0}
  get paused(){return !!this.round?.paused}
  get total(){return Object.values(this.db.times).reduce((sum,v)=>sum+v,0)}
  start(words=0,minutes=0){
    const round={words,minutes,net:0,ms:0,paused:false,started:Date.now()}
    if(!validRound(round))throw Error('字数请输入 0 到 999999 的整数，分钟请输入 0 到 1440 的整数')
    this.pause()
    this.log.active=round
  }
  hold(){
    if(!this.round)return
    this.pause()
    this.round.paused=!this.round.paused
  }
  finish(){
    if(!this.round)return
    this.pause()
    this.log.recent.unshift(this.round)
    this.log.recent.length=Math.min(30,this.log.recent.length)
    this.log.active=null
  }
  tick(at=this.clock()){
    if(this.since===null)return 0
    const delta=Math.max(0,Math.min(this.end,at)-this.since)
    this.since=at>=this.end?null:at
    if(delta){
      addTime(this.db,delta,Date.now()-Math.max(0,at-this.end),this.book)
      this.elapsed+=delta
      if(this.round)this.round.ms+=delta
      const {times,device}=this.db
      times[device]=(times[device]||0)+delta
    }
    return delta
  }
  type(delta,book,type){
    if(this.paused)return
    const now=this.clock()
    this.tick(now)
    this.book=book
    addCount(this.db,delta,Date.now(),book,type)
    this.since=now
    this.end=now+this.idle
    if(this.round)this.round.net+=delta
  }
  pause(){
    const delta=this.tick()
    this.since=null
    return delta
  }
}

const symbols={Minus:'-',Equal:'=',BracketLeft:'[',BracketRight:']',Backslash:'\\',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',Backquote:'\x60'}
export const shortcuts=[...'1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ',...Object.values(symbols)].map(k=>'Alt+'+k)
export const validKey=key=>shortcuts.includes(key)
// Interpret old bindings at read time without modifying the encrypted manuscript.
export function binding(row){
  const key=row?.shortcut
  if(validKey(key))return key
  return /^(?:Ctrl|Alt|Alt\+Shift|Ctrl\+(?:Shift|M|K|J))\+[1-9]$/.test(key)?'Alt+'+key.at(-1):''
}
export function freeKey(list){
  const used=new Set(list.map(binding))
  return shortcuts.find(key=>!used.has(key))||''
}
export function keyCombo(e){
  if(e.isComposing||e.keyCode===229||e.ctrlKey||e.shiftKey||e.metaKey||e.getModifierState?.('AltGraph'))return ''
  const key=/^(Key[A-Z]|Digit[0-9])$/.test(e.code)?e.code.at(-1):symbols[e.code]
  return key?'Alt+'+key:''
}
export function matchShortcut(e,list){
  if(!e.altKey)return ''
  const combo=keyCombo(e)
  if(!combo||!list.some(r=>binding(r)===combo))return ''
  e.preventDefault()
  return e.repeat?'':combo
}
