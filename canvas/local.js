// Browser-only storage for the playground. Images stay in IndexedDB and
// are represented by local blob URLs. Never upload them or use the Mac API.
const prefix='opendraw-demo-v1';
const exampleFile='00000000-0000-4000-8000-000000000001.jpg';
export const exampleRender='0000000000001.jpg';
const urls=new Map([[exampleFile,'/art/bridge.jpg'],[exampleRender,'/art/red-sail.jpg']]);
export function photoUrl(file){return urls.get(file) || '/opendraw-icon.png';}
let db;
function assets() {
  if(!db) db=new Promise((resolve,reject)=>{
    const req=indexedDB.open(prefix,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('images');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  return db;
}
async function access(file,blob){
  const storage=await assets();
  return new Promise((resolve,reject)=>{
    const tx=storage.transaction('images',blob?'readwrite':'readonly');
    const s=tx.objectStore('images');
    const req=blob?s.put(blob,file):s.get(file);
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error);
  });
}
export async function importImage(blob){
  if(!blob)throw new Error('Try a smaller image.');
  const file=crypto.randomUUID()+'.jpg';
  await access(file,blob);
  urls.set(file,URL.createObjectURL(blob));
  return {file};
}
export function autosave(status) {
  let loaded=false, rev=null, failed=false;
  async function load(){
    let raw;
    try{raw=localStorage.getItem(prefix)}catch {failed=true}
    const data=raw?JSON.parse(raw):null;
    if(data){
      rev=data.rev;
      const files=new Set(data.workspace.canvases.flatMap(c=>c.scene.photos.map(p=>p.file)));
      for(const file of files)if(file&&!urls.has(file)){
        const blob=await access(file);
        if(blob)urls.set(file,URL.createObjectURL(blob));
      }
    }
    loaded=true;
    return data?.workspace;
  }
  let pending;
  function flush(){
    if(!loaded||!pending)return;
    try {
      const latest=JSON.parse(localStorage.getItem(prefix)||'null');
      if((latest?.rev??null)!==rev){status('conflict');return}
      const next=crypto.randomUUID();
      localStorage.setItem(prefix,JSON.stringify({workspace:pending,rev:next}));
      rev=next;pending=null;failed=false;status('saved');
    }catch {failed=true;status('error')}
  }
  function save(state){pending=state;flush()}
  return {save,load,flush,get failed(){return failed}};
}
export function example(){
  const line=[[.374,.608],[.376,.487],[.38,.326],[.381,.174],[.399,.199],[.451,.287],[.49,.348],[.524,.404],[.58,.498],[.632,.568],[.513,.574],[.406,.577],[.375,.574],[.373,.603],[.339,.602],[.297,.592],[.265,.572],[.278,.599],[.3,.628],[.373,.633],[.482,.633],[.553,.63],[.569,.621],[.581,.585],[.527,.596],[.442,.603],[.374,.605]];
  const unit=x=>Math.max(0,Math.min(1,x));
  const mobile=innerWidth<700;
  return {scene:{
    name:'Morning light',width:1600,height:900,ratio:'16:9',prompt:'Morning light on a quiet pond.',
    items:[
      {id:'sail',type:'pencil',tag:'Object',note:'A boat with a red sail',rotation:0,x:.265,y:.174,w:.367,h:.46,
       points:line.map(([x,y])=>[unit((x-.265)/.367),unit((y-.174)/.46)])},
      {id:'sun',type:'point',tag:'Light',x:.803,y:.247,rotation:0,w:.12,h:.12*16/9,color:'#ffb63c',softness:70,power:85,note:'Warm morning sun'}
    ],
    photos:[{id:'monet',type:'mod',file:exampleFile,role:'Setting',roleDetail:'Water lilies at dawn',rotation:0,ink:0,ownerFrame:null,
      x:mobile?.22:-.28,y:mobile?-.72:.5,aspect:1.24,w:mobile?.4:.26,h:(mobile?.4:.26)*16/9/1.24,target:'frame',anchor:null}]
  }};
}
