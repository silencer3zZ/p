
export let admin=false, rows=[], dirty=false;
let albumKey, viewer, revision;
const utf8=new TextEncoder();
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
function base64(data){
 const parts=[];
 for(let i=0;i<data.length;i+=24576)parts.push(btoa(String.fromCharCode(...data.subarray(i,i+24576))));
 return parts.join("");
}
async function read(k,box){
 const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:box.subarray(0,12)},k,box.subarray(12));
 return JSON.parse(new TextDecoder().decode(plain));
}
async function loadFile(name){
 const primary=new URL("./"+name,location.href);
 const backup=new URL("https://raw.githubusercontent.com/silencer3zZ/p/main/"+name);
 const stamp=String(Date.now());primary.searchParams.set("t",stamp);backup.searchParams.set("t",stamp);
 const controller=new AbortController();
 let xhr, finished=false;
 const timeout=setTimeout(()=>{controller.abort();xhr?.abort()},20000);
 const fetchFile=async url=>{
  const r=await fetch(url,{signal:controller.signal,cache:"no-store",credentials:"omit"});
  if(!r.ok)throw Error("HTTP "+r.status);
  const data=new Uint8Array(await r.arrayBuffer());
  if(!data.length)throw Error("文件为空");
  return data;
 };
 const later=async fn=>{
  await new Promise(resolve=>setTimeout(resolve,2000));
  if(finished)throw Error("已完成");
  return fn();
 };
 try{
  return await Promise.any([
   fetchFile(primary.href),
   later(()=>fetchFile(backup.href)),
   later(()=>new Promise((resolve,reject)=>{
    xhr=new XMLHttpRequest();xhr.open("GET",primary.href,true);xhr.responseType="arraybuffer";xhr.timeout=18000;
    xhr.onload=()=>xhr.status>=200&&xhr.status<300&&xhr.response?.byteLength?resolve(new Uint8Array(xhr.response)):reject(Error("读取失败"));
    xhr.onerror=xhr.ontimeout=xhr.onabort=()=>reject(Error("网络中断"));xhr.send();
   }))
  ]);
 }catch{
  throw Error((name==="keys.json"?"连接相册":"下载照片")+"失败，请切换 Wi-Fi 或移动网络后重试。");
 }finally{finished=true;clearTimeout(timeout);controller.abort();xhr?.abort()}
}
async function blobId(data){
 // Git uses the blob object ID to detect competing writes.
 const file=new Blob(["blob "+data.length+"\0",data]);
 const digest=await crypto.subtle.digest("SHA-1",await file.arrayBuffer());
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
}
export async function enter(password, progress=()=>{}){
 const f=location.hash.slice(1);
 if(!/^[av][0-9a-f]{32}$/.test(f))throw Error("请使用完整专属链接，保留 # 和后面的字符。");
 if(!crypto.subtle)throw Error("请使用新版 Safari 或 Chrome 打开 HTTPS 链接。");
 progress("正在连接相册…");
 const cfg=JSON.parse(new TextDecoder().decode(await loadFile("keys.json")));
 const item=cfg[f[0]];
 progress("正在核对密码…");
 const material=await crypto.subtle.importKey("raw",utf8.encode(f+":"+password),"PBKDF2",false,["deriveKey"]);
 const k=await crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt:bytes(item.salt),iterations:cfg.iterations},material,{name:"AES-GCM",length:256},false,["decrypt"]);
 let unlocked;
 try{unlocked=await read(k,bytes(item.box))}
 catch{throw Error("链接和密码不匹配，请确认使用对应的密码。")}
 admin=f[0]==="a";
 viewer=admin?unlocked.viewer:f;
 albumKey=await crypto.subtle.importKey("raw",bytes(unlocked.key),"AES-GCM",false,admin?["decrypt","encrypt"]:["decrypt"]);
 progress("密码正确，正在下载照片…");
 const raw=await loadFile("album.bin");
 try{
  progress("正在打开照片…");
  const album=await read(albumKey,raw);
  if(album.v!==1||!Array.isArray(album.photos)||album.photos.length>10)throw Error();
  rows=Array.from({length:10},(_,i)=>{
   const photo=album.photos[i];
   return {id:String(i),empty:!photo,caption:photo?.caption||"",blob:photo?new Blob([bytes(photo.data)],{type:"image/jpeg"}):null};
  });
 }catch{throw Error("相册文件不完整或版本不匹配，请刷新重试。")}
 if(admin)revision=await blobId(raw);
 return admin;
}
export function viewerLink(){
 return new URL("./",location.href).href+"#"+viewer;
}
export function change(row,blob,caption=""){
 if(!admin||!rows.includes(row))throw Error("请用管理链接登录。");
 Object.assign(row,{blob,caption,empty:!blob,fp:null});
 dirty=true;
}
async function pack(){
 if(!admin||!dirty)throw Error("没有待保存的更改。");
 const photos=[];
 for(const r of rows)if(r.blob)photos.push({caption:r.caption,data:base64(new Uint8Array(await r.blob.arrayBuffer()))});
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv},albumKey,utf8.encode(JSON.stringify({v:1,photos})));
 return new Uint8Array(await new Blob([iv,encrypted]).arrayBuffer());
}
export async function download(){
 const data=await pack(), a=document.createElement("a");
 a.href=URL.createObjectURL(new Blob([data],{type:"application/octet-stream"}));
 a.download="album.bin";document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
export async function publish(token){
 if(!/^github_pat_[A-Za-z0-9_]+$/.test(token))throw Error("请粘贴 GitHub 的细粒度令牌，或选择下方手动上传。");
 const content=base64(await pack());
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),90000);
 let r;
 try{
  r=await fetch("https://api.github.com/repos/silencer3zZ/p/contents/album.bin",{
   method:"PUT",credentials:"omit",redirect:"error",signal:ctrl.signal,
   headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","Content-Type":"application/json"},
   body:JSON.stringify({branch:"main",message:"Update encrypted Christmas album",content,sha:revision})
  });
 }catch{throw Error("未收到 GitHub 确认。请先用查看链接核对，再重试或手动上传。")}
 finally{clearTimeout(timer)}
 if(r.status===409||r.status===422)throw Error("相册版本已变化，请等页面更新后再刷新编辑，避免覆盖其他修改。");
 if(r.status===401)throw Error("令牌无效或已过期，请重新创建。");
 if(r.status===403||r.status===404)throw Error("请确认令牌仅授权 p 仓库，且 Contents 为读写。");
 if(!r.ok)throw Error("GitHub 保存失败（"+r.status+"），可改用手动上传。");
 revision=(await r.json()).content.sha;
 dirty=false;
}
