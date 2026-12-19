import {readFileSync} from 'node:fs';
const catalog = JSON.parse(readFileSync(new URL('./image-models.json',import.meta.url),'utf8'));
const item = catalog.find(m => m.id === process.argv[2]);
if (!item) process.exit(2);
const {id,name,repo,revision,file,sha256,bytes,steps,cfg} = item;
console.log(process.argv[3] === 'name' ? name : [id,'https://huggingface.co/'+repo+'/resolve/'+revision+'/'+file,sha256,bytes,steps,cfg].join(' '));
