export function setSelectedTabBadge(activeLabel, count) {
 document.title=count == null ? `${activeLabel} - Service Centre` : `(${count}) ${activeLabel} - Service Centre`;
 let favicon=document.querySelector('link[rel="icon"]');
 if(!favicon){
  favicon=document.createElement('link');
  favicon.rel='icon';
  document.head.appendChild(favicon);
 }
 if(count == null){
  favicon.type='image/svg+xml';
  favicon.href='/favicon.svg';
  return;
 }
 const canvas=document.createElement('canvas');
 canvas.width=64;
 canvas.height=64;
 const context=canvas.getContext('2d');
 if(!context)throw new Error('Could not render the tab count badge.');
 context.fillStyle='#142b45';
 context.beginPath();
 context.arc(32,32,32,0,Math.PI*2);
 context.fill();
 context.fillStyle='#167c78';
 context.beginPath();
 context.arc(32,32,23,0,Math.PI*2);
 context.fill();
 context.fillStyle='#ffffff';
 context.textAlign='center';
 context.textBaseline='middle';
 context.font='700 24px Arial';
 context.fillText(count>99?'99+':String(count),32,33);
 favicon.type='image/png';
 favicon.href=canvas.toDataURL('image/png');
}

export function showSelectedTabBadge(activeLabel, count) {
 setSelectedTabBadge(activeLabel, count);
 if(count == null)return;
 const timeout=setTimeout(()=>setSelectedTabBadge(activeLabel), 5000);
 return ()=>clearTimeout(timeout);
}
