const fs=require('node:fs'),cfb=require('cfb'),{zipSync,strToU8}=require('fflate')
fs.mkdirSync('test-results',{recursive:true})
const sample='第一章 晨雾\r山路延伸到远方。\r第二章 暮色\r茶香飘出了小屋。\r'
const body=sample.split('\r').map(line=>'<w:p><w:r><w:t>'+line+'</w:t></w:r></w:p>').join('')
const files={
 '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
 '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
 'word/document.xml':'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'<w:tbl><w:tr><w:tc><w:p><w:r><w:t>春天</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>河岸</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>'
}
fs.writeFileSync('test-results/YinmoDemo.docx',zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,strToU8(v)]))))
// Minimal 97-format OLE fixture with one uncompressed Unicode piece
const doc=cfb.utils.cfb_new(),w=Buffer.alloc(4096),t=Buffer.alloc(4096)
w.writeUInt16LE(0xa5ec,0);w.writeUInt16LE(0xc1,2);w.writeUInt16LE(512,10)
w.writeUInt32LE(sample.length,76);w.writeUInt32LE(21,422);w.write(sample,1024,'utf16le')
t[0]=2;t.writeUInt32LE(16,1);t.writeUInt32LE(sample.length,9);t.writeUInt32LE(1024,15)
cfb.utils.cfb_add(doc,'WordDocument',w);cfb.utils.cfb_add(doc,'1Table',t)
fs.writeFileSync('test-results/YinmoDemo.doc',cfb.write(doc,{type:'buffer'}))
import('../web/import.mjs').then(({extract})=>{
 const text=extract('test.doc',fs.readFileSync('test-results/YinmoDemo.doc'))
 if(text!==sample.replace(/\r/g,'\n').trimEnd())throw Error('legacy test failed')
 console.log('MS-DOC Unicode piece test passed')
})
