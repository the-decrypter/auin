import {readFile,writeFile} from 'node:fs/promises';

const spaces = [
  ['chat','Chat','Ask questions, explore sources and compare replies.','M4 4h16v12H9l-5 4z M8 9h8 M8 12h5'],
  ['code','Code','Build a page, edit its source and test the layout.','M7 7l-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16'],
  ['image','Images','Compose a prompt and render it on a shared PC.','M3 4h18v16H3z M3 17l6-6 5 5 3-3 4 4 M16 8h1v1h-1z'],
  ['audio','Voice','Draft a script and direct a browser voice.','M3 10v4 M7 6v12 M12 3v18 M17 7v10 M21 10v4']
];
const links = [
  ['index','Overview','','M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
  ...spaces,
  ['weekly','Weekly trials','','M4 20V11h4v9z M10 20V4h4v16z M16 20V8h4v12z'],
  ['activate','My devices','','M3 4h18v12H3z M12 16v4 M7 20h10'],
  ['install','Install AUIN','','M12 3v12 M7 10l5 5 5-5 M4 16v4h16v-4']
];
function rail(active) {
  const entries = links.map(([id,name,,path],i) =>
    (i===1?'<span>Workspaces</span>':i===5?'<span>Network</span>':'') +
    `<a href="${id==='index'?'/':id==='activate'?'/activate':'/'+id+'.html'}" ${id===active?'aria-current="page"':''}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>${name}</a>`).join('');
  return `<header class="rail"><a class="wordmark" href="/"><svg width="32" height="30" viewBox="0 0 32 30" aria-hidden="true"><path fill="currentColor" d="M0 27L12 3h7L7 27zm11 0L21 7l4 8-6 12zm11 0 5-9 5 9z"/></svg>AUIN</a><button id="nav-toggle" aria-expanded="false" aria-controls="main-nav">Menu</button><nav id="main-nav" aria-label="Main">${entries}</nav><a id="account-link" href="/activate">Sign in</a></header>`;
}

// Parametric line drawings for each workspace.
function plate(id){
  let strokes='';
  for(let i=0;i<35;i++){
    const t=i/34;
    if(id==='chat') strokes+=`<ellipse cx="${85+66*t}" cy="70" rx="43" ry="55" transform="rotate(${-53+106*t} ${85+66*t} 70)"/>`;
    if(id==='code') strokes+=`<path d="M${42+i*2} ${53+i*1.62}l67 -37 51 28 -67 37z"/>`;
    if(id==='image') strokes+=`<rect x="64" y="16" width="108" height="108" rx="${4+t*34}" transform="rotate(${t*90} 118 70) scale(${1-t*.75}) translate(${118/(1-t*.75)-118} ${70/(1-t*.75)-70})"/>`;
    if(id==='audio'){
      const h=8+Math.pow(Math.sin(t*9),2)*47*Math.sin(t*3.14);
      strokes+=`<path d="M${15+i*6} ${70-h}v${h*2}" stroke-width="2.8"/>`;
    }
  }
  return `<svg viewBox="0 0 236 140" fill="none" stroke="currentColor" stroke-width=".95" aria-hidden="true">${strokes}</svg>`;
}
const panels={
  chat:`<div id="starters"><h2>Start a conversation</h2><div class="examples"><button data-fill="Compare the trade-offs between ">Compare options</button><button data-fill="Explain this in simple terms with an example: ">Explain a topic</button><button data-fill="Turn these notes into a concise plan: ">Plan a project</button></div></div>`,
  code:`<section class="bench"><div class="toolbar"><h2>HTML editor</h2><button id="expand" aria-pressed="false">Expand</button><button id="sample">Load example</button><button id="save-file">Download HTML</button></div>
  <textarea id="source" aria-label="HTML source" spellcheck="false" placeholder="Paste HTML here or ask a coding model for a website."></textarea>
  <div class="toolbar"><b>Preview</b><select aria-label="Preview width" id="width"><option value="100%">Full width</option><option value="390px">Phone</option><option value="768px">Tablet</option></select><button id="render">Run preview</button></div>
  <div id="stage"></div><small>Static preview. Scripts and external resources are blocked. Review downloaded code before opening it.</small></section>`,
  image:`<section class="bench" id="gallery"><div class="toolbar"><h2>Image canvas</h2><span id="ratio-label">1:1</span></div>
  <div id="canvas">${plate('image')}</div><p>Generated images appear here. Download them before leaving this page.</p>
  <div class="examples"><button data-fill="Editorial photograph, soft window light, 50 mm lens, ">Photograph</button><button data-fill="Two-colour screen print on textured paper, ">Print</button><button data-fill="Architectural pencil drawing, fine cross-hatching, ">Sketch</button></div></section>`,
  audio:`<section class="bench"><div class="toolbar"><h2>Narration script</h2><button id="save-file">Save script</button></div>
  <textarea id="script" aria-label="Narration script" placeholder="Type or paste a script, or generate one with the assistant."></textarea>
  <output id="duration"></output><label>Voice<select id="voice"></select></label>
  <label>Speed <output id="speed"></output><input id="rate" type="range" min=".6" max="1.8" step=".1" value="1"></label>
  <div class="toolbar"><button class="primary" id="play">Play</button><button id="pause">Pause</button><button id="stop">Stop</button></div><output id="speech-status"></output></section>`
};
export async function buildPages(){
  const style='<link rel="stylesheet" href="/studio.css"></head>';
  const template=(await readFile('chat.html','utf8')).replace('</head>',style);
  for(const [id,title] of spaces){
    const html=template.replace('AI chat · AUIN',title+' · AUIN').replace('<body>',`<body data-space="${id}">`)
      .replace(/<header>.*?<\/header>/,rail(id)).replace('Conversation</h1>',title+'</h1>')
      .replace(/<label>Workspace .*?<\/label>/,`<input type="hidden" id="mode" value="${id}">`)
      .replace('<section id="transcript"',(id==='chat'?panels.chat:'')+'<section id="transcript"')
      .replace('</main>',(id!=='chat'?panels[id]:'')+'</main>')
      .replace('href="/activate" hidden>Sign in',`href="/activate?next=${id}" hidden>Sign in`)
      .replace('Chat controls',title+' controls')
      .replace('>Message<textarea','>'+({code:'Coding request',image:'Image description',audio:'Script brief',chat:'Message'})[id]+'<textarea')
       .replace('<div class="send-line">','<button id="transfer" type="button" hidden></button><div class="send-line">')
      .replace('New conversation',id==='image'?'Clear images':'New conversation');
    await writeFile('dist/'+id+'.html',html);
  }
  for(const id of ['index','activate','weekly','install','online','model-downloads']){
    let page=(await readFile(id+'.html','utf8')).replace(/<header>.*?<\/header>/s,rail(id));
    if(id==='index') page=page.replace('<!-- launcher -->',spaces.map(([key,name,desc]) =>
      `<a class="launch" href="/${key}.html">${plate(key)}<h2>${name}<span>↗</span></h2><p>${desc}</p></a>`).join(''));
    await writeFile('dist/'+id+'.html',page.replace('</head>',style).replace('</body>','<script type="module" src="/navigation.js"></script></body>'));
  }
}
