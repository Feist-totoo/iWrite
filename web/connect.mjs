import {lanIP,credentials} from './core.mjs'
import {pairingCode,qrImage,helloMessage,authorize,resetAccount,scanCamera} from './pairing.mjs'

export function createConnectionUI({
  $,dlg,desktop,android,modal,close,esc,field,pwdField,submit,link,icon,bindPwdFeedback,toast,
  db,automatic,flush,changed,quick,scanner,status,resetStatus
}){
  const action=(id,text,symbol='',cls='')=>'<button type="button" class="connect-btn '+cls+'" data-act="'+id+'">'+(symbol?icon(symbol):'')+text+'</button>'
  const note=text=>'<p>'+text+'</p>'
  const row=(a,b)=>'<div class="connect-row"><span>'+a+'</span>'+b+'</div>'
  const back=()=>action('back','返回连接页')
  const userField=user=>field('同步账号','username',user,'text','required maxlength="64" autocapitalize="none"')
  const passwords=label=>pwdField(label,'password','required placeholder="至少 12 位"',' ')+pwdField('再输入一次','again','required',' ')
  const value=id=>$('#'+id).value
  function password(){
    const p=value('password')
    if(p.trim().length<12)throw Error('请设置至少 12 位的同步密码')
    if(p!==value('again'))throw Error('两次输入的密码不一致')
    return p
  }
  function error(message){
    const el=$('.connect-error')
    if(el){el.hidden=false;el.textContent=message;el.scrollIntoView({block:'nearest'})}
  }
  function show(title,body,actions={},save,tag='form'){
    const s=db().sync
    let view
    const guard=async fn=>{
      const valid=()=>view.isConnected&&db()?.sync===s&&!status().suspended
      if(!valid()||view.dataset.busy)return
      view.dataset.busy='1'
      const button=view.querySelector('.submit')
      const label=button?.textContent
      if(button)button.textContent='请稍候…'
      try{await fn(valid)}catch(e){if(view.isConnected)error(e.message)}
      finally{delete view.dataset.busy;if(button)button.textContent=label}
    }
    const callbacks={back:open}
    for(const [key,fn] of Object.entries(actions))callbacks[key]=()=>guard(fn)
    modal(title,'<section class="connection">'+body+'<p class="connect-error" role="alert" hidden></p></section>',callbacks,()=>guard(save))
    view=$('.connection')
    dlg.dataset.connect='yes'
    dlg.dataset.sync=tag
    if($('#again'))bindPwdFeedback('password','again',12)
  }
  async function persist(next){
    db().sync=next
    changed();quick();await flush()
  }
  async function launch(){
    resetStatus()
    const task=automatic(null,false,true)
    open()
    await task
  }
  function setup(){
    show('连接手机',note('第 1 步 · 设置一次，之后手机扫码登录。账号只在这台电脑创建。')+
      '<form><label for="network">手机和电脑怎么连接？</label><select id="network"><option value="lan">同一个 Wi-Fi / 局域网（推荐）</option><option value="tail">异地连接 · 两端已开启 Tailscale</option></select>'+
      userField('我的书库')+passwords('设置同步密码')+note('忘记密码时，可在这台电脑通过 Windows Hello 验证后重设。')+submit('下一步 · 显示二维码')+'</form>',{},async valid=>{
        const mode=value('network'),account=await credentials(value('username'),password())
        if(!valid())return
        await persist({...account,mode,users:[],devices:[]})
        if(dlg.dataset.connect)await launch()
        else await automatic(null,false,true)
      })
  }
  const verify=()=>desktop.hello(true)
  function manage(s,kind,index=0){
    const accounts=[s,...s.users||[]], target=accounts[index]
    const reset=kind==='forgot'||kind==='edit',hello=kind==='forgot'
    const add=kind==='add',remove=kind==='remove',disable=kind==='disable'
    const heading=hello?'找回账号与密码':reset?'修改同步密码':add?'添加共享账号':remove?'移除共享账号':disable?'关闭电脑同步':'解除设备绑定'
    const who=reset?'<label for="target">同步账号</label><select id="target">'+accounts.map((a,i)=>'<option value="'+i+'" '+(i===index?'selected':'')+'>'+esc(a.user)+(i?'':'（主账号）')+'</option>').join('')+'</select>':''
    const device=kind==='unbind'?s.devices[index]:null
    const detail=add?'新账号默认不共享书稿。创建后点「书籍权限」勾选可读写的书。':
      remove?'移除「'+esc(target.user)+'」并解除其所有设备的绑定。':
      disable?'将移除所有同步账号及绑定。电脑和手机中的书稿都会保留。':
      device?'解除「'+esc(device.name||device.user)+'」的绑定。手机保留已同步的书稿，需重新登录才能继续。':
      '只有该账号的设备需要重新登录。书稿保留。'
    show(heading,'<form>'+who+note(detail)+
      (hello?'<p id="availability">正在检查 Windows Hello…</p>':pwdField(reset?'原同步密码':'主账号密码 · '+s.user,'adminPwd','required'))+
      (add?userField(''):'')+((reset||add)?passwords(add?'共享账号密码':'新同步密码'):'')+
      submit(hello?'用 Windows Hello 验证并重设':reset?'保存新密码':heading)+'</form>'+
      row(back(),action('toggle',hello?'记得原密码':'忘记密码？')),{toggle:()=>manage(s,hello?'edit':'forgot',reset?Number(value('target')):0)},async valid=>{
        if(status().synching)throw Error('请等待本次同步结束')
        const previous=hello?null:value('adminPwd')
        let next
        if(reset){
          const account=accounts[Number(value('target'))]
          const pwd=password()
          const fields=[...dlg.querySelectorAll('input,select')]
          fields.forEach(el=>el.disabled=true)
          try{next=await resetAccount(s,account,pwd,previous,verify)}
          finally{fields.forEach(el=>el.disabled=false)}
        }else{
          const account=add?await credentials(value('username'),password(),s.salt):null
          if(add&&(accounts.length>=8||accounts.some(a=>a.user===account.user)))throw Error('账号已存在或已达 8 个上限')
          await authorize(s,previous,verify)
          if(!valid())return
          if(add)next={...s,users:[...accounts.slice(1),{...account,books:[]}]}
          else if(disable)next=null
          else if(device)next={...s,devices:s.devices.filter(d=>d.id!==device.id)}
          else next={...s,users:s.users.filter(a=>a!==target),devices:(s.devices||[]).filter(d=>d.user!==target.user)}
        }
        if(!valid())return
        if(disable){await desktop.host(false);resetStatus()}
        if(!valid())return
        await persist(next)
        if(dlg.dataset.connect){open();toast(reset?'密码已更新，请在手机上重新登录':'设置已保存')}
      })
    if(hello){
      const info=$('#availability'),button=$('dialog button.submit')
      button.disabled=true
      desktop.hello(false).catch(()=>-1).then(code=>{
        if(!info.isConnected)return
        info.textContent=code===10?'用当前 Windows 用户的 PIN、指纹或人脸验证。请仅在系统窗口输入 PIN。':helloMessage(code)
        button.disabled=code!==10
      })
    }
  }
  function access(s,target){
    const books=db().rows.filter(r=>r.kind==='book'&&!r.gone)
    show('共享书籍权限','<form>'+note('账号「'+esc(target.user)+'」只能读写勾选的书，包含其历史与回收站。修改后此账号的设备需要重新绑定。已同步的副本不会被远程删除。')+
      '<div class="access-list">'+books.map(r=>'<label><input type="checkbox" value="'+r.id+'" '+(!target.books||target.books.includes(r.id)?'checked':'')+'>'+esc(r.title)+'</label>').join('')+'</div>'+
      pwdField('主账号密码','adminPwd','required')+submit('保存书籍权限')+'</form>'+back(),{},async valid=>{
        const ids=[...dlg.querySelectorAll('.access-list :checked')].map(x=>x.value)
        await authorize(s,value('adminPwd'),verify)
        if(!valid())return
        await persist({...s,users:s.users.map(a=>a===target?{...a,books:ids}:a),devices:(s.devices||[]).filter(d=>d.user!==target.user)})
        open()
      })
  }
  function host(s){
    const {liveIp:ip,lastSync,syncError,synching}=status(),lan=s.mode==='lan'
    const devices=s.devices||[],users=s.users||[],accounts=[s,...users]
    const acts={background:async()=>{db().settings.backgroundHost=!db().settings.backgroundHost;changed();await flush();open()},change:()=>manage(s,'forgot'),edit:()=>manage(s,'edit'),addAccount:()=>manage(s,'add'),
      disable:()=>manage(s,'disable'),retry:launch,switchNet:async valid=>{
        if(status().synching)throw Error('正在连接，请稍后再试')
        await desktop.host(false)
        if(!valid())return
        await persist({...s,mode:lan?'tail':'lan'})
        await launch()
      }}
    const list=devices.map((d,i)=>{
      acts['unbind'+i]=()=>manage(s,'unbind',i)
      return row('<strong>'+esc(d.name||'Android 手机')+'</strong><small>'+esc(d.user)+' · '+esc(d.id.slice(-6))+' · '+(d.lastSeen?'同步 ':'绑定 ')+new Date(d.lastSeen||d.at).toLocaleString('zh-CN',{hour12:false})+'</small>',link('解绑','unbind'+i))
    }).join('')
    const shared=users.map((a,i)=>{
      acts['remove'+i]=()=>manage(s,'remove',i+1)
      acts['access'+i]=()=>access(s,a)
      return row(esc(a.user)+' · '+(a.books?a.books.length+' 本':'所有书'),link('书籍权限','access'+i)+link('移除','remove'+i))
    }).join('')
    const picker=users.length?'<select id="pairUser" aria-label="配对账号">'+accounts.map((a,i)=>'<option value="'+i+'">'+esc(a.user)+'</option>').join('')+'</select>':'<b>'+esc(s.user)+'</b>'
    const pair='<div class="pair-layout"><div id="code"></div><div><strong>手机点云朵 → 扫码</strong>'+note('输入同步密码即可绑定。<br>二维码不含密码。')+
      '<small>电脑地址</small>'+row(esc(ip),'<button type="button" data-copy-text="'+esc(ip)+'">复制</button>')+'<small>同步账号</small>'+picker+'</div></div>'
    show(devices.length?'账号与设备':'连接手机',
      row('<strong>'+(lan?'同一局域网':'Tailscale')+' · '+(ip?'可连接':synching?'正在连接':'未连接')+'</strong>',link(lan?'切换到 Tailscale':'切换到局域网','switchNet'))+
      (ip?(devices.length?'<details><summary>连接另一台手机</summary>'+pair+'</details>':pair):
      note(esc(syncError||(lan?'请连接 Wi-Fi 或网线。':'请先在两台设备开启 Tailscale。'))))+
      row(lastSync?'最近同步 '+esc(lastSync):ip?'请保持电脑端打开':'检查网络后重试',link(ip?'刷新地址':'重试','retry'))+
      '<div class="connect-group">'+row('<strong>主账号 · '+esc(s.user)+'</strong>',link('忘记密码？','change'))+
      row(link('修改密码','edit'),users.length<7?link('添加共享账号','addAccount'):'')+shared+'</div>'+
      (devices.length?'<div class="connect-group"><strong>已绑定设备 · '+devices.length+'</strong>'+list+'</div>':'')+
      row('关闭窗口时最小化并继续同步',link(db().settings.backgroundHost?'已开启':'已关闭','background'))+
      (db().settings.backgroundHost?link('完全退出应用','quit'):'')+
      '<div class="connect-group">'+link('关闭同步并清除绑定','disable')+'</div>',acts,null,'open')
    if(ip){
      const picker=$('#pairUser')
      const draw=()=>$('#code').innerHTML=qrImage(pairingCode(ip,accounts[picker?.selectedIndex||0]))
      if(picker)picker.onchange=draw
      draw()
    }
  }
  function scan(){
    show('扫描电脑二维码','<video muted playsinline></video>'+note('将电脑端「连接手机」中的二维码对准取景框。')+action('manual','手动填写'),{manual:()=>login()})
    scanner(scanCamera($('dialog video'),android,login,error))
  }
  function login(code){
    const s=db().sync
    show('登录电脑书库','<form>'+
      (code?row('<strong>'+esc(code.user)+'</strong>',esc(code.ip)):field('电脑地址','ip',s?.ip||'','text','required placeholder="例如 192.168.1.10"')+userField(s?.user||''))+
      pwdField('同步密码','password','required placeholder="在电脑端设置的密码"')+
      note('忘记密码？在电脑端点云朵 → 忘记密码。')+
      field('这台手机的名称','deviceName',s?.name||android.modelName?.()||'Android','text','maxlength="40"')+
      note('仅连接自己的电脑。主账号合并普通书库。共享账号只同步电脑授权的书。')+submit('绑定并同步')+'</form>'+row(back(),action('scan','重新扫码')),{scan},async valid=>{
        const login={...(code||{ip:value('ip').trim(),user:value('username').trim()}),password:value('password'),name:value('deviceName').trim()}
        await automatic(login,true)
        if(dlg.dataset.sync==='login'&&db()?.sync?.id)close()
      },'login')
  }
  function discover(){
    const area=$('#discovered')
    if(!area||!android.discover)return
    area.textContent='正在查找同一局域网的电脑…'
    window.discoveryDone=ips=>{
      window.discoveryDone=null
      if(!area.isConnected)return
      area.textContent='未发现电脑，可扫码或手动填写地址。'
      for(const ip of new Set(ips.filter(lanIP))){
        if(!area.childElementCount)area.replaceChildren()
        const btn=document.createElement('button')
        btn.textContent='连接电脑 · '+ip
        btn.onclick=()=>{login();$('#ip').value=ip;$('#username').focus()}
        area.append(btn)
      }
    }
    android.discover()
  }
  function phone(s){
    const {syncError,lastSync,synching}=status()
    const heads=new Set(s?.heads)
    const parents=new Map(db().rows.map(r=>[r.id,r.parent]))
    const waiting=s?.heads?db().rows.filter(r=>!heads.has(r.rev)&&(!s.books||s.books.includes(r.id)||s.books.includes(r.parent)||s.books.includes(parents.get(r.parent)))).length:0
    const guide='<div class="connect-guide">'+icon('monitor')+'<strong>先打开电脑上的「想要写作」</strong>'+note('两端连同一个 Wi-Fi，或都打开 Tailscale。<br>点电脑上的云朵，设置账号和同步密码。')+'</div>'
    show(s?'我的电脑':'连接电脑',s?
      row('<strong>'+esc(s.user)+'</strong>',esc(s.ip))+note(esc(s.name||'Android')+' · '+(synching?'同步中':syncError?esc(syncError):lastSync?'已同步 '+esc(lastSync):'已绑定'))+
      note((s.books?'授权 '+s.books.length+' 本':'普通书库')+' · '+(s.heads?waiting+' 条本机变化待核对':'连接时自动核对变化')+'。离线可写，回到前台自动重试。')+
      action('retry','立即同步','cloud','primary')+row(action('scan','重新扫码','scan'),action('manual','重新登录'))+
      '<div class="connect-group">'+link('断开这台电脑','unlink')+'</div>':
      guide+action('scan','扫描电脑二维码','scan','primary')+action('manual','手动填写地址和账号')+(android.discover?'<div id="discovered" class="connect-group"></div>':''),{
        scan,manual:()=>login(),retry:()=>automatic(null,true),
        unlink:()=>show('断开连接',note('本机书稿会保留。要彻底取消授权，请在电脑端解绑这台手机。')+row(back(),action('confirm','确认断开')),{confirm:async()=>{
          if(status().synching)throw Error('请等待同步完成')
          await persist(null);resetStatus();quick();open()
        }})
      },null,'open')
    if(!s)discover()
  }
  function open(){
    if(desktop)return db().sync?host(db().sync):setup()
    if(android)return phone(db().sync)
    toast('请在 Windows 或 Android 客户端连接')
  }
  return open
}
