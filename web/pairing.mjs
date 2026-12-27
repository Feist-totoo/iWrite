import {credentials,lanIP,ipOK} from './core.mjs'
import qr from './qr.mjs'

export function pairingCode(ip,{user,salt}){
  return 'writing:1/'+ip+'/'+salt+'/'+encodeURIComponent(user)
}
export function parseCode(value){
  const parts=value.split('/')
  if(parts.length!==4||parts[0]!=='writing:1'||!(/^[a-f0-9]{32}$/).test(parts[2])||
     !(lanIP(parts[1])||ipOK(parts[1])))throw Error('请扫描电脑「连接手机」页面的二维码')
  const user=decodeURIComponent(parts[3]).trim()
  if(!user||user.length>64)throw Error('账号无效，请重新扫码')
  return {ip:parts[1],salt:parts[2],user}
}
export function matrix(text){
  const code=qr(0,'M')
  code.addData(text)
  code.make()
  return code
}
export function qrImage(text){
  const code=matrix(text),width=code.getModuleCount()+8
  let d=''
  for(let y=4;y<width-4;y++)for(let x=4;x<width-4;x++)
    if(code.isDark(y-4,x-4))d+='M'+x+' '+y+'h1v1h-1z'
  return '<svg class="pair-code" role="img" aria-label="连接二维码" viewBox="0 0 '+width+' '+width+'" shape-rendering="crispEdges"><path fill="#121615" d="'+d+'"/></svg>'
}
export function helloMessage(code){
  return ({
    '-2':'此功能需要 Windows 11。可改用原同步密码。',
    '-1':'无法调用 Windows Hello，请检查系统登录选项。',
    1:'此电脑未启用 Windows Hello。请在系统设置的「账户 → 登录选项」中设置 PIN。',
    2:'请在 Windows 设置 → 账户 → 登录选项中设置 PIN。',
    3:'系统策略禁用了 Windows Hello。请使用原同步密码。',
    4:'Windows Hello 正忙，请稍后再试。',
    5:'尝试次数已用完，请稍后再试。',
    6:'验证已取消，未做任何更改。'
  })[code]||'验证未通过，未做任何更改。'
}
export async function authorize(account,previous,hello){
  if(previous!==null){
    if(!previous||previous.length<12||(await credentials(account.user,previous,account.salt)).secret!==account.secret)
      throw Error('原同步密码不正确。忘记密码可选择 Windows Hello。')
  }else{
    const result=await hello()
    if(result!==0)throw Error(helloMessage(result))
  }
}
export async function resetAccount(host,target,password,previous,hello){
  if(![host,...host.users||[]].includes(target))throw Error('该账号已更改，请重新打开')
  if(password.trim().length<12)throw Error('新密码至少 12 位')
  await authorize(target,previous,hello)
  const next=await credentials(target.user,password,host.salt)
  if(next.secret===target.secret)throw Error('新密码不能与原密码相同')
  return {...host,...(target===host?next:{}),
    users:(host.users||[]).map(a=>a===target?{...a,...next}:a),
    devices:(host.devices||[]).filter(d=>d.user!==target.user)}
}

export function scanCamera(video,android,accept,fail){
  let stopped=false,timer,stream,timeout
  function stop(){
    stopped=true
    clearTimeout(timer);clearTimeout(timeout)
    android.allowScan(false)
    stream?.getTracks().forEach(t=>t.stop())
    video.srcObject=null
  }
  async function start(){
    timeout=setTimeout(()=>{stop();fail('相机未就绪。请检查权限后重试，或手动填写。')},60000)
    android.allowScan(true)
    stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:960}}})
    if(stopped)return stop()
    video.srcObject=stream
    await video.play()
    const {default:decode}=await import('./scan.mjs')
    if(stopped)return
    clearTimeout(timeout)
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true})
    const size=Math.min(video.videoWidth,video.videoHeight,640)
    canvas.width=canvas.height=size
    function frame(){
      if(stopped)return
      const w=video.videoWidth,h=video.videoHeight,side=Math.min(w,h)
      if(side>0){
        ctx.drawImage(video,(w-side)/2,(h-side)/2,side,side,0,0,size,size)
        const code=decode(ctx.getImageData(0,0,size,size).data,size,size,{inversionAttempts:'dontInvert'})
        if(code){
          try{const value=parseCode(code.data);stop();accept(value);return}
          catch{fail('二维码不匹配，请对准电脑端的配对码。')}
        }
      }
      timer=setTimeout(frame,180)
    }
    frame()
  }
  start().catch(()=>{if(!stopped){stop();fail('无法打开相机。请允许相机权限，或点下方「手动填写」。')}})
  return stop
}