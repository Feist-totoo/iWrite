import {journalView} from './journal.mjs'
import {duration,progress,idleOptions} from './writing.mjs'

const signed=n=>(n>0?'+':'')+n
const text=(el,value)=>{if(el&&el.textContent!==value)el.textContent=value}
const when=ms=>new Date(ms).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
const goalLabel=r=>[r.words?r.words+' 字':'',r.minutes?r.minutes+' 分钟':''].filter(Boolean).join(' · ')

export function practiceUI({$,session:s,modal,close,changed,toast,confirmBox,editor,tick,esc}){
 const running=$('#running'),footer=running.parentElement
 let shown=false
 function render(){
   const r=s.round,ratio=r?progress(r):null
   const state=s.paused?'已暂停':s.since!==null?'计时中':'等待输入'
   footer.classList.toggle('recording',!!r)
   running.classList.toggle('held',s.paused)
   running.title='写作统计 · '+state+'（Ctrl+Shift+E）'
   if(r){
     const label=s.paused?'已暂停':ratio===1?'已达标':s.since===null?'待输入':'本轮'
     text(running,label+'　'+duration(r.ms)+(r.minutes?' / '+r.minutes+' 分':'')+'　'+signed(r.net)+(r.words?' / '+r.words:'')+' 字')
     if(ratio===1&&!shown&&!r.notified){
       r.notified=true
       toast('已达成本轮目标，继续写作会继续记录')
       changed()
     }
     shown=ratio===1
   }else{
     shown=false
     text(running,'本次 '+duration(s.elapsed)+'　累计 '+duration(s.total))
   }
   if(!$('#practice'))return
   text($('#elapsed'),duration(s.elapsed))
   text($('#total'),duration(s.total))
   text($('#state'),state)
   if(!r)return
   text($('#net'),signed(r.net)+' 字')
   text($('#roundTime'),duration(r.ms))
   text($('#speed'),r.ms>=60000?'平均 '+Math.max(0,Math.round(r.net*3600000/r.ms))+' 字 / 小时':'满 1 分钟显示时速')
   if(r.words)$('#wordProgress').value=Math.max(0,r.net)
   if(r.minutes)$('#timeProgress').value=r.ms
   text($('#roundStatus'),ratio===1?'已达标':s.paused?'计时和字数已暂停':'净增字数')
 }
 function back(){
   changed();close();tick()
   editor.focus({preventScroll:true})
 }
 function stats(){
   const r=s.round
   const last=s.log.recent[0]
   const history=last?'<details class="round-log"><summary>最近记录 · '+s.log.recent.length+' 轮</summary>'+
     s.log.recent.map(item=>'<div><time>'+when(item.started)+'</time><span>'+duration(item.ms)+'</span><b>'+signed(item.net)+' 字</b>'+
       (goalLabel(item)?'<small>目标 '+goalLabel(item)+(progress(item)===1?'　已达标':'')+'</small>':'')+'</div>').join('')+'</details>':''
   const target=(id,value,limit,label)=>'<label>'+label+'<input id="'+id+'" type="number" inputmode="numeric" min="0" max="'+limit+'" step="1" placeholder="不限" value="'+(value||'')+'"></label>'
   const metric=(title,id)=>'<div><small>'+title+'</small><b id="'+id+'"></b></div>'
   const head='<div id="practice"><div class="practice-summary">'+metric('本次写作','elapsed')+metric('累计写作','total')+'</div>'+
     '<div class="practice-line"><span id="state"></span><label>停笔<select id="idleSeconds">'+idleOptions.map(n=>'<option value="'+n+'" '+(n*1000===s.idle?'selected':'')+'>'+n+' 秒</option>').join('')+'</select>自动暂停</label></div>'
   const active=r?'<div class="round-metrics"><div><small id="roundStatus"></small><b id="net"></b>'+
     (r.words?'<progress id="wordProgress" aria-label="字数进度" max="'+r.words+'"></progress><small>目标 '+r.words+' 字</small>':'')+'</div>'+
     '<div><small>本轮时长</small><b id="roundTime"></b>'+
     (r.minutes?'<progress id="timeProgress" aria-label="时长进度" max="'+r.minutes*60000+'"></progress><small>目标 '+r.minutes+' 分钟</small>':'')+'</div></div>'+
     '<div class="practice-line"><small id="speed"></small><button type="button" class="link" data-act="reset">重置本轮</button></div>'+
     '<div class="round-actions"><button data-act="stop">结束并保存</button><button class="primary" data-act="hold">'+(s.paused?'继续记录':'暂停记录')+'</button></div>':
     '<h3>本轮目标</h3><form><div class="round-fields">'+target('targetWords',last?.words,999999,'净增字数')+target('targetMinutes',last?.minutes,1440,'写作分钟')+'</div>'+
     '<div class="presets"><button type="button" data-preset="500,15">500 字 · 15 分</button><button type="button" data-preset="1000,30">1000 字 · 30 分</button><button type="button" data-preset=",">不限</button></div>'+
     '<p>输入正文开始计时，切到后台自动暂停。开启记录后才计算净增字数，删除会扣减。</p>'+
     '<button type="submit" class="submit primary" data-act="track">开始本轮记录</button></form>'
   modal('写作统计',head+active+'<button class="link" data-act="journal">长期统计 · 周 / 月 / 年</button>'+history+'</div>',{
     journal:()=>journalView({db:s.db,modal,esc,duration,back:stats}),
     hold:()=>{s.hold();if(s.paused){changed();stats()}else back()},
     stop:()=>{s.finish();changed();close();tick();toast('本轮已保存 · '+duration(r.ms)+' · '+signed(r.net)+' 字')},
     reset:()=>confirmBox('重置本轮？','本轮字数和计时将归零，目标与累计时长保留。',()=>{
       s.start(r.words,r.minutes);changed();stats()
     },'重置')
   },()=>{
     s.start(Number($('#targetWords').value),Number($('#targetMinutes').value))
     back()
   })
   $('#idleSeconds').onchange=e=>{
     s.pause()
     s.idle=Number(e.target.value)*1000
     s.db.settings.idleSeconds=s.idle/1000
     changed();tick()
   }
   for(const b of $('#practice').querySelectorAll('[data-preset]'))b.onclick=()=>{
     const [words,minutes]=b.dataset.preset.split(',')
     $('#targetWords').value=words;$('#targetMinutes').value=minutes
   }
   tick()
 }
 return {render,stats}
}
