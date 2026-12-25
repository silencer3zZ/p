// Inline with the page so the photo tree can open without any further requests.
const $ = id => document.getElementById(id);
const utf8 = new TextEncoder();
const decode = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const json = b => JSON.parse(new TextDecoder().decode(b));
const currentLink = location.hash.slice(1);
const store = {
 getItem(k){try{return localStorage.getItem(k)}catch{return null}},
 setItem(k,v){try{localStorage.setItem(k,v)}catch{}},
 removeItem(k){try{localStorage.removeItem(k)}catch{}}
};
let admin=false, rows=[], dirty=false, albumKey, viewer, original, revision, packedPreview;
function base64(data){
 const parts=[];
 for(let i=0;i<data.length;i+=24576)parts.push(btoa(String.fromCharCode(...data.subarray(i,i+24576))));
 return parts.join("");
}
function openBox(key,data,label=""){
 return crypto.subtle.decrypt({name:"AES-GCM",iv:data.subarray(0,12),additionalData:utf8.encode(label)},key,data.subarray(12));
}
async function seal(data,label){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:utf8.encode(label)},albumKey,data);
 const joined=new Uint8Array(12+cipher.byteLength);
 joined.set(iv);joined.set(new Uint8Array(cipher),12);
 return base64(joined);
}
async function enter(password,progress){
 if(!/^[av][0-9a-f]{32}$/.test(currentLink))throw Error("请使用完整专属链接，保留 # 和后面的字符。");
 if(!window.crypto||!crypto.subtle)throw Error("请在新版 Safari 或 Chrome 中打开完整的 HTTPS 链接。");
 const cfg=JSON.parse($("lockData").textContent);
 const item=cfg[currentLink[0]];
 progress("正在核对密码…");
 const material=await crypto.subtle.importKey("raw",utf8.encode(currentLink+":"+password),"PBKDF2",false,["deriveKey"]);
 const k=await crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt:decode(item.salt),iterations:cfg.iterations},material,{name:"AES-GCM",length:256},false,["decrypt"]);
 let unlocked;
 try{unlocked=json(await openBox(k,decode(item.box)))}
 catch{throw Error("链接和密码不匹配，请确认使用对应的密码。")}
 const owner=currentLink[0]==="a";
 const key=await crypto.subtle.importKey("raw",decode(unlocked.key),"AES-GCM",false,owner?["decrypt","encrypt"]:["decrypt"]);
 progress("正在点亮照片…");
 try{
  const preview=$("albumData").textContent.trim();
  const data=json(await openBox(key,decode(preview),"tree-preview-v2"));
  if(data.v!==2||!Array.isArray(data.photos)||data.photos.length>10)throw Error();
  const entries=data.photos.map((photo,index)=>{
   if(!/^[0-9a-f]{32}$/.test(photo.id)||!photo.data)throw Error();
   return {photo,index,thumb:new Blob([decode(photo.data)],{type:"image/jpeg"})};
  });
  rows=Array.from({length:10},(_,i)=>{
   const entry=entries[i];
   return {id:String(i),entry,blob:entry?.thumb,caption:entry?.photo.caption||"",fp:entry?.photo.fp};
  });
  packedPreview=preview;original=entries;
 }catch{throw Error("相册没有加载完整，请刷新页面后再试。")}
 admin=owner;viewer=owner?unlocked.viewer:currentLink;albumKey=key;
}
function viewerLink(){return new URL("./?lite",location.href).href+"#"+viewer}
async function highPhoto(row){
 const entry=row.entry;
 if(!entry)return row.blob;
 if(entry.full)return entry.full;
 if(!entry.loading){
  entry.loading=readLarge(entry).finally(()=>{entry.loading=null});
 }
 return entry.loading;
}
async function readLarge(entry){
 // Check the identity on every response. A cached image from another
 // album revision must never replace this preview.
 const url=new URL("hd/"+entry.index+".txt",location.href);
 const label="hd-v2:"+entry.photo.id;
 const ctrl=new AbortController();
 const timer=setTimeout(()=>ctrl.abort(),18000);
 try{
  const response=await fetch(url,{credentials:"omit",signal:ctrl.signal,cache:"no-cache"});
  if(!response.ok)throw Error();
  const encoded=(await response.text()).trim();
  const data=await openBox(albumKey,decode(encoded),label);
  entry.full=new Blob([data],{type:"image/jpeg"});
  if(admin)entry.encoded=encoded;
  return entry.full;
 }catch{
  throw Error("第 "+(entry.index+1)+" 张高清照片还未载入。请稍后重试，已编辑的内容仍在本页。");
 }finally{clearTimeout(timer)}
}
async function change(row,blob,caption=""){
 if(!admin||!rows.includes(row))throw Error("请用管理链接登录。");
 Object.assign(row,{blob,caption,entry:null,fp:null});
 dirty=true;
}
// Serialize source data deterministically to use the Git blob ID as a write guard.
const serialize=(preview,photos)=>JSON.stringify({preview,photos})+"\n";
async function getRevision(){
 if(revision)return revision;
 const pending=original.slice();
 async function load(){
  while(pending.length){
   const entry=pending.shift();
   if(!entry.encoded)await highPhoto({entry});
  }
 }
 await Promise.all([load(),load()]);
 const data=serialize(packedPreview,original.map(r=>r.encoded));
 const gitBlob=utf8.encode("blob "+data.length+"\0"+data);
 const hash=await crypto.subtle.digest("SHA-1",gitBlob);
 revision=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
 return revision;
}
async function pack(){
 if(!admin||!dirty)throw Error("没有待保存的更改。");
 const photos=[],small=[];
 for(const row of rows){
  if(!row.blob)continue;
  if(row.entry){
   if(!row.entry.encoded)await highPhoto(row);
   photos.push(row.entry.encoded);
   small.push(row.entry.photo);
  }else{
   const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");
   const bm=await toBitmap(row.blob);
   try{
    const tiny=(await shrink(bm,448,0.69)).blob;
    const data=base64(new Uint8Array(await tiny.arrayBuffer()));
    small.push({data,caption:row.caption,id,fp:row.fp});
    photos.push(await seal(await row.blob.arrayBuffer(),"hd-v2:"+id));
   }finally{bm.close?.()}
  }
 }
 const preview=await seal(utf8.encode(JSON.stringify({v:2,photos:small})),"tree-preview-v2");
 return serialize(preview,photos);
}
async function download(){
 const file=await pack(),a=document.createElement("a");
 a.href=URL.createObjectURL(new Blob([file],{type:"application/json"}));
 a.download="album.json";document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
async function publish(token){
 if(!/^github_pat_[A-Za-z0-9_]+$/.test(token))throw Error("请粘贴 GitHub 的细粒度令牌，或选择下方手动上传。");
 notice("正在核对原有高清照片…",true);
 const sha=await getRevision();
 const content=base64(utf8.encode(await pack()));
 notice("正在保存加密相册…",true);
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),90000);
 let r,next;
 try{
  r=await fetch("https://api.github.com/repos/silencer3zZ/p/contents/_data/album.json",{
   method:"PUT",credentials:"omit",redirect:"error",signal:ctrl.signal,
   headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","Content-Type":"application/json"},
   body:JSON.stringify({branch:"main",message:"Update encrypted Christmas album",content,sha})
  });
  if(r.ok)next=(await r.json()).content.sha;
 }catch{throw Error("未收到 GitHub 确认。请先用查看链接核对，再重试或手动上传。")}
 finally{clearTimeout(timer)}
 if(r.status===409||r.status===422)throw Error("相册已更新，请重新打开管理链接，避免覆盖其他修改。");
 if(r.status===401)throw Error("令牌无效或已过期，请重新创建。");
 if(r.status===403||r.status===404)throw Error("请确认令牌仅授权 p 仓库，且 Contents 为读写。");
 if(!r.ok||!next)throw Error("GitHub 保存失败，可改用手动上传。");
 revision=next;
 dirty=false;
}
