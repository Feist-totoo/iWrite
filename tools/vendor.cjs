const {buildSync}=require('esbuild')
const fs=require('node:fs')
buildSync({stdin:{contents:"export {unzipSync,zipSync} from 'fflate';export {read,find} from 'cfb'",resolveDir:process.cwd()},bundle:true,format:'esm',platform:'browser',outfile:'web/vendor.mjs',minify:true})
fs.writeFileSync('web/licenses.txt',['cfb','fflate','crc-32','adler-32','jsqr'].map(n=>n+'\n'+fs.readFileSync('node_modules/'+n+'/LICENSE','utf8')).join('\n\n'))

for(const [name,lib] of [['qr','qrcode-generator'],['scan','jsqr']]){
 buildSync({stdin:{contents:"export {default} from '"+lib+"'",resolveDir:process.cwd()},bundle:true,format:'esm',platform:'browser',outfile:'web/'+name+'.mjs',minify:true})
}
fs.appendFileSync('web/licenses.txt','\n\nqrcode-generator\nCopyright (c) 2009 Kazuhiko Arase\n'+fs.readFileSync('node_modules/fflate/LICENSE','utf8').split('\n').slice(3).join('\n'))
