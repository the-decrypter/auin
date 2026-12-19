import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {validate} from './update.mjs';

test('update package is signed, forward-only and limited to known files',()=>{
  const pair=generateKeyPairSync('ed25519');
  const key=pair.publicKey.export({type:'spki',format:'der'}).toString('base64');
  const files=Object.fromEntries(['auin-console','auin-image','manage.mjs','recipe.mjs','image-models.json','relay-worker.mjs'].map(name=>[name,'example']));
  function make(version){
    const body=JSON.stringify({version,platform:'auin-x64-038',files});
    return {body,signature:sign(null,Buffer.from(body),pair.privateKey).toString('base64')};
  }
  const bundle=make('0.3.10');
  assert.equal(validate(bundle,key,'0.3.9').version,'0.3.10');
  assert.equal(validate(bundle,key,'0.3.10'),null);
  assert.equal(validate(bundle,key,'0.4.0'),null);
  assert.throws(()=>validate({...bundle,body:bundle.body+' '},key,'0.3.8'));
  files['../bad']='unexpected';
  assert.throws(()=>validate(make('0.3.11'),key,'0.3.8'));
});

test('catalog checkpoint pins and sizes',()=>{
  const entries=JSON.parse(readFileSync(new URL('../../docs/image-models.json',import.meta.url)));
  assert.equal(entries.length,new Set(entries.map(m=>m.id)).size);
  for(const m of entries){
    assert.match(m.sha256,/^[a-f0-9]{64}$/);
    assert.match(m.revision,/^[a-f0-9]{40}$/);
    assert.match(m.id,/^[a-z0-9_-]+$/);
    assert.match(m.file,/^[a-zA-Z0-9._-]+\.(safetensors|gguf)$/);
    assert.ok(m.bytes>1e9);
  }
});
