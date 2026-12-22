const {chromium}=require('playwright-core')
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process')
const assert=require('node:assert/strict')
async function main(){
  const root=process.argv[2]
  const files=fs.readdirSync(root,{recursive:true}).filter(f=>/\.docx$/i.test(f)&&!path.basename(f).startsWith('~$'))
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']})
  try{
    const ctx=await browser.newContext({serviceWorkers:'block'})
    await ctx.route('**/*',r=>{
      const url=r.request().url()
      if(url==='https://local.test/')return r.fulfill({path:'web/index.html',contentType:'text/html'})
      if(/^https:\/\/local.test\/[a-z]+\.mjs$/.test(url)){
        const name=url.split('/').pop()
        let body=fs.readFileSync(path.join('web',name),'utf8')
        if(name==='app.mjs')body=body.replace("throw Error('请在 Windows 或 Android 应用内打开书库')","return {secret:window.testKey,wrapped:'fixture'}")
        return r.fulfill({body,contentType:'text/javascript'})
      }
      if(/^https:\/\/local.test\/(style|shelf|assistant|connect|browse)\.css$/.test(url))return r.fulfill({path:'web/'+url.split('/').pop(),contentType:'text/css'})
      if(url==='https://local.test/covers.webp')return r.fulfill({path:'web/covers.webp',contentType:'image/webp'})
      if(/^https:\/\/local.test\/(mark|land)\.svg$/.test(url))return r.fulfill({path:path.join('web',url.split('/').pop()),contentType:'image/svg+xml'})
      return r.abort()
    })
    const page=await ctx.newPage()
    await page.goto('https://local.test/')
    const stats={files:files.length,read:0,matched:0,characters:0,paragraphs:0,chapters:0,failures:[]}
    for(const [i,f] of files.entries()){
      const bytes=fs.readFileSync(path.join(root,f))
      const ref=spawnSync('python',['-c',String.raw`import zipfile,io,sys,hashlib,re,xml.etree.ElementTree as ET
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
 t=ET.fromstring(z.read("word/document.xml")).find("{*}body")
 s="".join(x.text or "" for x in t.iter() if x.tag.endswith("}t"))
 print(hashlib.sha256(re.sub(r"\s+","",s).encode()).hexdigest())`],{input:bytes})
      const result=await page.evaluate(async b=>{
        const {extract,split}=await import('/import.mjs'),{count,un64}=await import('/core.mjs')
        try{
          const str=extract('test.docx',un64(b)),parts=split(str,'sample',true)
          const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s.replace(/\s+/g,''))))).map(n=>n.toString(16).padStart(2,'0')).join('')
          return {hash:await hash(str),characters:count(str),paragraphs:str.split('\n').filter(x=>x.trim()).length,chapters:parts.length}
        }catch{return null}
      },bytes.toString('base64'))
      if(!result){stats.failures.push({file:i+1,error:'extract'});continue}
      stats.read++
      for(const k of ['characters','paragraphs','chapters'])stats[k]+=result[k]
      if(result.hash===ref.stdout.toString().trim())stats.matched++
      else stats.failures.push({file:i+1,error:'text mismatch'})
    }
    // A fresh, nonpersistent browser context. Only encrypted serialized data is stored.
    const pass=require('node:crypto').randomBytes(32).toString('hex')
    page.setDefaultTimeout(12000)
    await page.evaluate(key=>window.testKey=key,pass);await page.addInitScript(key=>window.testKey=key,pass)
    await page.click('[data-act=expert]')

    await page.waitForSelector('#empty')
    await page.setInputFiles('#upload',files.map((f,i)=>({name:'sample-'+i+'.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:fs.readFileSync(path.join(root,f))})))
    await page.waitForSelector('#newtitle')
    await page.uncheck('#auto');await page.fill('#newtitle','sample');await page.click('dialog button.submit')
    await page.waitForFunction(()=>document.querySelectorAll('.chapter').length>0&&document.querySelector('#saved').innerText.includes('已加密'))
    await page.reload();await page.click('#nav [data-act=panel]');await page.waitForSelector('#tree .chapter')
    assert.equal(await page.locator('#tree .chapter').count(),files.length)
    const verify=await page.evaluate(async pass=>{
       const {unpack,count}=await import('/core.mjs')
       const {vault}=await unpack(pass,localStorage.getItem('library'))
       const ch=vault.rows.filter(r=>r.kind==='chapter')
       return [ch.length,ch.reduce((sum,r)=>sum+count(r.text),0)]
    },pass)
    assert.deepEqual(verify,[files.length,stats.characters])
    stats.batchReopened=verify[0]
    console.log(stats)
    if(stats.failures.length)process.exitCode=1
  }finally{await browser.close()}
}
main().catch(()=>{console.error('Word verification failed');process.exitCode=1})
