// Loopback-only TLS termination. No forwarding of client-controlled forwarding headers.
const fs=require('node:fs'),https=require('node:https'),http=require('node:http');
const tls={key:fs.readFileSync(process.env.D+'/priv.pem'),cert:fs.readFileSync(process.env.D+'/cert.pem')};
for(const [port,target] of [[19443,19400],[19444,19401]]){
 https.createServer(tls,(req,res)=>{
  if(req.headers.host!=='127.0.0.1:'+port){res.writeHead(400);return res.end()}
  const headers={...req.headers,'x-forwarded-proto':'https','x-forwarded-host':req.headers.host,'x-forwarded-port':String(port),'x-forwarded-for':'127.0.0.1'};
  delete headers.forwarded;
  const up=http.request({hostname:'127.0.0.1',port:target,path:req.url,headers,method:req.method},r=>{
   res.writeHead(r.statusCode,r.headers);r.pipe(res);
  });
  up.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end()});
  req.pipe(up);
 }).listen(port,'127.0.0.1');
}

// Implicit TLS to the local mail sink. Do not retain recipients or MIME content.
const net=require('node:net');
require('node:tls').createServer(tls,client=>{
 const upstream=net.connect(19425,'127.0.0.1');
 let data=false,buf='';
 client.on('error',()=>upstream.destroy());upstream.on('error',()=>client.destroy());
 upstream.on('data',chunk=>{
  buf+=chunk.toString();
  const lines=buf.split('\r\n');buf=lines.pop();
  for(const line of lines){
   if(line.startsWith('354 '))data=true;
   else if(data&&/^250 /.test(line)){
    data=false;
    fs.appendFileSync(process.env.D+'/smtp.ok',new Date().toISOString()+' TLS DATA 250\n',{mode:0o600});
   }
  }
 });
 client.pipe(upstream);upstream.pipe(client);
}).listen(19465,'127.0.0.1');
