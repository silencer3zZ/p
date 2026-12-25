// A still tree drawn at twice the phone resolution, independent of WebGL.
function paintSpruce(){
 const g=$("spruce").getContext("2d");
 if(!g)return;
 let seed=81;
 const rnd=()=>((seed=seed*16807%2147483647)-1)/2147483646;
 g.scale(2,2);
 function dot(x,y,r,c){
  g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();
 }
 function line(x,y,u,v,c,w){
  g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.strokeStyle=c;g.lineWidth=w;g.stroke();
 }
 function spark(x,y,r){
  const gradient=g.createRadialGradient(x,y,0,x,y,r);
  gradient.addColorStop(0,"#ffe799e6");gradient.addColorStop(.22,"#ffc75e80");gradient.addColorStop(1,"#ffae3000");
  dot(x,y,r,gradient);dot(x,y,r*.145,"#fff8d7");
 }
 g.lineCap="round";
 g.fillStyle="#04211c88";g.beginPath();g.ellipse(200,455,120,10,0,0,2*Math.PI);g.fill();
 line(200,405,200,449,"#66432a",24);line(196,416,196,449,"#be8652",4);
 const greens=["#154e3a","#205740","#226345","#34805a","#589469","#92ad74"];
 for(let j=8;j>=0;j--){
  const y=67+j*41,R=32+j*18;
  for(const side of [-1,1]){
   for(let k=0;k<19;k++){
    const r=R*(1-k/21)*(0.88+rnd()*.17);
    const x=200+side*r,v=y+25+45*k/18+rnd()*13;
    const base=y-27+25*k/18;
    line(200,base,x,v,"#072f25",14);
    for(let l=0;l<46;l++){
     const t=l/45,dx=200+(x-200)*t,dy=base+(v-base)*t;
     const len=(10+15*rnd())*(1-.43*t);
     const a=.3+rnd()*2.1;
     line(dx,dy,dx+side*len*Math.sin(a),dy+len*Math.cos(a),greens[Math.floor(rnd()*(k%3===0?6:4))],.6+1.9*rnd());
    }
   }
  }
  if(j%2===0){
   const curve=t=>[200+R*(2*t-1),y+33+20*Math.sin(Math.PI*t)];
   g.beginPath();
   for(let k=0;k<=90;k++){const [x,v]=curve(k/90);g.lineTo(x,v)}
   g.strokeStyle="#f6ca80aa";g.lineWidth=1.2;g.stroke();
   for(let k=0;k<=j*2+6;k++){const [x,v]=curve(k/(j*2+6));spark(x,v,7+rnd()*8)}
  }
 }
 for(let k=0;k<145;k++){
  const y=96+330*rnd(),x=200+(rnd()-.5)*y*.86;
  if(k%6===0){
   const r=3+rnd()*4;
   dot(x,y,r,"#a42d24");dot(x-r*.2,y-r*.27,r*.38,"#f79a70");
  }else spark(x,y,3+8*rnd());
 }
 for(let i=0;i<80;i++){
  const x=rnd()*400,y=rnd()*475;
  if(Math.abs(x-200)>.42*y)dot(x,y,rnd()*1.4+.3,"#ffeabd88");
 }
 spark(200,46,40);
 g.beginPath();
 for(let i=0;i<10;i++){
  const a=i*Math.PI/5,r=i%2?11:26;
  g.lineTo(200+r*Math.sin(a),46-r*Math.cos(a));
 }
 g.closePath();g.fillStyle="#ffdf8c";g.fill();g.strokeStyle="#fff8ca";g.stroke();spark(200,46,16);
}
const tree=$("lightTree"),box=$("lightbox"),photo=$("fullPhoto"),quality=$("quality");
let gallery=[],current=0,photoVisit=0,photoURL,thumbURLs=[],lastButton;
let scene,loading=false,unavailable=false,interacted=false,version=0;
function setImage(blob){
 const url=URL.createObjectURL(blob);
 if(photoURL)URL.revokeObjectURL(photoURL);
 photo.src=url;photoURL=url;
}
function showPhoto(n){
 if(!gallery.length)return;
 interacted=true;
 if(box.hidden){lastButton=document.activeElement;box.hidden=false;$("closePhoto").focus()}
 current=(n+gallery.length)%gallery.length;
 const row=gallery[current],visit=++photoVisit;
 $("photoIndex").textContent=(current+1)+" / "+gallery.length;
 photo.alt="第 "+(current+1)+" 张照片";
 setImage(row.blob);
 quality.disabled=true;
 quality.textContent="正在加载高清照片…";
 highPhoto(row).then(async blob=>{
  if(visit!==photoVisit)return;
  const im=await toBitmap(blob);im.close?.();
  if(visit===photoVisit){
   setImage(blob);
   quality.textContent="已显示高清照片";
  }
 }).catch(()=>{
  if(visit===photoVisit){
   quality.textContent="当前为预览图，点此重试高清照片";quality.disabled=false;
  }
 });
}
function closePhoto(){
 if(box.hidden)return;
 photoVisit++;
 box.hidden=true;
 photo.removeAttribute("src");
 if(photoURL)URL.revokeObjectURL(photoURL);
 photoURL=null;lastButton?.focus();
}
function renderTree(){
 closePhoto();
 gallery=rows.filter(r=>r.blob);
 const root=$("ornaments");
 root.textContent="";
 thumbURLs.forEach(u=>URL.revokeObjectURL(u));thumbURLs=[];
 $("liteCount").textContent=gallery.length?gallery.length+" 张回忆 · 轻点照片放大":"还没有照片";
 $("openPhotos").disabled=!gallery.length;
 const slots=[[50,24,-5],[38,42,5],[62,42,-4],[27,60,-6],[50,60,2],[73,60,6],[16,78,5],[39,78,-4],[61,78,4],[84,78,-5]];
 gallery.forEach((row,i)=>{
  const [x,y,angle]=slots[i];
  const button=document.createElement("button");
  button.style.cssText="left:"+x+"%;top:"+y+"%;--angle:"+angle+"deg";
  const img=document.createElement("img");
  img.alt="第 "+(i+1)+" 张回忆";
  const url=URL.createObjectURL(row.blob);thumbURLs.push(url);img.src=url;
  button.append(img);button.onclick=()=>showPhoto(i);root.append(button);
 });
}
function wireAlbum(){
 tree.addEventListener("pointerdown",()=>interacted=true);
 tree.addEventListener("keydown",()=>interacted=true);
 $("openPhotos").onclick=()=>showPhoto(0);
 $("prevPhoto").onclick=()=>showPhoto(current-1);
 $("nextPhoto").onclick=()=>showPhoto(current+1);
 $("closePhoto").onclick=closePhoto;
 box.onclick=e=>{if(e.target===box)closePhoto()};
 quality.onclick=()=>showPhoto(current);
 let touch;
 box.addEventListener("touchstart",e=>{
  const start=e.touches[0];
  touch=e.touches.length===1?{x:start.clientX,y:start.clientY,button:e.target.closest("button")}:null;
 },{passive:true});
 box.addEventListener("touchcancel",()=>touch=null,{passive:true});
 box.addEventListener("touchend",e=>{
  if(!touch||!e.changedTouches.length)return;
  const end=e.changedTouches[0],dx=end.clientX-touch.x,dy=end.clientY-touch.y;
  const button=touch.button;
  touch=null;
  if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)){
   if(e.cancelable)e.preventDefault();
   showPhoto(current+(dx<0?1:-1));
  }else if(button&&!button.disabled&&e.cancelable&&Math.hypot(dx,dy)<12&&
            button.contains(document.elementFromPoint(end.clientX,end.clientY))){
   // After a fling, some touch browsers suppress the first synthetic click.
   e.preventDefault();
   button.click();
  }
 },{passive:false});
 addEventListener("online",()=>{
  const visit=photoVisit;
  setTimeout(()=>{
   if(visit===photoVisit&&!box.hidden&&!quality.disabled)showPhoto(current);
  },650);
 });
 addEventListener("keydown",e=>{
  if(box.hidden)return;
  if(e.key==="Escape")closePhoto();
  if(e.key==="ArrowLeft")showPhoto(current-1);
  if(e.key==="ArrowRight")showPhoto(current+1);
 });
 $("switchAlbum").onclick=$("panelAlbum").onclick=()=>showTree();
 $("enterScene").onclick=()=>{if(scene)showScene();else start3D(true)};
 $("scene").addEventListener("webglcontextlost",()=>stopScene());
}

async function refreshAlbum(){
 version++;renderTree();
 if(scene){try{await scene.refresh()}catch{stopScene()}}
}
function showTree(){
 interacted=true;
 try{scene?.hide()}catch{}
 tree.hidden=false;
 document.body.classList.add("photo-only");
 $("panel").classList.add("closed");
 $("openPhotos").focus({preventScroll:true});
}
function showScene(){
 if(!scene||unavailable||!box.hidden||vault.open)return;
 tree.hidden=true;
 document.body.classList.remove("photo-only","ui-hidden");
 scene.resume();
}
function stopScene(){
 unavailable=true;
 showTree();scene=null;
 $("enterScene").hidden=true;
 $("sceneInfo").textContent="当前设备无法显示 3D，可在这里浏览照片。";
}
let moduleTry=0;
async function start3D(asked=false){
 if(loading||unavailable||scene)return;
 if(!window.WebGL2RenderingContext){stopScene();return}
 const button=$("enterScene"),info=$("sceneInfo"),start=performance.now();
 loading=true;
 button.disabled=true;button.textContent="正在加载手势树…";
 const timer=setTimeout(()=>{if(loading)info.textContent="手势场景仍在加载，可以先点开照片。"},3800);
 let initialized=false,deadline;
 try{
  const name="./scene-v5.js"+(moduleTry?"?retry="+moduleTry:"");moduleTry++;
  const mod=await Promise.race([import(name),new Promise((_,reject)=>deadline=setTimeout(()=>reject(Error()),22000))]);
  clearTimeout(deadline);
  initialized=true;
  const initial=version;
  const active=await mod.startScene({rows,toBitmap,addFiles,dateCaption,highPhoto,store,stopScene});
  if(unavailable)return;
  scene=active;
  if(version!==initial)await scene.refresh();
  button.textContent="手势圣诞树";info.textContent="";
  if(asked||(!interacted&&performance.now()-start<5000))showScene();
 }catch{
  if(initialized||unavailable)stopScene();
  else{
   button.textContent="重试手势树";
   info.textContent="手势场景加载失败，照片仍可查看。";
  }
 }finally{
  clearTimeout(timer);clearTimeout(deadline);loading=false;button.disabled=false;
 }
}
const form=$("unlock"),pw=$("secret"),msg=$("msg"),submit=form.querySelector("button");
form.setAttribute("data-ready","true");$("loadAgain")?.remove();
const intro=form.querySelector("p");
if(/^[av][0-9a-f]{32}$/.test(currentLink)){
 intro.textContent=currentLink[0]==="a"?"输入管理密码，添加或更换照片":"输入查看密码，点亮属于我们的圣诞树";
 submit.textContent="点亮圣诞树";submit.disabled=false;
}else{
 intro.textContent="请打开完整的管理或查看链接，保留 # 和后面的所有字符。";
 pw.hidden=true;pw.required=false;submit.hidden=true;
}
addEventListener("hashchange",()=>location.reload());
form.onsubmit=async e=>{
 e.preventDefault();
 if(submit.disabled||submit.hidden)return;
 submit.disabled=true;
 try{
  await enter(pw.value.trim(),text=>msg.textContent=text);
 }catch(err){
  msg.textContent=err.message||"未能解锁，请重新打开完整链接。";
  submit.disabled=false;pw.select();return;
 }
 pw.value="";
 try{
  document.body.classList.add("photo-only");
  document.body.classList.toggle("guest",!admin);
  document.body.append($("sceneUI").content.cloneNode(true));
  setupVault();wireAlbum();renderTree();
  try{paintSpruce()}catch{}
  tree.hidden=false;
  $("gate").remove();
  if(!new URLSearchParams(location.search).has("lite")&&!navigator.connection?.saveData){
   requestAnimationFrame(()=>setTimeout(()=>start3D(),80));
  }
 }catch{
  msg.textContent="当前浏览器未能显示照片，请刷新重试。";
  pw.hidden=true;pw.required=false;submit.disabled=false;submit.textContent="重新加载";
  form.onsubmit=e=>{e.preventDefault();location.reload()};
 }
};
addEventListener("pageshow",e=>{if(e.persisted)location.reload()});
