async function toBitmap(blob) {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    try{await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url});return img}
    finally{URL.revokeObjectURL(url)}
  }
}

async function photoFingerprint(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let hash = 2166136261;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
  return `${bytes.length}-${(hash >>> 0).toString(16)}`;
}

async function shrink(bitmap, max = 1280, quality = 0.9) {
  const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bitmap.width * k);
  c.height = Math.round(bitmap.height * k);
  c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
  const blob = await new Promise((resolve) => c.toBlob(resolve, "image/jpeg", quality));
  return { canvas: c, blob };
}

const dateCaption = (ms) => {
  const date = new Date(ms);
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
};

let saving=false;
let vault,note,list,cloud;
let hideTimer, urls=[];
function notice(text,persist=false){
 note.textContent=cloud.textContent=text;cloud.hidden=false;
 clearTimeout(hideTimer);if(!persist)hideTimer=setTimeout(()=>cloud.hidden=true,4800);
}
function renderList(){
 urls.forEach(url=>URL.revokeObjectURL(url));urls=[];list.replaceChildren();
 const saved=rows.filter(r=>r.blob);
 $("addMore").disabled=saving||saved.length===10;
 $("publish").disabled=$("download").disabled=saving||!dirty;
 $("liteManage").textContent=dirty?"保存更改":"管理照片";
 $("manage").textContent=dirty?"管理照片 · 有更改待保存":"管理照片与保存";
 for(const [i,row] of saved.entries()){
  const line=document.createElement("div");line.className="managed-row";
  line.innerHTML='<img alt=""><span></span><button class="btn">替换</button><button class="btn">删除</button>';
  const url=URL.createObjectURL(row.blob);urls.push(url);line.firstChild.src=url;
  line.querySelector("span").textContent="第 "+(i+1)+" 张";
  const [replace,del]=line.querySelectorAll("button");
  replace.disabled=del.disabled=saving;
  replace.onclick=()=>pickCloudPhoto(row);
  del.onclick=async()=>{
   if(saving||!confirm("删除这张照片？保存到 GitHub 后其他设备才会更新。"))return;
   saving=true;renderList();notice("正在删除…",true);
   try{await change(row);await refreshAlbum();notice("已移除，请保存到 GitHub。")}
   catch(e){notice(e.message)}
   finally{saving=false;renderList()}
  };
  list.append(line)
 }
}
function pickCloudPhoto(row){
 const input=document.createElement("input");input.type="file";input.accept="image/*";input.multiple=!row;
 input.onchange=()=>addFiles(input.files,row);input.click()
}
function setupVault(){
 vault=$("vault");note=$("vaultNote");list=$("cloudList");cloud=$("cloudState");
 vault.querySelector(".share-close").onclick=()=>vault.close?vault.close():vault.removeAttribute("open");
 $("inputPhotos").onchange=async event=>{try{await addFiles(event.target.files)}finally{event.target.value=""}};
 $("lockTree").onclick=()=>{if(!saving)location.reload();else notice("正在保存，请稍候。")};
 $("btnShare").onclick=async()=>{const link=viewerLink();try{await navigator.clipboard.writeText(link);notice("查看链接已复制，请另发查看密码。")}catch{prompt("复制圣诞树链接",link)}};
 $("liteLock").onclick=$("lockTree").onclick;
 if(!admin){
  document.querySelectorAll(".upload,.upload-mini,#manage,#btnShare,#saveHint,#gitSave").forEach(e=>e.hidden=true);
  $("inputPhotos").disabled=true;
  return
 }
 $("manage").onclick=()=>{
  renderList();note.textContent=(dirty?"尚未保存 · ":"已保存 · ")+rows.filter(r=>r.blob).length+" / 10 张";
  openManager()
 };
 async function commit(manual){
  if(!dirty||saving)return;
  saving=true;renderList();
  const token=$("gitKey").value.trim();$("gitKey").value="";
  notice(manual?"正在加密…":"正在加密并保存到 GitHub…",true);
  try{
   if(manual){await download();notice("请将 album.json 上传至 p 仓库的 _data 目录，提交后用查看链接核对。")}
   else {await publish(token);notice("已保存到 GitHub。网页更新需要一点时间，请稍后打开查看链接。")}
  }catch(err){notice(err.message)}
  finally{saving=false;renderList();vault.scrollTop=0}
 }
 $("publish").onclick=()=>commit(false);
 $("download").onclick=()=>commit(true);
 $("liteManage").hidden=false;
 $("liteManage").onclick=$("manage").onclick;
 $("liteShare").hidden=false;
 $("liteShare").onclick=$("btnShare").onclick;
 $("addMore").onclick=()=>pickCloudPhoto(null);
 vault.onclose=()=>{$("gitKey").value="";urls.forEach(url=>URL.revokeObjectURL(url));urls=[]};
 addEventListener("beforeunload",e=>{if(saving||dirty){e.preventDefault();e.returnValue=""}})
}
async function addFiles(files,target=null){
 if(!admin||saving)return;
 const batch=Array.from(files);if(!batch.length)return;
 saving=true;if(vault.open)renderList();
 let synced=0,skipped=0,failed="";
 try{
  for(const file of batch){
   const row=target||rows.find(r=>!r.blob);
   if(!row){failed="已满十张，剩余照片已跳过。";break}
   notice("正在处理照片 · "+(synced+skipped+1)+" / "+batch.length,true);
   let bm;
   try{
    bm=await toBitmap(file);
    const {blob}=await shrink(bm,1100);
    if(!blob)throw Error("照片格式无法读取，请选择 JPG 或 PNG。");
    const fp=await photoFingerprint(blob);
    if(rows.some(r=>r!==row&&r.fp===fp)){skipped++;continue}
    await change(row,blob,dateCaption(file.lastModified||Date.now()));row.fp=fp;synced++;
   }catch(e){failed=/[\u4e00-\u9fa5]/.test(e.message)?e.message:"照片保存失败，请重试。";break}
   finally{bm?.close?.()}
  }
  if(synced)await refreshAlbum();
  if(synced&&!vault.open)openManager();
  notice((dirty?"尚未保存 · ":"已保存 · ")+rows.filter(r=>r.blob).length+" / 10 张"+(skipped?"，跳过重复照片 "+skipped+" 张":"")+" "+failed)
 }finally{saving=false;if(vault.open)renderList()}
}

function openManager(){
 if(vault.open)return;
 if(vault.showModal)vault.showModal();
 else vault.setAttribute("open","");
}
