import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { setSelectedTabBadge, showSelectedTabBadge } from './tabBadge.js';

test('updates the count title and uses the correct favicon type, including zero and large counts', () => {
 const favicon={ type:'image/svg+xml', href:'/favicon.svg' };
 const drawn=[];
 const context={
  beginPath(){},
  arc(){},
  fill(){},
  fillText(value){drawn.push({value,font:this.font});},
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
  assert.equal(drawn.at(-1).value, '99+');
  assert.ok(parseInt(context.font.split(' ')[1],10)>24);

  setSelectedTabBadge('Pending calls', 0);
  assert.equal(document.title, '(0) Pending calls - Service Centre');
  assert.equal(drawn.at(-1).value, '0');
  assert.ok(parseInt(context.font.split(' ')[1],10)>24);

  setSelectedTabBadge('Dashboard', undefined);
  assert.equal(document.title, 'Dashboard - Service Centre');
  assert.equal(favicon.type, 'image/svg+xml');
  assert.equal(favicon.href, '/favicon.svg');
 }finally{
  globalThis.document=previousDocument;
 }
});

test('hides the badge after 3.5 seconds and cancels stale timers', (t) => {
 t.mock.timers.enable({apis:['setTimeout']});
 const favicon={type:'image/svg+xml',href:'/favicon.svg'};
 const previousDocument=globalThis.document;
 globalThis.document={
  title:'',
  querySelector:()=>favicon,
  createElement:()=>({
   getContext:()=>({beginPath(){},arc(){},fill(){},fillText(){}}),
   toDataURL:()=> 'data:image/png;base64,test',
  }),
 };
 try{
  const cancel=showSelectedTabBadge('Pending calls', 12);
  t.mock.timers.tick(3499);
  assert.equal(document.title, '(12) Pending calls - Service Centre');
  assert.equal(favicon.type, 'image/png');

  cancel();
  showSelectedTabBadge('Delivery notes', 3);
  t.mock.timers.tick(1);
  assert.equal(document.title, '(3) Delivery notes - Service Centre');
  t.mock.timers.tick(3498);
  assert.equal(document.title, '(3) Delivery notes - Service Centre');
  t.mock.timers.tick(1);
  assert.equal(document.title, 'Delivery notes - Service Centre');
  assert.equal(favicon.type, 'image/svg+xml');
  assert.equal(favicon.href, '/favicon.svg');
 }finally{
  globalThis.document=previousDocument;
 }
});
