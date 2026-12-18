# Offline stand-ins for the Firebase CDN modules (in-memory + localStorage so data survives reloads/logins).
MOCKS = {}
MOCKS['firebase-app.js'] = "export function initializeApp(c){return {c}}"
MOCKS['firebase-analytics.js'] = "export function getAnalytics(){return {}}"
MOCKS['firebase-auth.js'] = r"""
const KEY='__mockuser'; let listeners=[]; 
const auth={ get currentUser(){ try{return JSON.parse(sessionStorage.getItem(KEY))}catch(e){return null} } };
export function getAuth(){return auth}
export async function signInWithEmailAndPassword(a,e,p){ if(p!=='correct'){const x=new Error('bad');x.code='auth/invalid-credential';throw x}
  sessionStorage.setItem(KEY,JSON.stringify({uid:'u1',email:e})); listeners.forEach(l=>l(auth.currentUser)); return {user:auth.currentUser}}
export async function signOut(){ sessionStorage.removeItem(KEY); listeners.forEach(l=>l(null)) }
export function onAuthStateChanged(a,cb){ listeners.push(cb); setTimeout(()=>cb(auth.currentUser),0); return ()=>{} }
"""
MOCKS['firebase-firestore.js'] = r"""
const LS='__mockfs';
const load=()=>{try{return JSON.parse(localStorage.getItem(LS)||'{}')}catch(e){return {}}};
const save=(s)=>localStorage.setItem(LS,JSON.stringify(s));
const uid=()=>{try{return JSON.parse(sessionStorage.getItem('__mockuser'))}catch(e){return null}};
const perm=()=>{const e=new Error('Missing or insufficient permissions.');e.code='permission-denied';return e};
const rev=(v)=>{ if(Array.isArray(v)) return v.map(rev); if(v&&typeof v==='object'){ if(v.__ts){const d=new Date(v.__ts);return {toDate:()=>d,seconds:Math.floor(d/1000)}} const o={};for(const k in v)o[k]=rev(v[k]);return o} return v};
const enc=(v)=>{ if(Array.isArray(v)) return v.map(enc); if(v&&typeof v==='object'){ if(v.__sv) return {__ts:new Date().toISOString()}; if(v.__ts) return v; const o={};for(const k in v) if(v[k]!==undefined)o[k]=enc(v[k]);return o} return v};
export function getFirestore(){return {}}
export const serverTimestamp=()=>({__sv:1});
export const collection=(db,name)=>({col:name});
export const doc=(db,c,id)=>({path:c+'/'+id,col:c,id:String(id)});
export const query=(r)=>r; export const orderBy=()=>({});
const snapOf=(s,path)=>{const d=s[path];const id=path.split('/')[1];return {id,exists:()=>d!==undefined,data:()=>d===undefined?undefined:rev(d)}};
export async function getDocs(r){const s=load();const docs=Object.keys(s).filter(p=>p.startsWith(r.col+'/')).map(p=>snapOf(s,p));return {docs,size:docs.length}}
export async function getDoc(r){const s=load();
  if(!uid()&&r.col!=='seoPages'&&r.col!=='siteContent') throw perm(); return snapOf(s,r.path)}
export async function setDoc(r,d){ if(!uid())throw perm(); const s=load(); s[r.path]=enc(d); save(s)}
export async function addDoc(c,d){const s=load();const id='a'+Math.random().toString(36).slice(2);s[c.col+'/'+id]=enc(d);save(s);return {id}}
export async function deleteDoc(r){ if(!uid())throw perm(); const s=load();delete s[r.path];save(s)}
export async function updateDoc(r,d){ if(!uid())throw perm(); const s=load();s[r.path]={...s[r.path],...enc(d)};save(s)}
export async function runTransaction(db,fn){
  if(!uid()) throw perm();
  const s=load(); const writes=[];
  const tx={ get:async(r)=>snapOf(load(),r.path), set:(r,d)=>{writes.push(['set',r,d])}, delete:(r)=>{writes.push(['del',r])} };
  const out=await fn(tx);
  const s2=load();
  for(const [k,r,d] of writes){ if(k==='set') s2[r.path]=enc(d); else delete s2[r.path]; }
  save(s2); return out;
}
export function writeBatch(){ const w=[]; return { set:(r,d)=>w.push(['set',r,d]), commit:async()=>{ if(!uid()) throw perm(); const s=load();
   for(const [,r] of w){ if(r.col==='seoSlugs'&&s[r.path]) throw perm(); }      // rules: seoSlugs cannot be updated
   for(const [,r,d] of w) s[r.path]=enc(d); save(s);} } }
"""
MOCKS['firebase-storage.js'] = r"""
export function getStorage(){return {}} export function ref(s,p){return {p}}
export async function uploadBytes(r,f){return {}} export async function getDownloadURL(r){return 'https://firebasestorage.test/'+r.p}
"""
