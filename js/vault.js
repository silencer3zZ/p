let code="";
export let admin=false;
const api=async (path="",method="GET",row={},body,caption="")=>{
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),45000);
 try {
 const res=await fetch("https://private-memory-tree-26067.effortlessmongoose2048.chatgpt.site/api/"+path,{method,headers:{"X-Tree-Code":code,"X-Revision":row.revision||"","X-Date":caption},credentials:"omit",redirect:"error",cache:"no-store",signal:ctl.signal,body});
 if(res.status===401)throw Error("密码不正确，请重新输入。");
 if(res.status===409)throw Error("照片已在其他设备更新，请重新登录。");
 if(!res.ok||res.headers.get("content-type")?.includes("text/html"))throw Error("云端照片暂时无法同步，请刷新后重试。");
 return res
 }catch(e){if(e.name==="TypeError"||e.name==="AbortError")throw Error("云端照片连接失败，请检查网络。");throw e}
 finally{clearTimeout(timer)}
};
export let rows=[];
export async function enter(pass){
 code=pass;
 const album=await (await api("album")).json();
 admin=album.admin;
 rows=Array.from({length:10},(_,i)=>album.slots.find(x=>x.id===String(i))||{id:String(i),empty:true});
 await Promise.all(rows.filter(x=>!x.empty).map(async x=>{x.blob=await(await api("photo/"+x.id,"GET",x)).blob()}));
 return admin;
}
export async function change(row,blob,caption){
 const result=await(await api("photo/"+row.id,blob?"PUT":"DELETE",row,blob,caption)).json();
 Object.assign(row,{blob,caption,empty:!blob,revision:result.revision})
}
