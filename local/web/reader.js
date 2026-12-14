import {getDocument,GlobalWorkerOptions} from '/pdf.js';
GlobalWorkerOptions.workerSrc='/pdf-worker.js';
const $=id=>document.getElementById(id);
const view=$('view'), paper=$('paper'),url=new URLSearchParams(location.search).get('pdf');
let doc,n=1,angle=0,zoom=1,revision=0,task,start,box;
const masks=new Map();
function drawMasks(){
  paper.querySelectorAll('.mask').forEach(b=>b.remove());
  const list=masks.get(n)||[];
  $('clear').hidden=!list.length;
  for(const rect of list){
    const b=document.createElement('button');
    b.className='mask';b.textContent='Révéler';
    for(const k of ['left','top','width','height']) b.style[k]=rect[k]*100+'%';
    b.onclick=()=>{list.splice(list.indexOf(rect),1);drawMasks()};
    paper.append(b);
  }
}
function drawing(on){
  paper.classList.toggle('drawing',on);
  $('mask').setAttribute('aria-pressed',String(on));
  $('mask').textContent=on?'Tracer un rectangle…':'Masquer';
}
$('mask').onclick=()=>drawing(!paper.classList.contains('drawing'));
$('clear').onclick=()=>{masks.delete(n);drawMasks()};
function point(e){
 const r=paper.getBoundingClientRect(),clip=x=>Math.max(0,Math.min(1,x));
 return [clip((e.clientX-r.left)/r.width),clip((e.clientY-r.top)/r.height)];
}
paper.onpointerdown=e=>{
 if(!e.isPrimary||!paper.classList.contains('drawing')||e.target.tagName!=='CANVAS')return;
 paper.setPointerCapture(e.pointerId);start=point(e);
 box={left:start[0],top:start[1],width:0,height:0};
 if(!masks.has(n))masks.set(n,[]);
 masks.get(n).push(box);
};
paper.onpointermove=e=>{
 if(!start||!e.isPrimary)return;
 const [x,y]=point(e);
 Object.assign(box,{left:Math.min(x,start[0]),top:Math.min(y,start[1]),width:Math.abs(x-start[0]),height:Math.abs(y-start[1])});
 drawMasks();
};
paper.onpointerup=paper.onpointercancel=e=>{
 if(!start||!e.isPrimary)return;
 if(box.width<.01||box.height<.01)masks.get(n)?.pop();
 start=null;drawing(false);drawMasks();
};
function failure(){
 paper.textContent='Lecture impossible. Ouvrez le fichier original depuis la séance.';
}
async function render(){
 if(!doc||!view.clientHeight)return;
 const turn=++revision;task?.cancel();
 try{
 const page=await doc.getPage(n);if(turn!==revision)return;
 const rotation=(page.rotate+angle)%360;
 const base=page.getViewport({scale:1,rotation});
 const scale=Math.min((view.clientWidth-8)/base.width,(view.clientHeight-8)/base.height)*zoom;
 const vp=page.getViewport({scale,rotation});
 const canvas=document.createElement('canvas');
 const d=Math.min(2,8192/Math.max(vp.width,vp.height),Math.sqrt(12000000/(vp.width*vp.height)));
 canvas.width=Math.ceil(vp.width*d);canvas.height=Math.ceil(vp.height*d);
 canvas.style.width=vp.width+'px';canvas.style.height=vp.height+'px';
 task=page.render({canvasContext:canvas.getContext('2d'),viewport:vp,transform:[d,0,0,d,0,0]});
 await task.promise;if(turn!==revision)return;
 paper.replaceChildren(canvas);drawMasks();
 $('num').textContent=n+' / '+doc.numPages;
 $('prev').disabled=n===1;$('next').disabled=n===doc.numPages;
 $('less').disabled=zoom<=.5;$('more').disabled=zoom>=4;
 }catch(e){if(turn===revision)failure()}
}
$('prev').onclick=()=>{if(n>1){n--;render()}};
$('next').onclick=()=>{if(n<doc?.numPages){n++;render()}};
$('rotate').onclick=()=>{
 angle=(angle+90)%360;
 for(const list of masks.values())for(const r of list)Object.assign(r,{left:1-r.top-r.height,top:r.left,width:r.height,height:r.width});
 render();
};
$('fit').onclick=()=>{zoom=1;render()};
$('less').onclick=()=>{zoom=Math.max(.5,zoom-.25);render()};
$('more').onclick=()=>{zoom=Math.min(4,zoom+.25);render()};
try{
 if(!/^\/resource\/[a-f0-9]{32}\/[a-f0-9]{32}\.pdf$/.test(url))throw Error();
 doc=await getDocument({url,isEvalSupported:false}).promise;
 new ResizeObserver(render).observe(view);
}catch{failure()}
