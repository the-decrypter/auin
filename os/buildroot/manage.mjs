import fs from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const base='/var/lib/auin/';
const catalog=JSON.parse(fs.readFileSync(new URL('./image-models.json',import.meta.url)));
const version=fs.readFileSync(new URL('./version',import.meta.url),'utf8').trim();
const read=path=>{try{return fs.readFileSync(path,'utf8').trim()}catch{return ''}};
const automatic=()=>!fs.existsSync(base+'manual-updates');
let next=Date.now()+60000;
export function info(){
  const installed=catalog.filter(({id})=>fs.existsSync('/var/lib/auin-model-store/image-peer/'+id+(id.startsWith('flux')?'.gguf':'.safetensors'))).map(m=>m.id);
  return {version,automatic:automatic(),installed,imageState:read('/run/auin-image-state').slice(0,160),backend:read('/run/auin-image-backend')||'Off',last:read(base+'maintenance-result').slice(0,160)};
}
export function healthy(){
  if(fs.existsSync('/opt/auin/pending') && read('/opt/auin/pending')===version)
    fs.unlinkSync('/opt/auin/pending');
}
export function due(){return automatic() && Date.now()>=next;}
export function reboot(){execFile('/sbin/reboot',[]);}
export async function manage({command,model}){
  let text,restart=false;
  try {
    if(command==='image_install' && catalog.some(m=>m.id===model)){
      await exec('/usr/bin/auin-image',['install',model],{timeout:6900000,maxBuffer:2**24});
      text='Image model ready · '+model;
    } else if(command==='image_start'){
      await exec('/usr/bin/auin-image',['start'],{timeout:3600000});
      text=info().backend==='CUDA'?'CUDA image service ready':'Choose an image model first.';
    } else if(command==='image_disable'){
      await exec('/usr/bin/auin-image',['disable']);text='Image service stopped. Files kept.';
    } else if(command==='auto_on'||command==='auto_off'){
      if(command==='auto_off')fs.writeFileSync(base+'manual-updates','1');
      else fs.rmSync(base+'manual-updates',{force:true});
      text=automatic()?'Automatic updates enabled':'Manual updates only';
    } else if(command==='driver'){
      await exec('/usr/bin/auin-nvidia',['provision'],{timeout:3600000,maxBuffer:2**24});
      text='Driver prepared. Restarting device.';restart=true;
    } else if(command==='reboot'){
      text='Restarting device';restart=true;
    } else if(command==='check'||command==='install'){
      next=Date.now()+6*3600000;
      const r=await exec('/usr/bin/node',['/opt/auin/update.mjs',command],{timeout:60000});
      text=r.stdout.trim(); restart=text==='Restart required';
    } else if(command==='diagnose'){
      let ollama=false;
      try{ollama=(await fetch('http://127.0.0.1:11434/api/version',{signal:AbortSignal.timeout(3000)})).ok;}catch{}
      text='AUIN '+version+' · Ollama '+(ollama?'online':'offline')+' · Image engine '+info().backend+' · Storage '+(read('/proc/mounts').includes(' /var/lib/auin-model-store ')?'mounted':'not mounted');
    } else throw Error();
    fs.writeFileSync(base+'maintenance-result',text);
    return {text,restart};
  }catch{
    text=command==='image_start'?'Image startup failed. Check CUDA diagnostics.':command==='driver'?'Driver installation failed. Check supported hardware and free space.':command==='image_install'?'Image installation failed. Check disk space, model availability and memory.':'Maintenance failed. Check connectivity and the local console.';
    fs.writeFileSync(base+'maintenance-result',text);
    return {text:'',error:text};
  }
}
