// Older HTML in the browser's cache still imports enter() from this path.
export function enter() {
 const next=new URL("./?lite",location.href);
 next.hash=location.hash;
 if(location.href!==next.href)location.replace(next.href);
 else location.reload();
 throw Error("正在打开新版照片树…");
}
if(!document.getElementById("albumData")&&!location.search.includes("lite")){
 const next=new URL("./?lite",location.href);
 next.hash=location.hash;
 location.replace(next.href);
}
