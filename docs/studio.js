import {renderPreview} from './website-preview.js';
const el = id => document.getElementById(id);
let dirty = false;
function download(input,name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([input.value],{type:'text/plain;charset=utf-8'}));
  link.download = name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function load(input,value) {
  if (dirty && input.value && !confirm('Replace your edits with this version?')) return;
  input.value=value;
  input.dispatchEvent(new Event('input'));
  dirty=false;
  if (el('render')) el('render').click();
}
export function offerOutput(space,value,row){
  const code = space === 'code';
  if (!code && space !== 'audio') return;
  const text = code ? value.match(/\x60{3}html\s*\n([\s\S]*?)(?:\x60{3}|$)/i)?.[1] ??
    (/^\s*<(?:!doctype html|html\b)/i.test(value) ? value : null) : value;
  if (!text) return;
  const target = el(code?'source':'script');
  const apply = document.createElement('button');
  apply.textContent = code?'Open in editor':'Use script';
  apply.onclick = () => {load(target,text);target.focus();};
  row.append(apply);
  if (!target.value) load(target,text);
}
export function setupStudio(space){
  document.querySelectorAll('[data-fill]').forEach(button => button.onclick = () => {
    const prompt = el('prompt');
    prompt.value = (button.dataset.fill + prompt.value).slice(0,prompt.maxLength);
    prompt.focus();
    prompt.dispatchEvent(new Event('input'));
  });
  if (space==='image') {
    el('prompt').maxLength=1500;
    el('image-ratio').onchange = event => {
      el('ratio-label').textContent = event.target.value;
      el('canvas').style.aspectRatio = event.target.value.replace(':','/');
    };
    return;
  }
  if (space==='chat') return;
  const input = el(space==='code'?'source':'script');
  el('save-file').onclick = ()=>download(input,space==='code'?'index.html':'narration.txt');
  input.addEventListener('input',()=>{dirty=true; el('save-file').disabled=!input.value.trim();});
  el('save-file').disabled=true;
  if (space==='code'){
    el('expand').onclick=()=>{
      const expanded=document.body.classList.toggle('wide-editor');
      el('expand').textContent=expanded?'Show assistant':'Expand';
      el('expand').setAttribute('aria-pressed',String(expanded));
    };
    el('render').onclick=()=>renderPreview(input.value,el('stage'));
    el('width').onchange=()=>{el('stage').style.width=el('width').value;};
    el('sample').onclick=()=> load(input,`<style>
body{margin:8%;font:18px Georgia;color:#162653;background:#f4f5fe}
h1{font-size:clamp(40px,8vw,90px);font-weight:normal;line-height:1}
p{max-width:38ch;line-height:1.6}
</style>
<main>
  <small>Field notes / 01</small>
  <h1>Along the coast</h1>
  <p>A journal of early mornings, quiet harbours and the changing North Sea.</p>
</main>`);
    return;
  }
  const speech=window.speechSynthesis;
  const rate=el('rate');
  function count(){
    const words=input.value.match(/\S+/g)?.length || 0;
    el('duration').textContent=words+' words · about '+Math.ceil(words*60/(150*Number(rate.value)))+' seconds';
    el('speed').textContent=rate.value+'×';
    el('play').disabled=!speech || !words;
  }
  rate.oninput=input.oninput=count;
  count();
  const pause=el('pause'),stop=el('stop');
  function reset(){pause.disabled=stop.disabled=true;pause.textContent='Pause';}
  reset();
  if (!speech) {el('speech-status').textContent='Speech playback is unavailable in this browser.';return;}
  function voices(){
    const selected=el('voice').value;
    const options=speech.getVoices().map(v=>new Option(v.name+' · '+v.lang,v.voiceURI));
    el('voice').replaceChildren(new Option('Browser default',''),...options);
    if(options.some(o=>o.value===selected)) el('voice').value=selected;
  }
  voices();
  speech.onvoiceschanged=voices;
  let current;
  el('play').onclick=()=>{
    speech.cancel();
    const utterance=new SpeechSynthesisUtterance(input.value);
    current=utterance;
    utterance.voice=speech.getVoices().find(v=>v.voiceURI===el('voice').value)||null;
    utterance.rate=Number(rate.value);
    utterance.onend=()=>{if(current===utterance)reset();};
    utterance.onerror=()=>{if(current===utterance){reset();el('speech-status').textContent='Playback failed. Try another voice.';}};
    el('speech-status').textContent='';
    reset();
    pause.disabled=stop.disabled=false;
    speech.speak(utterance);
  };
  pause.onclick=()=>{
    if(pause.textContent==='Resume'){speech.resume();pause.textContent='Pause';}
    else{speech.pause();pause.textContent='Resume';}
  };
  stop.onclick=()=>{current=null;speech.cancel();reset();};
  window.addEventListener('pagehide',()=>speech.cancel());
}
