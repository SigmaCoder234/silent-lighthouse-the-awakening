const path=require('node:path');
const {spawn}=require('node:child_process');
const {createGameServer}=require('./release-http.cjs');
const root=path.resolve(__dirname,'../game'),port=Number(process.env.SL_PORT||8767);
const server=createGameServer(root);
server.on('error',err=>{console.error(err.message);if(err.code==='EADDRINUSE')console.error('Choose another port with SL_PORT.');process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>{const url='http://127.0.0.1:'+server.address().port+'/';console.log(url);console.log('Ctrl+C to stop.');
 if(process.platform==='win32'&&!process.argv.includes('--no-open'))spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{detached:true,stdio:'ignore',windowsHide:true}).unref();
});
