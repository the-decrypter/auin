import fs from 'node:fs';
import {verify,createPublicKey} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const base='/opt/auin/';
const files=['relay-worker.mjs','auin-image','auin-console','recipe.mjs','image-models.json','manage.mjs'];
const channel='https://github.com/the-decrypter/auin/releases/latest/download/auin-update.json';
const read=name=>fs.readFileSync(base+name,'utf8').trim();
const version=v=>/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v) ? v.split('.').reduce((a,b)=>a*1000+Number(b),0) : -1;
function point(name,target) {
  fs.rmSync(base+name+'.new',{force:true});
  fs.symlinkSync(target,base+name+'.new');
  fs.renameSync(base+name+'.new',base+name);
}
export function validate(bundle,key,current) {
  const {body,signature}=bundle;
  if (typeof body!=='string'||!verify(null,Buffer.from(body),createPublicKey({key:Buffer.from(key,'base64'),format:'der',type:'spki'}),Buffer.from(signature,'base64'))) throw Error('Update signature invalid');
  const data=JSON.parse(body);
  if(data.platform!=='auin-x64-038'||version(data.version)<0||version(current)<0||
    Object.keys(data.files).length!==files.length||files.some(f=>typeof data.files[f]!=='string'||!data.files[f].length)) throw Error('Incompatible update');
  return version(data.version)>version(current)?data:null;
}
export function perform(action) {
  const current=read('current/version');
  if(action==='version')return current;

  if(action==='rollback'){
    if(!fs.existsSync(base+'previous')||fs.readlinkSync(base+'previous')===fs.readlinkSync(base+'current'))return 'No earlier version';
    fs.writeFileSync('/var/lib/auin/manual-updates','1');
    point('current',fs.readlinkSync(base+'previous'));
    fs.rmSync(base+'pending',{force:true});
    execFileSync('sync');
    return 'Restart required';
  }
  if(!['check','install'].includes(action))throw Error('Unknown update action');
  const raw=execFileSync('curl',['-fsSL','--proto','=https','--proto-redir','=https','--max-time','35','--max-filesize','1048576',channel],{maxBuffer:1048576});
  const release=validate(JSON.parse(raw),read('update-public.key'),current);
  if(!release)return 'Up to date · '+current;
  if(action==='check')return 'Available · '+release.version;
  if(fs.existsSync(base+'pending'))throw Error('Restart pending');
  // Keep the factory version and one working rollback target.
  const keep=['current','previous'].filter(f=>fs.existsSync(base+f)).map(f=>fs.readlinkSync(base+f));
  for(const name of fs.readdirSync(base)){
    if(/^release-[A-Za-z0-9]{6}$/.test(name) && !keep.includes(name)) fs.rmSync(base+name,{recursive:true,force:true});
  }
  const stage=fs.mkdtempSync(base+'release-');
  try{
    fs.chmodSync(stage,0o755);
    for(const file of files) {
      const dest=stage+'/'+file;
      fs.writeFileSync(dest,release.files[file],{mode:0o755});
      if(file.endsWith('.mjs'))execFileSync('/usr/bin/node',['--check',dest]);
      else if(file.endsWith('.json')) JSON.parse(release.files[file]);
      else execFileSync('/bin/sh',['-n',dest]);
    }
    fs.writeFileSync(stage+'/version',release.version);
    point('previous',fs.readlinkSync(base+'current'));
    fs.writeFileSync(base+'pending',release.version);
    execFileSync('sync');
    point('current',stage.slice(base.length));
    execFileSync('sync');
    return 'Restart required';
  } finally {
    if(fs.realpathSync(base+'current')!==stage) fs.rmSync(stage,{recursive:true,force:true});
  }
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const lock='/run/auin-updater.lock';
  let locked=false;
  try {
    fs.mkdirSync(lock);
    locked=true;
    console.log(perform(process.argv[2]));
  }
  catch { console.error('Update unavailable or verification failed.');process.exitCode=1; }
  finally {if(locked)fs.rmdirSync(lock);}
}
