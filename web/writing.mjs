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
export class WritingSession {
  constructor(db,clock=()=>Math.trunc(performance.now())){
    this.db=db
    db.times??={}
    this.clock=clock
    this.since=null
    this.elapsed=0
    this.tracking=false
    this.net=0
    this.idle=90000
  }
  tick(at=this.clock()){
    if(this.since===null)return 0
    const delta=Math.max(0,Math.min(this.end,at)-this.since)
    this.since=at>=this.end?null:at
    if(delta){
      this.elapsed+=delta
      const {times,device}=this.db
      times[device]=(times[device]||0)+delta
    }
    return delta
  }
  type(delta){
    const now=this.clock()
    this.tick(now)
    this.since=now
    this.end=now+this.idle
    if(this.tracking)this.net+=delta
  }
  pause(){
    const delta=this.tick()
    this.since=null
    return delta
  }
  get total(){return Object.values(this.db.times).reduce((sum,v)=>sum+v,0)}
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
