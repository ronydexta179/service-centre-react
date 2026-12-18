import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { setSelectedTabBadge } from './tabBadge.js';

test('updates the count title and uses the correct favicon type, including zero and large counts', () => {
 const favicon={ type:'image/svg+xml', href:'/favicon.svg' };
 const drawn=[];
 const context={
  beginPath(){},
  arc(){},
  fill(){},
  fillText(value){drawn.push(value);},
 };
 const previousDocument=globalThis.document;
 globalThis.document={
  title:'',
  querySelector:()=>favicon,
  createElement:()=>({getContext:()=>context,toDataURL:()=> 'data:image/png;base64,test'}),
 };
 try{
  setSelectedTabBadge('Pending calls', 101);
  assert.equal(document.title, '(101) Pending calls - Service Centre');
  assert.equal(favicon.type, 'image/png');
  assert.equal(favicon.href, 'data:image/png;base64,test');
  assert.equal(drawn.at(-1), '99+');

  setSelectedTabBadge('Pending calls', 0);
  assert.equal(document.title, '(0) Pending calls - Service Centre');
  assert.equal(drawn.at(-1), '0');

  setSelectedTabBadge('Dashboard', undefined);
  assert.equal(document.title, 'Dashboard - Service Centre');
  assert.equal(favicon.type, 'image/svg+xml');
  assert.equal(favicon.href, '/favicon.svg');
 }finally{
  globalThis.document=previousDocument;
 }
});
