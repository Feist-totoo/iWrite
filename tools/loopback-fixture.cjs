// Assemble disposable test copies under test-results. Never change the production network checks.
const fs=require('node:fs'),path=require('node:path')
const dest='test-results/loopback'
const put=(name,s)=>{const file=path.join(dest,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,s)}
const read=name=>fs.readFileSync(name,'utf8')
put('package.json',JSON.stringify({name:'yinmo-local-test',main:'desktop/main.cjs'}))
fs.cpSync('web',dest+'/web',{recursive:true})
put('web/connect.mjs',read('web/connect.mjs').replace('qrImage(pairingCode(ip,','qrImage(window.testPairing=pairingCode("100.64.0.10",'))
for(const f of ['preload.cjs','main.cjs'])put('desktop/'+f,read('desktop/'+f))
put('desktop/server.cjs',read('desktop/server.cjs').replace(/async function network\(mode\)\{[\s\S]*?\n\}/,"async function network(){return {ip:'127.0.0.1',peers:['127.0.0.1']}}"))
for(const f of ['settings.gradle','gradle.properties'])put('android/'+f,read('android/'+f))
fs.cpSync('android/app/src',dest+'/android/app/src',{recursive:true})
put('android/app/build.gradle',read('android/app/build.gradle').replace("applicationIdSuffix '.dev'","applicationIdSuffix '.localtest'"))
const java='android/app/src/main/java/ink/yinmo/writer/MainActivity.java'
put(java,read(java).replace('!tail(ip)||!hasVpn()','!ip.equals("100.64.0.10")')
  .replace('new InetSocketAddress(ip,47231)','new InetSocketAddress("127.0.0.1",47231)')
  .replace('!tail(s.getLocalAddress().getHostAddress())','!s.getLocalAddress().isLoopbackAddress()'))
