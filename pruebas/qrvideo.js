// Video Y4M con la etiqueta QR de un bien, para que la "cámara" de prueba la lea de verdad
const fs=require('fs'),vm=require('vm'); const c={}; vm.createContext(c); vm.runInContext(fs.readFileSync(__dirname+'/../js/vendor/qrcode-generator.js','utf8'),c);
module.exports=(texto,ruta)=>{ const q=c.qrcode(0,'L'); q.addData(texto); q.make(); const n=q.getModuleCount(),W=640,H=480,k=Math.floor(400/(n+8)),ox=(W-k*n)>>1,oy=(H-k*n)>>1; const y=Buffer.alloc(W*H,225);
 for(let r=0;r<n;r++)for(let j=0;j<n;j++)if(q.isDark(r,j))for(let a=0;a<k;a++)y.fill(20,(oy+r*k+a)*W+ox+j*k,(oy+r*k+a)*W+ox+j*k+k); const uv=Buffer.alloc(W*H/2,128);
 const f=[Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`)]; for(let i=0;i<10;i++)f.push(Buffer.from('FRAME\n'),y,uv); fs.writeFileSync(ruta,Buffer.concat(f)); };
