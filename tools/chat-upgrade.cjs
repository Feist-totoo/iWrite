const {launchWebView2}=require('./wv2-driver.cjs')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict')
async function upgrade(){
 const localAppData=fs.mkdtempSync(path.join(os.tmpdir(),'ink-upgrade-'))
 const [old,next]=process.argv.slice(2)
 if(!old||!next)throw Error('Pass previous and new WebView2 binaries')
 for(const [i,exe] of [old,next,next].entries()){
   const app=await launchWebView2({exe,localAppData})
   try{
     const p=app.page;p.setDefaultTimeout(7000)
     if(i===0){
       await p.click('[data-act=begin]');await p.fill('#bookname','迁移验证');await p.click('button.submit')
     }else{
       if(i===1)await p.getByRole('button',{name:'迁移并打开'}).click()
       await p.waitForSelector('#body')
       assert.equal(await p.inputValue('#body'),i===1?'旧版测试文稿':'旧版测试文稿更新')
       assert.equal(await p.locator('#tree .chapter').count(),1)
       assert.equal(await p.isVisible('#catalog'),false)
       await p.click('#nav [data-act=panel]')
       assert.equal(await p.innerText('#currentBook'),'迁移验证')
       await p.click('#nav [data-act=switchBooks]')
       assert.equal(await p.innerText('.manuscript .lettering'),'迁移验证')
       await p.click('.manuscript')
       assert.equal(await p.isVisible('#catalog'),false)
     }
     if(i<2){
       await p.fill('#body',i===0?'旧版测试文稿':'旧版测试文稿更新')
       await p.waitForFunction(label=>document.querySelector('#saved').textContent.includes(label),i===0?'已加密':'已保存 TXT')
     }
   }finally{await app.close()}
 }
 console.log('PASS isolated WebView2 upgrade and reopen; vault preserved')
}
upgrade().catch(e=>{console.error(e);process.exitCode=1})
