import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { createInvoicePdf } from './invoicePdf.js';

const invoice = count => ({
 department:'AC',
 invoiceNumber:'TEST-AC',
 invoiceDate:'2026-12-21',
 clientName:'Example Client',
 subtotal:count*5000,
 lineItems:Array.from({length:count},(_,index)=>({
  model:'Model A',
  description:`ITEM_MARKER_${String(index+1).padStart(3,'0')}`,
  quantity:1,
  unitPrice:5000,
 })),
});

function textFromStreams(streams) {
 return streams.flatMap(stream => {
  const contents=Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
  return [...contents.matchAll(/<([0-9a-f]+)>\s*Tj/gi)].map(match=>Buffer.from(match[1],'hex').toString('latin1'));
 });
}

function documentText(document) {
 const streams=document.context.enumerateIndirectObjects().map(([,object])=>object).filter(object=>object instanceof PDFRawStream);
 return textFromStreams(streams);
}

function pageText(document, page) {
 const contents=page.node.Contents();
 const streams=contents instanceof PDFArray
  ? Array.from({length:contents.size()},(_,index)=>document.context.lookup(contents.get(index)))
  : [contents];
 return textFromStreams(streams.filter(stream=>stream instanceof PDFRawStream));
}

test('ordinary AC invoices fit on one A4 page without dropping items or payment details', async t=>{
 t.mock.method(globalThis,'fetch',async()=>({ok:false}));
 for(const count of [12,16,18]){
  const document=await PDFDocument.load(await createInvoicePdf(invoice(count)));
  assert.equal(document.getPageCount(),1,`${count} items should fit on one page`);
  const {width,height}=document.getPage(0).getSize();
  assert.equal(width,595.28);
  assert.equal(height,841.89);
  const text=documentText(document);
  for(let index=1;index<=count;index++)assert.ok(text.includes(`ITEM_MARKER_${String(index).padStart(3,'0')}`));
  assert.ok(text.includes('Conditions'));
  assert.ok(text.includes('PAYMENT DETAILS'));
  assert.ok(text.includes('1290287994125'));
 }
});

test('long AC item groups continue across pages without losing rows or footer details', async t=>{
 t.mock.method(globalThis,'fetch',async()=>({ok:false}));
 const document=await PDFDocument.load(await createInvoicePdf(invoice(40)));
 assert.ok(document.getPageCount()>1);
 const pages=document.getPages().map(page=>pageText(document,page));
 assert.ok(pages[0].includes('ITEM_MARKER_001'));
 const text=pages.flat();
 for(let index=1;index<=40;index++)assert.ok(text.includes(`ITEM_MARKER_${String(index).padStart(3,'0')}`));
 assert.ok(text.includes('Conditions'));
 assert.ok(text.includes('PAYMENT DETAILS'));
 assert.ok(text.includes('1290287994125'));
});

test('long model names do not overlap the following item', async t=>{
 t.mock.method(globalThis,'fetch',async()=>({ok:false}));
 const data=invoice(2);
 data.lineItems[0].model='W'.repeat(100);
 data.lineItems[1].model='Another model';
 const document=await PDFDocument.load(await createInvoicePdf(data));
 const contents=document.getPage(0).node.Contents();
 const stream=document.context.lookup(contents.get(0));
 const source=Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
 const positions=[...source.matchAll(/1 0 0 1 [\d.]+ ([\d.]+) Tm\s*<([0-9a-f]+)>\s*Tj/gi)]
  .map(([,y,hex])=>({y:Number(y),text:Buffer.from(hex,'hex').toString('latin1')}));
 const modelLines=positions.filter(item=>/^W+$/.test(item.text));
 const nextItem=positions.find(item=>item.text==='ITEM_MARKER_002');
 assert.ok(modelLines.length>1);
 assert.ok(nextItem.y<Math.min(...modelLines.map(item=>item.y))-8);
});
