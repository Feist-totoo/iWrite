import {validCoverImage} from './core.mjs'
import {jacket} from './shelf.mjs'
import {icon} from './icons.mjs'

const papers=['素纸','松墨','暮蓝','陶土']
export function coverOptions(chosen,title){
 const photo=validCoverImage(chosen)
 return '<fieldset class="covers"><legend>书名封面</legend>'+papers.map((name,i)=>
   '<label title="'+name+'"><input type="radio" name="cover" aria-label="'+name+'" value="'+i+'" '+(i===(chosen??0)?'checked':'')+'>'+
   jacket(i,title)+'<small>'+name+'</small></label>').join('')+'</fieldset>'+
   '<div class="cover-local"><input type="file" hidden id="coverFile" accept="image/jpeg,image/png,image/webp">'+
   '<label '+(photo?'':'hidden')+'><input type="radio" name="cover" value="photo" '+(photo?'checked':'')+'>我的图片</label>'+
   '<button type="button" id="choosePicture">'+icon('image')+'从本机选图</button></div>'+
   '<div class="crop" hidden><canvas width="540" height="540" aria-label="封面预览，可拖动裁剪"></canvas>'+
   '<div class="crop-tools"><button type="button" title="向左旋转 90°" data-turn="-1">'+icon('undo')+'</button>'+
   '<input type="range" aria-label="缩放" min="100" max="500" step="1" value="100">'+
   '<button type="button" title="向右旋转 90°" data-turn="1">'+icon('redo')+'</button>'+
   '<button type="button" id="recenter">重置</button></div></div>'+
   '<small class="crop-tip">拖动取景，滑动缩放。仅保存裁剪后的图片，不叠加书名。</small>'
}

// Offsets are measured in fractions of the square, independent of screen DPI.
export function bindCoverPhoto(form,attempt,chosen){
 const $=s=>form.querySelector(s)
 const input=$('#coverFile'),pick=$('#choosePicture'),save=$('[type=submit]')
 const custom=$('[value=photo]'),panel=$('.crop'),preview=$('canvas'),zoom=$('.crop-tools input')
 let photo,turn=0,x=0,y=0,drag,dirty=false
 function draw(canvas=preview){
   const ctx=canvas.getContext('2d'),size=canvas.width
   const ratio=+zoom.value/100/Math.min(photo.width,photo.height)
   const w=photo.width*ratio,h=photo.height*ratio
   const clamp=(value,length)=>Math.max((1-length)/2,Math.min((length-1)/2,value))
   x=clamp(x,turn%2?h:w)
   y=clamp(y,turn%2?w:h)
   ctx.save()
   ctx.fillStyle='white'
   ctx.fillRect(0,0,size,size)
   ctx.translate((.5+x)*size,(.5+y)*size)
   ctx.rotate(turn*Math.PI/2)
   ctx.imageSmoothingQuality='high'
   ctx.drawImage(photo,-w*size/2,-h*size/2,w*size,h*size)
   ctx.restore()
 }
 function reset(){
   x=y=turn=0
   zoom.value=100
   draw()
 }
 async function load(file){
   save.disabled=pick.disabled=true
   try{
     let next
     if(file){
       if(file.size>12*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))
         throw Error('请选择 12 MB 以内的 JPG、PNG 或 WebP 图片')
       next=await createImageBitmap(file).catch(()=>{throw Error('无法读取图片')})
     }else{
       next=new Image()
       next.src=chosen
       await next.decode().catch(()=>{throw Error('图片损坏，请重新选图')})
     }
     if(!form.isConnected){next.close?.();return}
     photo?.close?.()
     photo=next
     dirty=!!file
     reset()
     custom.parentElement.hidden=false
     if(file)custom.checked=true
     panel.hidden=!custom.checked
     if(file)panel.scrollIntoView({block:'nearest'})
   }finally{save.disabled=pick.disabled=false}
 }
 pick.onclick=()=>input.click()
 input.onchange=()=>{
   const file=input.files[0]
   input.value=''
   if(file)attempt(()=>load(file))
 }
 for(const item of form.querySelectorAll('[name=cover]'))item.onchange=()=>{panel.hidden=!custom.checked||!photo}
 for(const button of form.querySelectorAll('[data-turn]'))button.onclick=()=>{
   const d=+button.dataset.turn
   turn=(turn+d+4)%4
   const oldX=x
   x=-d*y;y=d*oldX
   dirty=true;draw()
 }
 zoom.oninput=()=>{dirty=true;draw()}
 $('#recenter').onclick=()=>{reset();dirty=photo instanceof ImageBitmap}
 preview.onpointerdown=e=>{
   if(e.button!==0||drag)return
   drag={id:e.pointerId,x:x-e.clientX/preview.clientWidth,y:y-e.clientY/preview.clientHeight}
   preview.setPointerCapture(e.pointerId)
 }
 preview.onpointermove=e=>{
   if(drag?.id!==e.pointerId)return
   x=drag.x+e.clientX/preview.clientWidth
   y=drag.y+e.clientY/preview.clientHeight
   dirty=true;draw()
 }
 preview.onlostpointercapture=()=>{drag=null}
 if(custom.checked)attempt(()=>load(null))
 return ()=>{
   if(!custom.checked)return +$('[name=cover]:checked').value||null
   if(!dirty)return chosen
   const canvas=document.createElement('canvas')
   for(const size of [540,420,320,240]){
     canvas.width=canvas.height=Math.min(size,photo.width,photo.height)
     draw(canvas)
     const url=canvas.toDataURL('image/jpeg',.82)
     if(validCoverImage(url))return url
   }
   throw Error('图片压缩失败，请换一张图片')
 }
}
