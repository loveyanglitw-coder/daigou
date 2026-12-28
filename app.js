/* 代購小舖：多賣場版（GitHub Pages + Firebase）
   網址沒有 ?s= ：賣家登入與管理端；網址有 ?s=賣場代碼 ：該賣場的客人端 */
import {initializeApp} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {getAuth,onAuthStateChanged,createUserWithEmailAndPassword,signInWithEmailAndPassword,sendPasswordResetEmail,signOut} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {getFirestore,doc,collection,getDoc,setDoc,onSnapshot,writeBatch,query,where} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

const FIREBASE_CONFIG={apiKey:"AIzaSyDwzvHQRrAOOlmIFHs8MR-d600PnfxDRm0",authDomain:"xinglv-trip.firebaseapp.com",projectId:"xinglv-trip",storageBucket:"xinglv-trip.firebasestorage.app",messagingSenderId:"235926451827",appId:"1:235926451827:web:3e3ee0658b3bc44a2b5c06"};
/* 取名 daigou：登入狀態和旅遊規劃 App 分開，互不影響 */
const fb=initializeApp(FIREBASE_CONFIG,'daigou'),auth=getAuth(fb),db=getFirestore(fb);
const SID=(new URLSearchParams(location.search).get('s')||'').toLowerCase(),CUST=SID!=='';
/* 邀請碼：只有 ADMIN 能產生（實際權限寫在 firestore.rules，兩邊要一起改） */
const ADMIN='loveyanglitw@gmail.com',INV=(new URLSearchParams(location.search).get('i')||'').toUpperCase().replace(/[^A-Z2-9]/g,'').slice(0,8);
const isAdmin=()=>!CUST&&user?.email===ADMIN,codeFmt=c=>c.slice(0,4)+'-'+c.slice(4);
let invites=null,invErr=false;
let sid=SID,user,phase='load';           // phase：load / auth / open / ready / gone / error
const MINE='dg-mine-'+SID,CART='dg-cart-'+SID;
const store={get(k){try{return JSON.parse(localStorage.getItem(k))}catch{return null}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}}};

const $=s=>document.querySelector(s),v=$('#v'),dlg=$('#dlg'),df=$('#df');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=x=>Math.max(0,Number(x)||0),nt=x=>(x<0?'-':'')+'$'+Math.abs(Math.round(x)).toLocaleString('en-US');
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const ymd=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const md=s=>{const[,m,d]=s.split('-');return +m+'/'+ +d};
const ST={ask:'待報價',new:'待確認',ok:'待採購',bought:'已買到',sent:'已出貨',done:'已完成',cancel:'已取消'};
const WAY=['轉帳','現金'];
/* 幣別：[名稱, 符號, 小數位, 匯率單位的說法] */
const CURS={TWD:['台幣','$',0,'台幣'],JPY:['日幣','¥',0,'日圓'],USD:['美金','US$',2,'美金'],KRW:['韓元','₩',0,'韓元'],EUR:['歐元','€',2,'歐元'],CNY:['人民幣','CN¥',2,'人民幣'],HKD:['港幣','HK$',2,'港幣'],THB:['泰銖','฿',2,'泰銖'],GBP:['英鎊','£',2,'英鎊'],AUD:['澳幣','A$',2,'澳幣'],CAD:['加幣','C$',2,'加幣'],SGD:['新加坡幣','S$',2,'新幣'],MYR:['馬來幣','RM',2,'馬幣'],VND:['越南盾','₫',0,'越南盾']};
const curName=c=>CURS[c][0],fmt=(c,x)=>CURS[c][1]+x.toLocaleString('en-US',{minimumFractionDigits:x%1?CURS[c][2]:0,maximumFractionDigits:2});
const ceilTo=(c,x)=>{const m=10**CURS[c][2];return Math.ceil(+(Math.max(0,x)*m).toFixed(4))/m};
/* 已登錄的幣別：台幣，加上賣家在「設定」登錄的（日幣也能刪除） */
const regs=()=>['TWD',...Object.keys(D.set.fx||{})],fc0=()=>regs()[1]||'TWD',onlyJ=()=>regs().join()==='TWD,JPY',curOpts=(...x)=>[...new Set([...regs(),...x])].map(c=>[c,curName(c)]);
/* 兩種匯率：fx 是賣價匯率（公開，客人換算和付款用）；fxB 是買價匯率（私人，只算成本）。
   rate／rateB 是早期只有日幣時的欄位，保留最後一次的日幣匯率；fx 裡有 _v 代表日幣已改記在 fx。
   買價匯率沒設過就和賣價相同 */
const buyIn=(c,s=D.set)=>c==='TWD'?1:s.fxB?.[c]||s.fx?.[c]||c==='JPY'&&(s.rateB||s.rate)||1;
const rateIn=(c,s=D.set)=>c==='TWD'?1:s.fx?.[c]||c==='JPY'&&s.rate||1;
const inCur=(o,x)=>o.payCur&&o.payCur!=='TWD'?`（${fmt(o.payCur,ceilTo(o.payCur,x/(o.payRate||rateIn(o.payCur))))}）`:'';
const payBy=o=>o.way?`${curName(o.payCur||'TWD')}${o.way}`:'';

/* ========= 雲端資料 =========
   dgShops/{sid}            賣場名稱、匯率、收單日（公開）
     products/{id}          商品與售價（公開）
     costs/{id}             買價成本（只有賣家）
     orders/{id}            訂單（賣家，或知道編號＋手機的客人）
     ocosts/{id}            訂單成本與採購進度（只有賣家）
     private/settings       代購費、地點選單（只有賣家） */
/* 照片另存成 products/ph-商品-版本（on:false、ts:-1，不會出現在商品清單），商品的 img 只記照片 ID。
   照片內容不會變，下載過就存在這台裝置，換照片會換新 ID。 */
const PH=/^ph-[a-z0-9]+-[a-z0-9]{6}$/,isPhoto=x=>typeof x==='string'&&/^data:image\/(jpeg|png|webp);base64,[\w+/=]+$/.test(x);
const photoDoc=img=>({name:'photo',where:'',opts:[],img,desc:'',on:false,jp:false,price:0,pj:null,ts:-1});
const newPhotoId=pid=>`ph-${pid}-${Math.random().toString(36).slice(2,8).padEnd(6,'0')}`;
const pmem=new Map(),pwait=new Map();
const idb=new Promise(ok=>{try{const q=indexedDB.open('daigou-photos',1);q.onupgradeneeded=()=>q.result.createObjectStore('p');q.onsuccess=()=>ok(q.result);q.onerror=q.onblocked=()=>ok(null)}catch{ok(null)}});
const idbDo=async(mode,f)=>{const d=await idb;if(!d)return;return new Promise(ok=>{try{const q=f(d.transaction('p',mode).objectStore('p'));q.onsuccess=()=>ok(q.result);q.onerror=()=>ok()}catch{ok()}})};
function keepPhoto(id,img){pmem.set(id,img);idbDo('readwrite',o=>o.put(img,sid+'/'+id))}
/* 裝置上存太多時清空重來 */
idbDo('readonly',o=>o.count()).then(n=>{if(n>600)idbDo('readwrite',o=>o.clear())});
function getPhoto(id){
  if(pmem.has(id))return Promise.resolve(pmem.get(id));
  if(!pwait.has(id))pwait.set(id,(async()=>{let x=await idbDo('readonly',o=>o.get(sid+'/'+id));
    if(isPhoto(x))pmem.set(id,x);else{x=(await getDoc(ref('products/'+id))).data()?.img;if(!isPhoto(x))return'';keepPhoto(id,x)}return x})().catch(e=>{console.error(e);return''}).finally(()=>pwait.delete(id)));
  return pwait.get(id)}
const see=new IntersectionObserver(a=>{for(const e of a)if(e.isIntersecting){const i=e.target;see.unobserve(i);getPhoto(i.dataset.ph).then(x=>{if(x)i.src=x})}},{rootMargin:'300px'});
new MutationObserver(()=>{for(const i of document.querySelectorAll('img[data-ph]:not([data-w])')){i.dataset.w=1;see.observe(i)}}).observe(document.body,{childList:true,subtree:true});
/* 換掉或刪掉的照片：過了可以復原的時間才真的刪 */
const TRASH=()=>'dg-trash-'+sid;let photoNew=[];
function trash(ids){if(!ids.length)return;store.set(TRASH(),[...new Set([...arr(store.get(TRASH())),...ids])]);setTimeout(sweep,12000)}
async function sweep(){if(CUST||phase!=='ready')return;const a=arr(store.get(TRASH())).filter(x=>PH.test(x)),use=new Set(D.products.map(p=>p.img)),del=a.filter(x=>!use.has(x));store.set(TRASH(),[]);
  if(del.length)try{await commit(del.map(x=>['products/'+x,null]))}catch(e){console.error(e);store.set(TRASH(),del)}}
/* 舊商品的照片原本和資料存在一起，賣家打開時自動搬一次 */
let moved=false;
async function movePhotos(){if(CUST||moved)return;moved=true;const a=[...raw.products].filter(([,d])=>isPhoto(d.img));
  for(let i=0;i<a.length;i+=10){const ops=[];for(const[pid,d]of a.slice(i,i+10)){const id=newPhotoId(pid);keepPhoto(id,d.img);ops.push(['products/'+id,photoDoc(d.img)],['products/'+pid,{img:id},true])}try{await commit(ops)}catch(e){console.error(e);return}}}
const str=(x,n)=>typeof x==='string'?x.slice(0,n):'',arr=x=>Array.isArray(x)?x:[],has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
/* 自動匯率：每天抓一次國際中間價，再加上賣家設定的 %，買價和賣價用同一個匯率（add 的 b、s 永遠相同）。設定存在私人文件，客人只看得到算好的賣價匯率 */
const FXURL='https://open.er-api.com/v6/latest/TWD',FXBY='<a href="https://www.exchangerate-api.com" target="_blank" rel="noopener" style="color:inherit">Rates By Exchange Rate API</a>';
/* 匯率加 % 的預設值：台灣銀行現金賣出價比國際行情價高多少（2026/12/27 牌價，取到 0.5） */
const GAP={JPY:2,USD:1,KRW:9,EUR:1.5,CNY:1.5,HKD:1.5,THB:6,GBP:2.5,AUD:2,CAD:2,SGD:1.5,MYR:6.5,VND:13.5};
const sg=x=>Math.max(-50,Math.min(100,Number(x)||0)),r4=x=>+x.toPrecision(4);
const fxmOf=x=>({on:x?.on===true,day:num(x?.day),next:num(x?.next),at:num(x?.at),base:fxOf(x?.base),ref:fxOf(x?.ref),add:Object.fromEntries(Object.keys(CURS).filter(c=>x?.add?.[c]).map(c=>[c,{b:sg(x.add[c].b),s:sg(x.add[c].b)}]))});
async function getFx(){const r=await fetch(FXURL,{credentials:'omit',referrerPolicy:'no-referrer'}),j=await r.json();if(!r.ok||j.result!=='success'||j.base_code!=='TWD')throw Error('fx '+r.status);
  const base=fxOf(Object.fromEntries(Object.keys(CURS).filter(c=>num(j.rates?.[c])>0).map(c=>[c,+(1/j.rates[c]).toPrecision(6)])));if(!base.JPY||!base.USD)throw Error('fx empty');
  const next=num(j.time_next_update_unix)*1e3;return{base,day:num(j.time_last_update_unix)*1e3||Date.now(),next:next>Date.now()?next:Date.now()+36e5}}
function calcFx(reset){const s=D.set,m=s.fxm,was=JSON.stringify([s.fx,s.fxB]),a={},b={};for(const c of Object.keys(s.fx)){const x=m.base[c],p=m.add[c]||{b:0,s:0};a[c]=x?r4(x*(1+p.s/100)):s.fx[c];b[c]=x?r4(x*(1+p.b/100)):buyIn(c)}
  s.fx=fxOf(a);s.fxB=fxOf(b);m.ref=reset?{...s.fx}:fxOf({...s.fx,...Object.fromEntries(Object.entries(m.ref).filter(([c])=>s.fx[c]))});if(JSON.stringify([s.fx,s.fxB])!==was)m.at=Date.now()}
let fxBusy=false,fxErr=0;
async function autoFx(){if(CUST)return custFx();if(phase!=='ready'||fxBusy||!D.set.fxm.on||Date.now()<D.set.fxm.next||Date.now()-fxErr<3e5)return;fxBusy=true;
  try{const x=await getFx();fxErr=0;if(phase!=='ready'||!D.set.fxm?.on)return;D.set.fxm={...D.set.fxm,...x};calcFx();sync();toast('已更新成今天的匯率');if(typing())later=true;else render()}
  catch(e){console.warn(e);fxErr=Date.now();if(location.hash==='#setup'&&!typing())render()}finally{fxBusy=false}}
/* 切換模式：改成自動時，每種幣別先代入 GAP 的 %（以前設過的沿用），買價和賣價用同一個匯率 */
async function setFxm(on){
  if(on===D.set.fxm.on)return;const clr=()=>{for(const k in draft)if(/^s_(fx|a[bs]_)|^nf_/.test(k))delete draft[k]};
  if(!on){clr();return change('已改成手動設定，匯率先維持目前的數字',()=>{D.set.fxm={...D.set.fxm,on:false}})}
  if(fxBusy)return;fxBusy=true;toast('正在抓今天的匯率…');
  try{const x=await getFx();fxErr=0;clr();change('已改成每天自動更新，買價和賣價用同一個匯率',()=>{const add={};for(const c of Object.keys(D.set.fx)){const a=D.set.fxm.add[c]?.b??GAP[c]??0;add[c]={b:a,s:a}}D.set.fxm={...D.set.fxm,...x,add,on:true};calcFx(true)})}
  catch(e){console.warn(e);render();toast('抓不到匯率，請稍後再試')}finally{fxBusy=false}}
/* 客人端：自動模式下，客人的手機自己抓當天匯率換算，賣家不用打開 App。
   公開的 fx 多帶 _s（賣價加 %）、_d（賣家最後一次的匯率日期）、_p（自動售價商品進位前的外幣售價） */
const pubA=()=>CUST&&raw.shop?.fx?._a&&raw.shop.fx._s;
let cfx=CUST?(x=>x?.base&&num(x.day)?{base:x.base,day:num(x.day),next:num(x.next)}:null)(store.get('dg-fx')):null,cfxP=null;
function custFx(){if(!pubA()||cfx&&cfx.next>Date.now()&&cfx.next<Date.now()+1728e5||Date.now()-fxErr<3e5)return Promise.resolve();
  return cfxP??=getFx().then(x=>{fxErr=0;cfx=x;store.set('dg-fx',x);if(phase==='ready')refresh()}).catch(e=>{console.warn(e);fxErr=Date.now()}).finally(()=>cfxP=null)}
function custSet(){const f=raw.shop.fx;if(!cfx||cfx.day<=num(f._d))return;for(const c of Object.keys(D.set.fx))if(num(cfx.base[c])&&f._s[c]!=null)D.set.fx[c]=r4(num(cfx.base[c])*(1+sg(f._s[c])/100))}
const fxDay=t=>new Date(t).toLocaleDateString('zh-TW',{month:'numeric',day:'numeric'});
const fxLine=(c,b)=>{const x=D.set.fxm.base[c];return x?`買價和賣價都用 <b>${r4(x*(1+sg(b)/100))}</b><br>參考：台灣銀行現鈔約 ${GAP[c]}%`:'抓不到這個幣別，沿用目前的匯率。'};
const nul=x=>x==null?null:num(x),cur=x=>has(CURS,x)?x:'JPY',jf=c=>c==='JPY'?'':c;
const fxOf=x=>Object.fromEntries(Object.entries(x&&typeof x==='object'?x:{}).filter(([k,n])=>has(CURS,k)&&k!=='TWD'&&num(n)>0).map(([k,n])=>[k,num(n)]).sort((a,b)=>jf(a[0])<jf(b[0])?-1:1)),addJ=(m,ok,x)=>ok&&!m.JPY&&num(x)>0?{JPY:num(x),...m}:m;
const raw={shop:null,priv:null,products:new Map(),costs:new Map(),orders:new Map(),ocosts:new Map()};
let D={set:{},products:[],orders:[]},base=new Map();
/* 付款手續費：每種付款幣別可設 p（商品金額的 %）和 f（每單固定台幣），由客人負擔 */
const pfeeOf=x=>Object.fromEntries(Object.entries(x&&typeof x==='object'?x:{}).filter(([k])=>has(CURS,k)).map(([k,v])=>[k,{p:Math.min(100,num(v?.p))}]).filter(([,v])=>v.p).sort((a,b)=>a[0]<b[0]?-1:1));
const pct=c=>D.set.pfee?.[c||'TWD']?.p||0;
const setOf=(s,p)=>({shop:str(s?.shop,40)||'代購賣場',trip:str(s?.trip,60),cutoff:/^\d{4}-\d\d-\d\d$/.test(s?.cutoff)?s.cutoff:'',pay:str(s?.pay,500),rate:num(s?.rate)||0.21,fx:addJ(fxOf(s?.fx),!s?.fx?._v,num(s?.rate)||0.21),pfee:pfeeOf(s?.pfee),open:s?.open!==false,at:num(s?.at),owner:str(s?.owner,128),
  feeJP:num(p?.feeJP),feeTW:num(p?.feeTW),rateB:num(p?.rateB),fxB:addJ(fxOf(p?.fxB),true,p?.rateB),fxm:fxmOf(p?.fxm),places:p&&Array.isArray(p.places)?p.places.map(x=>str(x,20)).filter(Boolean):null});
/* pc：商品顯示和訂價用的外幣；台灣商品是 'TWD'，只顯示台幣。
   公開文件的 jp 欄位：false 台灣商品、true 日幣商品、'USD' 等是其他外幣商品 */
function curs(d,c){if(c){const b=cur(c.cur);return{cur:b,pc:b==='TWD'?b:has(CURS,c.pc)&&c.pc!=='TWD'?c.pc:c.priceJ!=null?'JPY':b}}
  const x=typeof d.jp==='string'?has(CURS,d.jp)?d.jp:'TWD':d.jp?'JPY':'TWD';return{cur:x,pc:x}}
/* 舊資料：台灣商品若曾用外幣訂價，換成台幣售價 */
const twFix=(p,pc)=>{if(p.cur==='TWD'&&p.priceJ!=null){p.price=up(p.priceJ*rateIn(has(CURS,pc)&&pc!=='TWD'?pc:'JPY'));p.priceJ=null}return p};
const prodOf=(id,d,c)=>twFix({id,...(pubA()&&num(raw.shop.fx._p?.[id])?{pf:num(raw.shop.fx._p[id])}:{}),name:str(d.name,100),where:str(d.where,20),opts:arr(d.opts).map(x=>str(x,40)).filter(Boolean).slice(0,50),img:isPhoto(d.img)||PH.test(d.img)?d.img:'',desc:str(d.desc,1000),on:d.on===true,ts:num(d.ts),
  ...curs(d,c),cost:num(c?.cost),costT:nul(c?.costT),freight:num(c?.freight),price:c?nul(c.price):num(d.price),priceJ:c?nul(c.priceJ):curs(d).cur!=='TWD'?nul(d.pj):null},c?.pc);
function orderOf(id,d,c){return{id,no:str(d.no,10),name:str(d.name,40)||'未填姓名',phone:str(d.phone,25),line:str(d.line,60),note:str(d.note,500),fee:num(d.fee),pfee:num(d.pfee),paid:num(d.paid),way:WAY.includes(d.way)?d.way:'',payCur:has(CURS,d.payCur)?d.payCur:'TWD',payRate:num(d.payRate),status:has(ST,d.status)?d.status:'new',at:Math.min(num(d.at),864e13),track:str(d.track,60),manual:d.manual===true,by:d.by==='guest'?'guest':'',
  items:arr(d.items).slice(0,60).map((x,k)=>{const p=D.products.find(p=>p.id===x?.pid),z=arr(c?.items)[k]||(p?{cost:p.cost,cur:p.cur,rate:rateOf(p),freight:p.freight,where:p.where}:{where:'許願商品'}),qty=Math.max(1,Math.min(999,Math.round(num(x?.qty))));
    return{pid:str(x?.pid,40),name:str(x?.name,100),opt:str(x?.opt,40),link:str(x?.link,500),qty,price:num(x?.price),cost:num(z.cost),cur:cur(z.cur),rate:num(z.rate)||buyIn(cur(z.cur)),freight:num(z.freight),got:Math.min(qty,num(z.got)),where:str(z.where,20)||'其他'}})}}
/* 把畫面上的資料拆成雲端文件 */
const shopDoc=s=>({owner:s.owner,shop:s.shop,trip:s.trip,cutoff:s.cutoff,pay:s.pay,rate:s.fx.JPY||s.rate,open:s.open,at:s.at,...(Object.keys(s.fx).join()!=='JPY'||raw.shop?.fx||s.fxm.on?{fx:{...s.fx,_v:2,...(s.fxm.on?{_a:1,_d:s.fxm.day,_s:Object.fromEntries(Object.keys(s.fx).filter(c=>s.fxm.base[c]).map(c=>[c,s.fxm.add[c]?.s||0])),_p:Object.fromEntries(D.products.filter(p=>p.on&&p.price==null&&p.priceJ==null&&pfOf(p)).map(p=>[p.id,pfOf(p)]))}:{})}}:{}),...(Object.keys(s.pfee).length||raw.shop?.pfee?{pfee:pfeeOf(s.pfee)}:{})});
const orderDoc=o=>({no:o.no,name:o.name,phone:o.phone,line:o.line,note:o.note,fee:o.fee,paid:o.paid,way:o.way||'',payCur:o.payCur||'TWD',payRate:o.payRate||rateIn(o.payCur||'TWD'),status:o.status,at:o.at,track:o.track||'',manual:!!o.manual,...(o.by?{by:o.status==='cancel'?o.by:''}:{}),...(o.pfee||raw.orders.get(o.id)?.pfee?{pfee:num(o.pfee)}:{}),items:o.items.map(i=>({pid:i.pid,name:i.name,opt:i.opt,link:i.link||'',qty:i.qty,price:i.price}))});
function docsOf(){const m=new Map([['',shopDoc(D.set)],['private/settings',{feeJP:D.set.feeJP,feeTW:D.set.feeTW,rateB:D.set.fxB.JPY||D.set.rateB,fxB:{...D.set.fxB},places:D.set.places?[...D.set.places]:null,...(D.set.fxm.on||raw.priv?.fxm?{fxm:structuredClone(D.set.fxm)}:{})}]]);
  for(const p of D.products){m.set('products/'+p.id,{name:p.name,where:p.where,opts:[...p.opts],img:p.img,desc:p.desc,on:p.on,jp:p.cur==='TWD'?false:p.pc==='JPY'?true:p.pc,price:priceOf(p),pj:p.priceJ??null,ts:p.ts||0});
    m.set('costs/'+p.id,{cur:p.cur,pc:p.pc,cost:p.cost,costT:p.costT??null,freight:p.freight,price:p.price??null,priceJ:p.priceJ??null})}
  for(const o of D.orders){m.set('orders/'+o.id,orderDoc(o));m.set('ocosts/'+o.id,{items:o.items.map(i=>({cost:i.cost,cur:i.cur,rate:i.rate,freight:i.freight,got:i.got,where:i.where}))})}
  return m}
const ref=p=>p?doc(db,'dgShops',sid,...p.split('/')):doc(db,'dgShops',sid),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=e=>{console.error(e);toast(/permission/.test(e?.code||'')?'沒有權限，請重新登入後再試':/exhausted/.test(e?.code||'')?'今天的免費額度用完了，請明天再試':'沒有存成功，請檢查網路後再試')};
async function commit(ops){for(let i=0;i<ops.length;i+=300){const b=writeBatch(db);for(const[p,val,merge]of ops.slice(i,i+300))val===null?b.delete(ref(p)):merge?b.set(ref(p),val,{mergeFields:Object.keys(val)}):b.set(ref(p),val);await b.commit()}}
/* 只把有變動的文件和欄位寫回雲端，並回傳復原用的內容 */
function sync(){
  const now=docsOf(),ops=[],back=[],imgs=m=>[...m].filter(([p])=>p.startsWith('products/')).map(([,d])=>d.img).filter(x=>PH.test(x));
  for(const[id,img]of photoNew)ops.push(['products/'+id,photoDoc(img)]);trash([...photoNew.map(x=>x[0]),...imgs(base).filter(x=>!imgs(now).includes(x))]);photoNew=[];
  for(const[p,n]of now){const b=base.get(p),newCost=p.startsWith('ocosts/')&&!raw.ocosts.has(p.slice(7));
    if(!b){ops.push([p,n]);back.push([p,null])}
    else if(newCost){if(!same(b,n)||!same(base.get('orders/'+p.slice(7)),now.get('orders/'+p.slice(7)))){ops.push([p,n]);back.push([p,b])}}
    else if(!same(b,n)){ops.push([p,Object.fromEntries(Object.entries(n).filter(([k,x])=>!same(x,b[k]))),true]);back.push([p,b])}}
  for(const[p,b]of base)if(!now.has(p)){ops.push([p,null]);back.push([p,b])}
  base=now;if(ops.length)commit(ops).catch(fail);return back}
function rebuild(){
  D.set=setOf(raw.shop,raw.priv);if(pubA())custSet();D.products=[...raw.products].map(([id,d])=>prodOf(id,d,raw.costs.get(id))).sort((a,b)=>b.ts-a.ts);
  D.orders=[...raw.orders].map(([id,d])=>orderOf(id,d,raw.ocosts.get(id))).sort((a,b)=>b.at-a.at);if(!CUST)base=docsOf()}
let subs=[],later=false;
const typing=()=>{const a=document.activeElement;return a&&v.contains(a)&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)};
function refresh(){rebuild();if(typing()){later=true;return}render();placeV()}
document.addEventListener('focusout',()=>setTimeout(()=>{if(later&&!typing()){later=false;render()}},250));
function listen(names){subs.forEach(f=>f());subs=[];const wait=new Set(names),
  got=async n=>{wait.delete(n);if(!wait.size){if(phase!=='ready'&&pubA())await Promise.race([custFx(),new Promise(r=>setTimeout(r,3e3))]);const first=phase!=='ready';phase='ready';refresh();if(first&&!CUST){movePhotos();sweep();const om=raw.priv?.fxm;if(om?.on&&(!raw.shop?.fx?._s||Object.values(om.add||{}).some(x=>x.b!==x.s))){calcFx(true);sync();commit([['',{fx:shopDoc(D.set).fx},true],['private/settings',{fxm:structuredClone(D.set.fxm)},true]]).catch(fail);render()}autoFx()}}},bad=e=>{console.error(e);if(phase!=='ready'){phase='error';render()}};
  /* 還沒連上伺服器時收到的空資料不能當真 */
  const early=(n,s)=>wait.has(n)&&s.metadata?.fromCache&&(phase='error',render(),true);
  for(const n of names)subs.push(n==='shop'?onSnapshot(ref(''),s=>{if(early(n,s))return;if(!s.exists()){phase='gone';return render()}raw.shop=s.data();got(n)},bad):n==='priv'?onSnapshot(ref('private/settings'),s=>{if(early(n,s))return;raw.priv=s.data()||null;got(n)},bad)
    :onSnapshot(n==='products'?query(collection(db,'dgShops',sid,n),CUST?where('on','==',true):where('ts','>=',0)):collection(db,'dgShops',sid,n),q=>{if(early(n,q))return;raw[n]=new Map(q.docs.map(d=>[d.id,d.data()]));got(n)},bad))}
const digits=s=>String(s||'').replace(/\D/g,'');
async function orderId(no,phone){const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`${sid}|${no}|${digits(phone)}`));return[...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,'0')).join('').slice(0,40)}
/* 客人端：追蹤這台裝置下過的訂單 */
const watched=new Set();
function watch(id){if(watched.has(id)||!/^[a-f0-9]{40}$/.test(id))return;watched.add(id);onSnapshot(ref('orders/'+id),s=>{s.exists()?raw.orders.set(id,s.data()):raw.orders.delete(id);if(phase==='ready')refresh()},()=>{})}

function mk(p,opt,qty,c='TWD',s=D.set){return{pid:p.id,name:p.name,opt,qty,price:payP(p,c),cost:p.cost,cur:p.cur,rate:rateOf(p,s),freight:p.freight,got:0,where:p.where,link:''}}
/* costT：自己填的台幣買價（例如實際刷卡金額）；沒填就用匯率換算 */
function rateOf(p,s=D.set){return p.cur==='TWD'?1:p.costT!=null&&p.cost>0?p.costT/p.cost:buyIn(p.cur,s)}
/* 自動售價用賣價匯率；自己填過台幣買價的，按「賣價÷買價匯率」的比例換算，手續費才會一起算進去 */
/* 自動售價。自動匯率模式下先算成「進位前的外幣售價」再乘當天匯率，客人的手機才能算出一樣的金額。
   這個數字會公開，所以先進位到 5 元，避免用代購費 % 反推出買價；進位到 10 元後的售價不受影響 */
const ten=x=>Math.ceil(+(x/10).toFixed(4))*10,feeOf=(p,s)=>1+(p.cur==='TWD'?s.feeTW:s.feeJP)/100;
const pfOf=(p,s=D.set)=>s.fxm?.on&&p.cur!=='TWD'&&p.costT==null&&s.fxm.base[p.cur]?(k=>+(Math.ceil(+((num(p.cost)*feeOf(p,s)*k+num(p.freight))/5).toFixed(4))*5/k).toFixed(6))(s.fxm.ref[p.cur]||rateIn(p.cur,s)):0;
function auto(p,s){const x=pfOf(p,s),m=s.fxm,a=m?.add?.[p.cur],r=p.cur==='TWD'?1:m?.on&&m.base[p.cur]?(100+(a?.s||0))/(100+(a?.b||0)):rateIn(p.cur,s)/buyIn(p.cur,s);
  return x?ten(x*rateIn(p.cur,s)):ten(num(p.cost)*rateOf(p,s)*r*feeOf(p,s)+num(p.freight))}
/* 售價三種：priceJ 用外幣 pc 訂價（台幣隨匯率）、price 用台幣訂價、都沒填就自動算 */
const up=x=>Math.ceil(+x.toFixed(4));
function priceOf(p,s=D.set){return p.pf?ten(p.pf*rateIn(p.pc,s)):p.priceJ!=null?up(p.priceJ*rateIn(p.pc,s)):p.price==null?auto(p,s):p.price}
const priceIn=(p,c)=>p.priceJ!=null&&p.pc===c?p.priceJ:priceOf(p)/rateIn(c);
const fcOf=p=>fmt(p.pc,ceilTo(p.pc,priceIn(p,p.pc)));
/* 付款加成（只有海外商品）：showIn 是客人用該幣別付款時每件的金額，payP 是同一金額換回台幣（記在訂單和帳務） */
const pctOf=(p,c)=>p.cur==='TWD'?0:pct(c),showIn=(p,c)=>ceilTo(c,priceIn(p,c)*(1+pctOf(p,c)/100));
const payP=(p,c)=>!pctOf(p,c)?priceOf(p):!c||c==='TWD'?showIn(p,'TWD'):up(showIn(p,c)*rateIn(c));
const sumIn=(a,c)=>ceilTo(c,a.reduce((s,x)=>{const p=byId(x.pid);return s+x.qty*(pctOf(p,c)?showIn(p,c):priceIn(p,c))},0));
const rateFor=o=>o.payCur==='TWD'?1:o.items.length&&o.items.every(i=>{const p=byId(i.pid);return p&&i.price===payP(p,o.payCur)})?goods(o)/(sumIn(o.items,o.payCur)||1)||rateIn(o.payCur):rateIn(o.payCur);
const custTxt=p=>nt(showIn(p,'TWD'))+(p.pc==='TWD'?'':'／'+fmt(p.pc,showIn(p,p.pc)));
const anyPct=p=>pctOf(p,'TWD')||pctOf(p,p.pc);
const cartIn=c=>sumIn(cart,c);
function goods(o){return o.items.reduce((a,i)=>a+i.qty*i.price,0)}
function tot(o){return goods(o)+num(o.fee)+num(o.pfee)}
const feeTxt=o=>[o.fee?`運費 ${nt(o.fee)}`:'',o.pfee?`付款手續費 ${nt(o.pfee)}`:''].filter(Boolean).join('、');
function costOf(o){return o.items.reduce((a,i)=>a+i.qty*(i.cost*i.rate+i.freight),0)}
const due=o=>tot(o)-num(o.paid);

let cart=arr(store.get(CART)),mine=arr(store.get(MINE));
let ui={q:'',where:'',os:'',oq:'',range:'month',look:'',cx:'',help:['price'],st:'',by:store.get('dg-by')==='who'?'who':'no',an:'month',sort:'win',more:false,bf:['todo','done'].includes(store.get('dg-bf'))?store.get('dg-bf'):'',who:[]},undo=null,ed=null,edNew=false,edWas='',pe=null,draft={},tt;
function toast(t,u){undo=u||null;const e=$('#toast');(dlg.open?dlg:document.body).append(e);e.innerHTML=`<span>${esc(t)}</span>${u?'<button data-a="undo">復原</button>':''}`;e.hidden=false;clearTimeout(tt);tt=setTimeout(()=>e.hidden=true,u?7000:3200)}
function change(t,fn){fn();const b=sync();toast(t,b.length?b:null);render()}

/* ========= 商品圖 ========= */
const BOX=['#e4dfcf','<path d="M50 80l50-24 50 24v58l-50 26-50-26z" fill="#c59a62"/><path d="M100 106l50-26v58l-50 26z" fill="#a67c47"/><path d="M50 80l50-24 50 24-50 26z" fill="#dcb67f"/>'];
const pic=p=>p?.img?(x=>`<img ${x?`src="${esc(x)}"`:`src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-ph="${esc(p.img)}"`} alt="${esc(p.name)}">`)(isPhoto(p.img)?p.img:pmem.get(p.img)):(([c,s])=>`<svg viewBox="0 0 200 200" aria-hidden="true"><path d="M0 0h200v200H0z" fill="${c}"/><path d="M0 160h200v40H0z" fill="#0002"/>${s}</svg>`)(BOX);
const byId=id=>D.products.find(p=>p.id===id);
const closed=p=>!D.set.open||p.cur!=='TWD'&&D.set.cutoff&&D.set.cutoff<ymd(new Date());

/* ========= 客人端 ========= */
function goodsHTML(){
  const q=ui.q.trim().toLowerCase(),a=D.products.filter(p=>p.on&&(!ui.where||p.where===ui.where)&&(!q||(p.name+p.where).toLowerCase().includes(q)));
  return a.map(p=>`<article class="p"><button class="pic" data-a="view" data-id="${esc(p.id)}" aria-label="查看 ${esc(p.name)}">${pic(p)}</button><div class="pop"><div><span class="n">${nt(showIn(p,"TWD"))}</span>${p.pc==="TWD"?"":`<span class="n jp">${fmt(p.pc,showIn(p,p.pc))}</span>`}</div>${closed(p)?'<button class="add" disabled>'+(D.set.open?"已收單":"暫停中")+'</button>':`<button class="add" data-a="view" data-id="${esc(p.id)}" aria-label="選購 ${esc(p.name)}">+</button>`}</div><h3>${esc(p.name)}</h3><p class="mut">${esc(p.where)}${p.opts.length?'，'+p.opts.length+' 款可選':''}</p></article>`).join('')||`<div class="empty" style="grid-column:1/-1">${D.products.some(p=>p.on)?'找不到符合的商品，可以在下面許願。':'目前還沒有上架商品。'}</div>`}
function shop(){
  const s=D.set,ws=[...new Set(D.products.filter(p=>p.on).map(p=>p.where).filter(Boolean))];if(ui.where&&!ws.includes(ui.where))ui.where='';
  const cl=s.cutoff&&s.cutoff<ymd(new Date());
  $('#hero').innerHTML=`<section class="hero"><div class="w"><div><h1>${esc(s.trip||s.shop)}</h1><p style="margin-top:8px">選好商品直接下單，找不到的也可以許願請我幫你找。</p></div>${!s.open?'<div class="tag">暫停接單中</div>':s.cutoff?`<div class="tag">${cl?'本團已收單':onlyJ()?'日本商品收單日':'海外商品收單日'}<span class="n">${md(s.cutoff)}</span></div>`:''}</div></section>`;
  v.innerHTML=`<div class="filt"><input id="q" type="search" placeholder="搜尋商品" aria-label="搜尋商品" value="${esc(ui.q)}"><div class="cats">${['',...ws].map(w=>`<button class="${w===ui.where?'on':''}" aria-pressed="${w===ui.where}" data-a="where" data-id="${esc(w)}">${esc(w||'全部')}</button>`).join('')}</div></div>
  <div class="goods" id="goods">${goodsHTML()}</div>
  ${!s.open?'':`<form class="wish" id="wish" novalidate><h2>找不到想要的？許願代購</h2><p class="mut">留下商品和連結，我查好價格再回覆你，不會直接成立訂單。</p><div class="g2">${F('w_name','商品名稱')}${F('w_link','商品連結（可不填）','','url')}${qF('w_qty',qn(draft.w_qty??1))}${F('w_who','你的名字')}${F('w_phone','手機','','tel')}</div><button class="b red" style="margin-top:14px">送出許願</button></form>`}${raw.shop?.fx?._a?`<p class="mut" style="margin-top:24px">${FXBY}</p>`:''}`}
const F=(id,l,val='',type='text',x='')=>`<label>${l}<input id="${id}" type="${type}" value="${esc(draft[id]??val)}" ${x}></label>`;
const Rd=(n,l,opts,val)=>`<fieldset class="rd"><legend>${l}</legend><div>${opts.map(([k,t],i)=>`<label><input type="radio" id="${n}_${i}" name="${n}" value="${esc(k)}" ${k===(draft[n]??val)?'checked':''}><span>${esc(t)}</span></label>`).join('')}</div></fieldset>`;
const S=(id,l,opts,val)=>`<label>${l}<select id="${id}">${opts.map(([k,t])=>`<option value="${esc(k)}" ${String(k)===String(draft[id]??val)?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
const T=(id,l,val='')=>`<label>${l}<textarea id="${id}">${esc(draft[id]??val)}</textarea></label>`;
function open(t,h){$('#dt').textContent=t;df.innerHTML=h;if(!dlg.open)dlg.showModal();dlg.scrollTop=0}
function view(p){open(p.name,`<div class="pic" style="border-radius:6px;aspect-ratio:4/3">${pic(p)}</div><p class="n redt" style="font-size:44px">${nt(showIn(p,"TWD"))} <span style="font-size:26px;color:var(--ink);margin-left:8px">${p.pc==="TWD"?"":fmt(p.pc,showIn(p,p.pc))}</span></p>${p.desc?`<p>${esc(p.desc)}</p>`:''}<div class="g2">${p.opts.length?S('c_opt','款式',p.opts.map(o=>[o,o])):''}${qF('c_qty',1)}</div><button class="b red" data-a="addcart" data-id="${esc(p.id)}" type="button" ${closed(p)?'disabled':''}>${closed(p)?'已收單':'加入購物車'}</button>`)}
const cartOK=()=>cart.filter(c=>{const p=byId(c.pid);if(!(c.qty>=1&&c.qty<=99))c.qty=qn(c.qty);return p&&p.on&&!closed(p)});
/* 數量：− ＋ 按鈕加可手動輸入，每項 1 到 99 */
const QM=99,qn=x=>Math.max(1,Math.min(QM,Math.round(num(x)))),qIn=(id,v,a='')=>`<input id="${id}" type="number" inputmode="numeric" min="1" max="${QM}" value="${v}" ${a}>`;
const qF=(id,v)=>`<div class="fq"><label for="${id}">數量（最多 ${QM}）</label><div class="qty"><button type="button" data-a="qs" data-id="${id}" data-n="-1" aria-label="減少">−</button>${qIn(id,v)}<button type="button" data-a="qs" data-id="${id}" data-n="1" aria-label="增加">+</button></div></div>`;
function qSet(t,v){t.value=v;if(t.id==='w_qty')draft.w_qty=String(v);const c=t.dataset.ci!=null&&cart[t.dataset.ci];if(c&&c.qty!==v){c.qty=v;store.set(CART,cart);kUpd()}}
document.addEventListener('input',e=>{const t=e.target;if(!t.closest?.('.qty')||t.value==='')return;const v=num(t.value);if(v>QM){qSet(t,QM);toast(`每項最多 ${QM} 件`)}else if(v>=1&&Number.isInteger(v))qSet(t,v)});
document.addEventListener('change',e=>{const t=e.target;if(t.closest?.('.qty')){qSet(t,qn(t.value));if(t.dataset.ci!=null)render()}});
function cartV(){
  cart=cartOK();store.set(CART,cart);
  if(!cart.length)return open('購物車','<div class="empty">購物車是空的，先去挑商品吧。</div>');
  open('購物車',cart.map((c,i)=>{const p=byId(c.pid);return`<div class="row sp"><div style="flex:1 1 160px"><h3>${esc(p.name)}</h3><p class="mut">${esc(c.opt)} ${custTxt(p)}</p></div><div class="qty"><button type="button" data-a="cq" data-i="${i}" data-n="-1" aria-label="減少">−</button>${qIn('kq'+i,c.qty,`data-ci="${i}" aria-label="${esc(p.name)}數量"`)}<button type="button" data-a="cq" data-i="${i}" data-n="1" aria-label="增加">+</button></div></div>`}).join('')+
  `<div class="g2">${F('k_name','姓名','','text','autocomplete="name"')}${F('k_phone','手機（查訂單會用到）','','tel','autocomplete="tel"')}${F('k_line','LINE 名稱（可不填）')}</div>${T('k_note','備註，例如缺貨時能不能換')}
  <div class="two">${Rd('k_way','付款方式',WAY.map(w=>[w,w]),'轉帳')}${S('k_cur','付款幣別',[...new Set(['TWD',...cart.map(c=>byId(c.pid).pc)])].map(c=>[c,curName(c)]),'TWD')}</div>
  <div class="row sp"><span>總計</span><span class="n redt sum" id="k_sum"></span></div><p class="mut" id="k_hint"></p><button class="b red" type="button" data-a="place">送出訂單</button>`);kUpd()}
const radio=n=>document.querySelector(`input[name="${n}"]:checked`)?.value;
function kUpd(){const c=$('#k_cur').value,j=c!=='TWD',t=cart.reduce((a,x)=>a+x.qty*payP(byId(x.pid),c),0);$('#k_sum').textContent=j?fmt(c,cartIn(c)):nt(t);$('#k_hint').textContent=(j?`約等於台幣 ${nt(t)}，以 1 ${CURS[c][3]}＝${rateIn(c)} 台幣換算。`:'')+(radio('k_way')==='現金'?'選擇現金，確認訂單後再跟你約付款時間。':D.set.pay)}
const newNo=()=>{let n;do n='ABCDEFGHJKMNPQRSTUVWXYZ'[Math.random()*23|0]+Array.from({length:5},()=>'23456789ABCDEFGHJKMNPQRSTUVWXYZ'[Math.random()*31|0]).join('');while(D.orders.some(o=>o.no===n));return n};
function need(...ids){for(const[id,l]of ids){const e=document.getElementById(id);if(!e.value.trim()||(e.type==='tel'&&digits(e.value).length<8)){toast(`請填寫${l}`);e.focus();return false}}return true}
async function add(o,b){
  if(!navigator.onLine){toast('目前沒有網路，連線後再送出');return false}
  const t=b.textContent;b.disabled=true;b.textContent='送出中…';
  try{Object.assign(o,{name:str(o.name,40),phone:str(o.phone,25),line:str(o.line,60),note:str(o.note,500)});o.items.forEach(i=>{i.name=str(i.name,100);i.link=str(i.link,500);i.qty=Math.min(999,i.qty)});o.id=await orderId(o.no,o.phone);await setDoc(ref('orders/'+o.id),orderDoc(o));mine=[o.id,...mine].slice(0,50);store.set(MINE,mine);raw.orders.set(o.id,orderDoc(o));rebuild();watch(o.id);return true}
  catch(e){console.error(e);toast(/permission/.test(e?.code||'')?'這個賣場目前無法接單，請聯絡賣家':'沒有送出成功，請再試一次');return false}
  finally{b.disabled=false;b.textContent=t}}
/* 賣家確認前、還沒付款的訂單，客人可以自己取消（規則 dgCancelOk 也會擋） */
const canCancel=o=>CUST&&['new','ask'].includes(o.status)&&!(o.paid>0);
function trackHTML(o){
  const f=['new','ok','bought','sent','done'],i=f.indexOf(o.status),nm=['已送出','已確認','已買到','已出貨','已完成'];
  return`<section class="tk"><div class="row sp"><h2>訂單 ${esc(o.no)}</h2><span class="mut">${new Date(o.at).toLocaleDateString('zh-TW')}</span></div>${i<0?`<p style="margin:10px 0"><span class="st ${o.status}">${ST[o.status]}</span></p>`:`<div class="steps">${nm.map((n,k)=>`<span class="${k<=i?'y':''}">${n}</span>`).join('')}</div>`}${o.items.map(x=>`<p>${esc(x.name)} ${esc(x.opt)} × ${x.qty}</p>`).join('')}${o.track?`<p class="mut" style="margin-top:6px">物流單號 ${esc(o.track)}</p>`:''}${o.status==='ask'?'':`<p style="margin-top:6px">總計 <b>${nt(tot(o))}</b>${feeTxt(o)?`（含${feeTxt(o)}）`:''}，已付 ${nt(o.paid)}${due(o)>0&&o.status!=='cancel'?`，<b class="redt">待付 ${nt(due(o))}${inCur(o,due(o))}</b>`:''}</p>${o.way?`<p class="mut">付款方式：${payBy(o)}</p>`:''}`}${canCancel(o)?ui.cx===o.id?`<div class="np"><b>確定要取消訂單 ${esc(o.no)}？</b><p class="mut">取消後不能復原，要買的話請重新下單。</p><div class="row" style="margin-top:10px"><button class="b red" data-a="cxok" data-id="${esc(o.id)}">確定取消</button><button class="b" data-a="cx" data-id="">先不要</button></div></div>`:`<button class="b" style="margin-top:12px" data-a="cx" data-id="${esc(o.id)}">取消訂單</button>`:''}</section>`}
function track(){
  const my=mine.map(id=>D.orders.find(o=>o.id===id)).filter(Boolean),f=D.orders.find(o=>o.id===ui.look);
  v.innerHTML=`<h1>查訂單</h1><form id="find" novalidate style="margin:18px 0 26px"><div class="g2">${F('t_no','訂單編號')}${F('t_phone','下單時的手機','','tel')}</div><button class="b dark" style="margin-top:12px">查詢</button></form>${f?trackHTML(f):''}${my.filter(o=>o!==f).map(trackHTML).join('')||(f?'':'<div class="empty">在這台裝置下的訂單會直接列在這裡。</div>')}`}

/* ========= 管理端 ========= */
const NEXT={ask:'報價',new:'確認訂單',ok:'看採購清單',bought:'標記出貨',sent:'標記完成'};
/* 已出貨還有欠款時，下一步是收款，收齊才完成 */
const nextOf=o=>o.status==='sent'&&due(o)>0?'收款':NEXT[o.status];
/* 客人送來的金額若和目前售價不同就提醒賣家（可能是剛改過價，也可能被竄改） */
const odd=o=>!CUST&&o.status==='new'&&!o.manual&&!raw.ocosts.has(o.id)&&(num(o.pfee)>0||o.items.some(i=>{const p=byId(i.pid);return !p||p.name!==i.name||payP(p,o.payCur)!==i.price}));
const nowSum=o=>o.items.every(i=>byId(i.pid))?`，照目前售價是 ${nt(o.items.reduce((a,i)=>a+i.qty*payP(byId(i.pid),o.payCur),0))}`:'';
const payT=o=>['ask','cancel'].includes(o.status)?'':due(o)<=0?'<span class="okt">已付清</span>':`<span class="redt">${o.paid>0?'尾款':'未付'} ${nt(due(o))}${inCur(o,due(o))}</span>`;
const open$=o=>o.status!=='cancel'&&(o.status!=='done'||due(o)>0),owe=o=>['ask','cancel'].includes(o.status)?0:Math.max(0,due(o));
const ocard=o=>`<article class="card"><div><h3>${esc(o.name)} <span class="st ${o.status}">${ST[o.status]}</span></h3><p class="mut">${esc(o.no)}，${new Date(o.at).toLocaleDateString('zh-TW',{month:'numeric',day:'numeric'})}${o.way?'，'+payBy(o):''}</p></div><div class="it">${o.items.map(i=>`${esc(i.name)}${i.opt?' '+esc(i.opt):''} × ${i.qty}`).join('、')}${o.note?`<p class="mut">備註：${esc(o.note)}</p>`:''}${o.status==='cancel'&&o.by?'<p class="mut">客人自己取消</p>':''}${odd(o)?D.set.fxm.on&&D.set.fxm.at>o.at?`<p class="mut">下單後匯率有更新，這是下單時的金額${nowSum(o)}</p>`:'<p class="redt" style="font-size:14px;font-weight:700">金額和目前售價不同，確認前請核對</p>':''}</div><div class="tot">${o.status==='ask'?'<span class="mut">尚未報價</span>':`<span class="n">${nt(tot(o))}</span><p style="font-size:14px;font-weight:700">${payT(o)}</p>`}</div><div class="act"><button class="b" data-a="edit" data-id="${esc(o.id)}">明細</button>${nextOf(o)?`<button class="b dark" data-a="next" data-id="${esc(o.id)}">${nextOf(o)}</button>`:''}</div></article>`;
function ordersHTML(){
  const q=ui.oq.trim().toLowerCase(),a=D.orders.filter(o=>(!ui.os||(ui.os==='due'?owe(o)>0:o.status===ui.os))&&(!q||(o.no+o.name+o.phone+o.line+o.items.map(i=>i.name).join()).toLowerCase().includes(q))).sort((a,b)=>b.at-a.at);
  if(!a.length)return`<div class="empty">${D.orders.length?'沒有符合的訂單。':'還沒有訂單。先到「商品」上架，再按上方「分享」把賣場連結傳給客人；LINE 上收到的訂單也可以自己新增。'}</div>`;
  if(ui.by!=='who')return a.map(ocard).join('');
  return[...new Set(a.map(whoKey))].map(whoHTML).join('')}
/* 依客人檢視：手機號碼相同就算同一人，沒有手機的用姓名分 */
const samePhone=x=>digits(x).replace(/^(?:00)?8860?(?=\d{8,9}$)/,'0'); // +886 900… 和 0900… 視為同一支
const whoKey=o=>samePhone(o.phone)||'n:'+o.name,whoOrders=k=>D.orders.filter(o=>whoKey(o)===k).sort((a,b)=>b.at-a.at);
function whoHTML(k){
  const all=whoOrders(k),now=all.filter(open$),m=new Map(),due$=all.reduce((s,o)=>s+owe(o),0),sum=now.reduce((s,o)=>s+(o.status==='ask'?0:tot(o)),0),on=ui.who.includes(k);
  now.forEach(o=>o.items.forEach(i=>{const n=i.name+(i.opt?' '+i.opt:'');m.set(n,(m.get(n)||0)+i.qty)}));
  return`<section class="who"><article class="card"><div><h3>${esc([...new Set(all.map(o=>o.name))].join('、'))}</h3><p class="mut">${esc(all[0].phone||'沒有手機')}${all.find(o=>o.line)?'，LINE '+esc(all.find(o=>o.line).line):''}</p><p class="mut">進行中 <b style="color:var(--ink)">${now.length}</b> 單，共 ${all.length} 單</p></div><div class="it">${m.size?[...m].map(([n,x])=>`${esc(n)} × ${x}`).join('、'):'<span class="mut">訂單都已完成或取消</span>'}</div><div class="tot"><span class="n">${nt(sum)}</span><p style="font-size:14px;font-weight:700">${due$>0?`<span class="redt">未收 ${nt(due$)}</span>`:'<span class="okt">沒有欠款</span>'}</p></div><div class="act whoact"><button class="b" data-a="who" data-id="${esc(k)}" aria-expanded="${on}">${on?'收起':'看訂單'}</button>${now.length?`<button class="b" data-a="whomsg" data-id="${esc(k)}">複製明細</button>`:''}${due$>0?`<button class="b dark" data-a="whopay" data-id="${esc(k)}">全部付清</button>`:''}</div></article>${on?`<div class="sub">${all.map(ocard).join('')}</div>`:''}</section>`}
function whoMsg(k){
  const a=whoOrders(k).filter(open$).reverse(),p=a.filter(o=>o.status!=='ask'),d=p.reduce((s,o)=>s+owe(o),0),c=[...new Set(p.filter(o=>owe(o)>0).map(o=>o.payCur||'TWD'))],
    f=c.length===1&&c[0]!=='TWD'?`（${fmt(c[0],ceilTo(c[0],p.reduce((s,o)=>s+(owe(o)?ceilTo(c[0],owe(o)/(o.payRate||rateIn(c[0]))):0),0)))}）`:'';
  return`${a[0].name} 你好，這是你目前的 ${a.length} 張訂單：\n\n${a.map(o=>`【${o.no}】${ST[o.status]}\n${o.items.map(i=>`・${i.name}${i.opt?' '+i.opt:''} × ${i.qty}${o.status==='ask'?'':'　'+nt(i.price*i.qty)}`).join('\n')}${o.fee?'\n・運費　'+nt(o.fee):''}${o.pfee?'\n・付款手續費　'+nt(o.pfee):''}${o.status==='ask'?'':`\n小計 ${nt(tot(o))}`}${o.track?'\n物流單號 '+o.track:''}`).join('\n\n')}\n\n合計 ${nt(p.reduce((s,o)=>s+tot(o),0))}，已付 ${nt(p.reduce((s,o)=>s+num(o.paid),0))}，${d>0?'待付 '+nt(d)+f:'已付清'}`}
function orders(){
  const c=k=>D.orders.filter(o=>o.status===k).length,du=D.orders.filter(o=>owe(o)>0).length;
  v.innerHTML=`<div class="row sp" style="margin-bottom:18px"><h1>訂單</h1><button class="b red" data-a="neworder">新增訂單</button></div>${Rd('o_by','檢視方式',[['no','依訂單'],['who','依客人']],ui.by)}<div class="filt" style="margin-top:14px"><input id="oq" type="search" placeholder="搜尋姓名、編號、商品" aria-label="搜尋訂單" value="${esc(ui.oq)}"><div class="cats">${[['','全部',D.orders.length],...Object.entries(ST).map(([k,t])=>[k,t,c(k)]),['due','未收齊',du]].filter(x=>!x[0]||x[2]||x[0]===ui.os).map(([k,t,n])=>`<button class="${k===ui.os?'on':''}" aria-pressed="${k===ui.os}" data-a="os" data-id="${k}">${t} ${n}</button>`).join('')}</div></div><div id="ol">${ordersHTML()}</div>`}
function settle(o){if(o.items.length&&['ok','bought'].includes(o.status))o.status=o.items.every(i=>i.got>=i.qty)?'bought':'ok'}
function readEd(){
  const g=id=>document.getElementById(id)?.value??'';
  Object.assign(ed,{name:g('e_name').trim(),phone:g('e_phone').trim(),line:g('e_line').trim(),fee:num(g('e_fee')),pfee:$('#e_pfee')?num(g('e_pfee')):num(ed.pfee),note:g('e_note'),track:g('e_track').trim(),status:g('e_status'),paid:num(g('e_paid')),way:g('e_way')});if(g('e_cur')!==ed.payCur){ed.payCur=g('e_cur');ed.payRate=rateIn(ed.payCur)}
  ed.items.forEach((i,k)=>{i.name=g('i_n'+k);i.opt=g('i_o'+k);i.qty=Math.max(1,Math.round(num(g('i_q'+k))));i.price=num(g('i_p'+k));i.cost=num(g('i_c'+k));const cu=g('i_u'+k);if(cu!==i.cur){i.cur=cu;i.rate=buyIn(cu)}i.got=Math.min(i.got,i.qty)})}
const edSum=()=>{const p=goods(ed)-costOf(ed);return`<span>總計 <b class="n sum">${nt(tot(ed))}</b></span><span>尚欠 <b class="redt">${nt(Math.max(0,due(ed)))}${inCur(ed,due(ed))}</b></span><span>利潤 <b class="${p<0?'redt':'okt'}">${nt(p)}</b></span>`};
function editV(){
  draft={};const o=ed;
  open(edNew?'新增訂單':'訂單 '+o.no,`<div class="g2">${F('e_name','姓名',o.name)}${F('e_phone','手機',o.phone,'tel')}${F('e_line','LINE 名稱',o.line)}${S('e_status','狀態',Object.entries(ST),o.status)}</div>
  ${o.items.map((i,k)=>`<div class="ln"><div class="full row sp"><b>品項${o.items.length>1?' '+(k+1):''}</b><button type="button" class="b txt" data-a="rmline" data-i="${k}">移除</button></div><div class="full">${F('i_n'+k,'商品',i.name)}</div>${/^https?:\/\//i.test(i.link||'')?`<p class="full mut" style="overflow-wrap:anywhere"><a href="${esc(i.link)}" target="_blank" rel="noopener noreferrer" style="color:inherit">${esc(i.link)}</a></p>`:''}${F('i_o'+k,'款式',i.opt)}${F('i_q'+k,'數量',i.qty,'number','min="1"')}${F('i_p'+k,'售價（台幣）',i.price,'number','min="0"')}${F('i_c'+k,'買價',i.cost,'number','min="0" step="any"')}${S('i_u'+k,'買價幣別',curOpts(i.cur),i.cur)}</div>`).join('')}
  <div class="row"><select id="e_add" aria-label="選擇商品" style="flex:1 1 180px;width:auto">${D.products.flatMap(p=>(p.opts.length?p.opts:['']).map(x=>`<option value="${esc(p.id+'|'+x)}">${esc(p.name)} ${esc(x)}</option>`)).join('')}<option value="|">自己輸入商品</option></select><button type="button" class="b" data-a="addline">加入品項</button></div>
  <div class="g2">${F('e_fee','運費（沒有就填 0）',o.fee,'number','min="0"')}${num(o.pfee)||$('#e_pfee')?F('e_pfee','付款手續費（台幣）',num(o.pfee),'number','min="0"'):''}${F('e_track','物流單號',o.track)}${S('e_way','付款方式',[...(o.way?[]:[['','未指定']]),...WAY.map(w=>[w,w])],o.way||'')}${S('e_cur','付款幣別',curOpts(o.payCur||'TWD'),o.payCur||'TWD')}${F('e_paid','已收金額（台幣）',o.paid,'number','min="0"')}<div style="align-self:end"><button type="button" class="b" data-a="payhalf">收一半訂金</button> <button type="button" class="b" data-a="payall">已付清</button></div></div>${T('e_note','備註',o.note)}
  <div class="row sp" id="esum">${edSum()}</div><div class="row"><button class="b red" type="button" data-a="saveorder" style="flex:1">儲存</button>${edNew?'':`<button class="b" type="button" data-a="msg">複製給客人的訊息</button><button class="b txt redt" type="button" data-a="delorder">刪除</button>`}</div><div id="delw" class="np" style="margin:0" hidden></div>`)}
let po=null;
const payFc=o=>o.payCur&&o.payCur!=='TWD'?ceilTo(o.payCur,due(o)/(o.payRate||rateIn(o.payCur))):0;
function payV(o){
  po=o.id;const d=due(o),f=payFc(o),num1='min="0" step="any" inputmode="decimal"';
  open('收款：'+o.name,`<div class="row sp"><span>總計 <b>${nt(tot(o))}</b></span><span>已收 <b>${nt(o.paid)}</b></span></div><div><p>還要收</p><p class="n redt" style="font-size:48px">${nt(d)}${f?` <span style="font-size:28px;color:var(--ink)">${fmt(o.payCur,f)}</span>`:''}</p>${o.way?`<p class="mut">客人選擇${payBy(o)}</p>`:''}</div>
  <div class="${f?'two':''}">${f?F('r_f',`這次收到（${curName(o.payCur)}）`,f,'number',num1):''}${F('r_t','這次收到（台幣）',d,'number',num1)}</div><p class="mut" id="r_hint"></p><button class="b red" type="button" data-a="payok" id="r_ok"></button>`);payUpd()}
function payUpd(){const o=D.orders.find(x=>x.id===po);if(!o)return;const x=num($('#r_t').value),l=due(o)-x;$('#r_ok').textContent=l<=0?'收齊，完成訂單':'記錄收款';$('#r_ok').disabled=!x||l<0;
  $('#r_hint').textContent=l<0?`比還要收的多了 ${nt(-l)}，請確認金額。`:l>0&&x?`收款後還差 ${nt(l)}，訂單會先留在「已出貨」。`:l>0?'請填寫這次收到的金額。':'剛好收齊，訂單會標記為「已完成」。'}
function msg(o){return`${o.name} 你好，訂單 ${o.no}（${ST[o.status]}）\n${o.items.map(i=>`・${i.name}${i.opt?' '+i.opt:''} × ${i.qty}　${nt(i.price*i.qty)}`).join('\n')}${o.fee?'\n運費　'+nt(o.fee):''}${o.pfee?'\n付款手續費　'+nt(o.pfee):''}\n總計 ${nt(tot(o))}，已付 ${nt(o.paid)}，${due(o)>0?'待付 '+nt(due(o))+inCur(o,due(o)):'已付清'}${o.way?'\n付款方式：'+payBy(o):''}${o.track?'\n物流單號 '+o.track:''}`}

function lines(){const m=new Map();[...D.orders].sort((a,b)=>a.at-b.at).filter(o=>['ok','bought'].includes(o.status)).forEach(o=>o.items.forEach((i,k)=>{const key=i.pid?i.pid+'|'+i.opt+'|'+i.cur:o.id+'|'+k;if(!m.has(key))m.set(key,{key,i,need:0,got:0,L:[]});const g=m.get(key);g.need+=i.qty;g.got+=i.got;g.L.push([o,i])}));return[...m.values()]}
function buy(){
  const a=lines(),need=a.reduce((s,g)=>s+g.need,0),got=a.reduce((s,g)=>s+g.got,0),left=c=>a.reduce((s,g)=>s+g.L.reduce((t,[,i])=>t+(i.cur===c?(i.qty-i.got)*i.cost:0),0),0);
  /* 只買到一部分的商品，未購買和已購買都會列出 */
  const f=ui.bf,list=a.filter(g=>f==='todo'?g.got<g.need:f==='done'?g.got>0:true);
  const by=Object.groupBy?Object.groupBy(list,g=>g.i.where||'其他'):list.reduce((m,g)=>((m[g.i.where||'其他']??=[]).push(g),m),{});
  v.innerHTML=`<h1>採購清單</h1><p style="margin-top:8px">已確認訂單的商品會自動合併到這裡，先下單的客人優先分到貨。</p>${a.length?`<div class="row" style="margin-top:20px;gap:6px 28px"><span>已買 <b class="n" style="font-size:36px">${got}</b> / ${need} 件</span><span>${need===got?'全部買齊了':'還要準備'} ${[...new Set(a.map(g=>g.i.cur))].filter(c=>left(c)>0).map(c=>`<b class="n" style="font-size:32px;margin-right:10px">${fmt(c,Math.round(left(c)*100)/100)}</b>`).join('')}</span></div><div class="prog" role="img" aria-label="已買 ${got} 件，共 ${need} 件"><i style="width:${need?got/need*100:0}%"></i></div><div class="cats" style="margin-bottom:22px">${[['','全部',need],['todo','未購買',need-got],['done','已購買',got]].map(([k,t,n])=>`<button class="${k===f?'on':''}" aria-pressed="${k===f}" data-a="bf" data-id="${k}">${t} ${n} 件</button>`).join('')}</div>${list.length?'':`<div class="empty">${f==='todo'?'全部買齊了，沒有未購買的商品。':'還沒有買到的商品。'}</div>`}${Object.entries(by).map(([w,gs])=>`<section style="margin-bottom:30px"><h2 style="margin-bottom:8px">${esc(w)}</h2>${gs.sort((x,y)=>(x.got>=x.need)-(y.got>=y.need)).map(g=>`<div class="buy ${g.got>=g.need&&f!=='done'?'fin':''}"><div class="pic">${pic(byId(g.i.pid))}</div><div><h3>${esc(g.i.name)} ${esc(g.i.opt)}</h3><p class="mut">${g.L.map(([o,i])=>`${esc(o.name)} ${i.qty}`).join('、')}</p></div><div class="qty"><button data-a="got" data-id="${esc(g.key)}" data-n="${g.got-1}" aria-label="少一件" ${g.got?'':'disabled'}>−</button><span class="n">${g.got}/${g.need}</span><button data-a="got" data-id="${esc(g.key)}" data-n="${g.got+1}" aria-label="買到一件" ${g.got<g.need?'':'disabled'}>+</button></div><div class="paid"><label class="row" style="flex-wrap:nowrap">實際買價<input data-cost="${esc(g.key)}" id="b_${esc(g.key)}" type="number" min="0" step="any" value="${esc(g.i.cost)}" style="margin:0"></label><span class="mut">${curName(g.i.cur)}／件</span>${g.got<g.need?`<button class="b dark" data-a="got" data-id="${esc(g.key)}" data-n="${g.need}">全部買到</button>`:''}</div></div>`).join('')}</section>`).join('')}`:'<div class="empty" style="margin-top:20px">目前沒有要買的商品。到「訂單」確認訂單後就會出現。</div>'}`}

function goodsAdmin(){
  v.innerHTML=`<div class="row sp" style="margin-bottom:18px"><h1>商品</h1><button class="b red" data-a="newp">新增商品</button></div>${D.products.map(p=>{const c=p.cost*rateOf(p)+num(p.freight),s=priceOf(p);return`<article class="buy" style="${p.on?'':'opacity:.55'}"><div class="pic">${pic(p)}</div><div><h3>${esc(p.name)}</h3><p class="mut">${esc(p.where)}，買價 ${p.cur!=='TWD'?fmt(p.cur,num(p.cost))+'／':''}${nt(p.cost*rateOf(p))}，售價 <b style="color:var(--ink)">${nt(s)}${p.pc==='TWD'?'':'／'+fcOf(p)}</b>，每件賺 <b class="${s-c<0?'redt':'okt'}">${nt(s-c)}</b>${anyPct(p)?`<br>客人看到 <b style="color:var(--ink)">${custTxt(p)}</b>（含付款加成）`:''}</p></div><div class="row" style="justify-content:end"><button class="b txt" data-a="onoff" data-id="${esc(p.id)}">${p.on?'下架':'上架'}</button><button class="b" data-a="editp" data-id="${esc(p.id)}">編輯</button></div></article>`}).join('')||'<div class="empty">還沒有商品，按「新增商品」開始。</div>'}`}
const PLACES=['藥妝店','百貨地下街','生活雜貨店','文具店','網路商店'];
const places=()=>(D.set.places??[...new Set([...D.products.map(p=>p.where),...PLACES])]).filter(x=>x&&x!=='其他');
const placeOpts=()=>{const w=pe.where||'其他',a=[...places(),'其他'];if(!a.includes(w))a.unshift(w);return a.map(x=>`<option ${x===w?'selected':''}>${esc(x)}</option>`).join('')};
const placeList=()=>places().map(x=>`<div class="row sp"><span>${esc(x)}</span><button type="button" class="b txt redt" data-a="rmplace" data-id="${esc(x)}" aria-label="刪除 ${esc(x)}">刪除</button></div>`).join('')||'<p class="mut">還沒有地點，先在上面新增。</p>';
function placeV(){if($('#p_where')){$('#p_where').innerHTML=placeOpts();$('#np_list').innerHTML=placeList()}}
const fcur=()=>pe.tw?'TWD':$('#p_cur')?.value||(pe.pc!=='TWD'?pe.pc:fc0()),fcLabel=t=>`${curName(fcur())}${t}（${CURS[fcur()][1]}）`;
function fcLabels(){for(const e of df.querySelectorAll('[data-fc]'))e.textContent=fcLabel(e.dataset.fc)}
function costs(){
  const t=$('#p_twd').value.trim(),T=num(t);if(pe.tw)return{cur:'TWD',cost:T,costT:null};
  const c=fcur(),j=num($('#p_cost').value),man=pe.man&&t!=='';
  /* 海外商品只填了台幣：反推外幣買價，仍算海外商品 */
  return{cur:c,cost:j||(man?ceilTo(c,T/buyIn(c)):0),costT:man?T:null}}
/* 切換海外／台灣商品，已填的金額換算後保留 */
function setType(tw){
  if(!tw&&fc0()==='TWD'){toast('請先到「設定」新增外幣幣別');const r=document.querySelector('[name=p_type][value=tw]');if(r)r.checked=true;return}
  readP();const p=pe;p.tw=tw;
  if(tw){p.cost=Math.round(p.cost*rateOf(p));if(p.priceJ!=null){p.price=priceOf(p);p.priceJ=null}p.cur=p.pc='TWD';p.costT=null;p.man=true}
  else{const t=p.cost,c=fc0();p.cur=p.pc=c;p.cost=t?ceilTo(c,t/buyIn(c)):0;p.costT=t||null;p.man=t>0}
  p.pm=p.price!=null?'T':null;prodV()}
function readP(){const g=id=>document.getElementById(id).value;Object.assign(pe,{name:g('p_name').trim(),where:g('p_where').trim()||'其他',...costs(),pc:fcur(),freight:num(g('p_fr')),opts:[...new Set(g('p_opts').split(/[,，、\n]/).map(x=>x.trim()).filter(Boolean))],price:pe.pm==='T'?num(g('p_price')):null,priceJ:pe.pm==='J'&&!pe.tw?num(g('p_pj')):null,desc:g('p_desc').trim()})}
function pHint(){const c=pe.cost*rateOf(pe)+pe.freight,s=priceOf(pe);return`${pe.priceJ!=null?`用${curName(pe.pc)}訂價，台幣售價會跟著匯率變。`:pe.price!=null?'用台幣訂價，改匯率時台幣售價不變。':''}${pe.priceJ!=null||pe.price!=null?'<br>':''}${pe.cur==='TWD'?'台灣商品，用台灣代購費計算，客人只會看到台幣售價。':pe.costT!=null?'台幣用你自己填的金額，清空就改回匯率換算。':`台幣買價用買價匯率換算（1 ${CURS[pe.cur][3]}＝${buyIn(pe.cur)} 台幣），也可以自己改。`}${pe.cur!=='TWD'?`售價用賣價匯率（${rateIn(pe.cur)}）。`:''}<br>自動售價 ${nt(auto(pe,D.set))}（成本 ${nt(c)}）。目前售價 ${nt(s)}，每件賺 <b class="${s-c<0?'redt':'okt'}">${nt(s-c)}</b>${anyPct(pe)?`<br>加上付款加成後，客人看到 <b>${custTxt(pe)}</b>`:''}`}
function ph(){const a=auto(pe,D.set)||'';$('#p_price').placeholder=a&&'自動 '+a;if($('#p_pj'))$('#p_pj').placeholder=a&&'自動 '+ceilTo(pe.pc,a/rateIn(pe.pc))}
function prodV(){
  draft={};const p=pe,isNew=!byId(p.id);p.tw??=p.cur==='TWD';p.man??=p.cur==='TWD'||p.costT!=null;if(p.cur!=='TWD'&&p.pc!==p.cur){if(p.priceJ!=null){p.price=priceOf(p);p.priceJ=null}p.pc=p.cur}p.pm??=p.priceJ!=null?'J':p.price!=null?'T':null;
  open(isNew?'新增商品':'編輯商品',`${Rd('p_type','商品種類',[['sea','海外商品'],['tw','台灣商品']],p.tw?'tw':'sea')}<div class="row"><div class="pic" id="pp" style="width:120px;border-radius:6px">${pic(p)}</div><label style="flex:1 1 180px">商品照片（拍照或選圖）<input id="p_img" type="file" accept="image/*"></label>${p.img?'<button type="button" class="b txt" data-a="noimg">移除照片</button>':''}</div>${F('p_name','商品名稱',p.name)}${!p.tw&&curOpts(p.pc).length>2?S('p_cur','外幣幣別',curOpts(p.pc).filter(x=>x[0]!=='TWD'),p.pc):''}<div class="${p.tw?'':'two'}">${p.tw?'':F('p_cost','<span data-fc="買價"></span>',p.cur!=='TWD'&&p.cost||'','number','min="0" step="any" inputmode="decimal"')}${F('p_twd','台幣買價（$）',p.cost?Math.round(p.cost*rateOf(p)):'','number','min="0" step="any" inputmode="decimal"')}</div><div><div class="wh"><label>購買地點<select id="p_where">${placeOpts()}</select></label><button type="button" class="b" data-a="places" aria-expanded="false" aria-controls="np">編輯地點</button></div><div class="np" id="np" hidden><div class="wh"><label>新增地點<input id="np_new" maxlength="20"></label><button type="button" class="b dark" data-a="addplace">新增</button></div><div id="np_list">${placeList()}</div></div></div><div class="g2">${F('p_fr','每件分攤運費（台幣）',p.freight||'','number','min="0"')}${F('p_opts','款式（用逗號分開）',p.opts.join('、'))}</div><div><div class="${p.tw?'':'two'}">${p.tw?'':F('p_pj','<span data-fc="售價"></span>',p.pm?ceilTo(p.pc,priceIn(p,p.pc)):'','number','min="0" step="any" inputmode="decimal"')}${F('p_price','台幣售價（$）',p.pm?priceOf(p):'','number','min="0" step="any" inputmode="decimal"')}</div><p class="mut" style="margin-top:6px">${p.tw?'留空就用公式自動算。':'填其中一格，另一格會自動換算。兩格留空就用公式自動算。'}</p></div><p id="phint">${pHint()}</p>${T('p_desc','商品說明',p.desc)}<div class="row"><button class="b red" type="button" data-a="savep" style="flex:1">儲存</button>${isNew?'':'<button class="b txt redt" type="button" data-a="delp">刪除</button>'}</div>`);fcLabels();ph()}
const counted=o=>['ok','bought','sent','done'].includes(o.status);
/* 分析表：把已確認的訂單依月份、商品、客人、地點或訂單加總 */
const ANS=[['month','月份'],['goods','商品'],['who','客人'],['where','購買地點'],['order','訂單']];
function analyse(kind,a){
  const m=new Map(),put=(k,name,q,rev,cost,oid)=>{const x=m.get(k)||{k,name,q:0,rev:0,cost:0,ids:new Set()};x.q+=q;x.rev+=rev;x.cost+=cost;x.ids.add(oid);m.set(k,x)};
  for(const o of a)for(const i of o.items){const rev=i.qty*i.price,cost=i.qty*(i.cost*i.rate+i.freight),d=new Date(o.at);
    if(kind==='month'){const k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');put(k,`${d.getFullYear()}/${d.getMonth()+1}`,i.qty,rev,cost,o.id)}
    else if(kind==='goods')put((i.pid||i.name)+'|'+i.opt,i.name+(i.opt?' '+i.opt:''),i.qty,rev,cost,o.id);
    else if(kind==='who')put(whoKey(o),o.name,i.qty,rev,cost,o.id);
    else if(kind==='where')put(i.where,i.where,i.qty,rev,cost,o.id);
    else put(o.id,o.name+' '+o.no,i.qty,rev,cost,o.id)}
  const l=[...m.values()].map(x=>({...x,n:x.ids.size,win:x.rev-x.cost,pct:x.rev?Math.round((x.rev-x.cost)/x.rev*100):0})),by=ui.sort;
  return kind==='month'?l.sort((x,y)=>x.k<y.k?1:-1).slice(0,12):l.sort((x,y)=>y[by]-x[by]||y.rev-x.rev)}
const anCols=k=>k==='month'||k==='who'||k==='where'?['單數','n']:['件數','q'];
function anTable(kind,l){
  const [cn,ck]=anCols(kind),mx=Math.max(1,...l.map(x=>Math.max(x.rev,x.cost))),t=l.reduce((s,x)=>({q:s.q+x.q,rev:s.rev+x.rev,win:s.win+x.win}),{q:0,rev:0,win:0}),cnt=ck==='q'?t.q:new Set(l.flatMap(x=>[...x.ids])).size,top=l.slice(0,ui.more?999:10);
  return`<table class="an"><thead><tr><th>${ANS.find(x=>x[0]===kind)[1]}</th><th>${cn}</th><th>收入</th><th>利潤</th><th>利潤率</th></tr></thead><tbody>${top.map(x=>`<tr><td>${esc(x.name)}</td><td>${x[ck]}</td><td>${nt(x.rev)}</td><td class="${x.win<0?'redt':'okt'}"><b>${nt(x.win)}</b></td><td>${x.pct}%</td></tr><tr class="ab" aria-hidden="true"><td colspan="5"><div>${x.win>=0?`<i style="width:${x.cost/mx*100}%"></i><i class="pw" style="width:${x.win/mx*100}%"></i>`:`<i style="width:${x.rev/mx*100}%"></i><i class="l" style="width:${-x.win/mx*100}%"></i>`}</div></td></tr>`).join('')}</tbody><tfoot><tr><td>合計</td><td>${cnt}</td><td>${nt(t.rev)}</td><td class="${t.win<0?'redt':'okt'}"><b>${nt(t.win)}</b></td><td>${t.rev?Math.round(t.win/t.rev*100):0}%</td></tr></tfoot></table>${l.length>10?`<button class="b" data-a="more" style="margin-top:14px">${ui.more?'只看前 10 名':`看全部 ${l.length} 筆`}</button>`:''}`}
const inRange=o=>{if(ui.range==='all')return true;const n=new Date(),d=new Date(o.at);if(ui.range==='year')return d.getFullYear()===n.getFullYear();const x=new Date(n.getFullYear(),n.getMonth()-(ui.range==='last'?1:0),1);return d.getFullYear()===x.getFullYear()&&d.getMonth()===x.getMonth()};
function anList(){const all=D.orders.filter(counted);return analyse(ui.an,ui.an==='month'?all:all.filter(inRange))}
function money(){
  const a=D.orders.filter(o=>counted(o)&&inRange(o)),R=a.reduce((s,o)=>s+goods(o),0),C=a.reduce((s,o)=>s+costOf(o),0),U=a.reduce((s,o)=>s+Math.max(0,due(o)),0),l=anList();
  v.innerHTML=`<div class="row sp"><h1>帳務</h1><div class="row" style="gap:6px">${[['month','本月'],['last','上月'],['year','今年'],['all','全部']].map(([k,t])=>`<button class="chip ${ui.range===k?'on':''}" data-a="range" data-id="${k}">${t}</button>`).join('')}</div></div>
  <div class="big"><div>利潤<span class="n ${R-C<0?'redt':'okt'}">${nt(R-C)}</span></div><div>商品收入<span class="n">${nt(R)}</span></div><div>成本<span class="n">${nt(C)}</span></div><div>還沒收的錢<span class="n redt">${nt(U)}</span></div></div>
  <div class="row sp"><h2>分析表</h2>${l.length?'<button class="b txt" data-a="ancopy">複製表格</button>':''}</div><div class="cats" style="margin-bottom:14px">${ANS.map(([k,t])=>`<button class="${k===ui.an?'on':''}" aria-pressed="${k===ui.an}" data-a="an" data-id="${k}">${t}</button>`).join('')}</div>
  ${l.length?`<div class="row sp" style="margin-bottom:10px"><p class="mut lg"><i></i>成本<i class="pw"></i>利潤${l.some(x=>x.win<0)?'<i class="l"></i>虧損':''}</p>${ui.an==='month'?'<p class="mut">最近 12 個月，不受上方期間影響</p>':`<label class="so">排序<select id="an_sort">${[['win','利潤'],['rev','收入'],['q','件數'],['pct','利潤率']].map(([k,t])=>`<option value="${k}" ${k===ui.sort?'selected':''}>${t}</option>`).join('')}</select></label>`}</div>${anTable(ui.an,l)}<p class="mut" style="margin-top:14px">只算已確認的訂單，含付款加成，不含寄給客人的運費。</p>`:'<div class="empty">這段期間沒有已確認的訂單。</div>'}`}

/* 設定頁：賣場與匯率、使用說明 */
function setup(){
  const s=D.set,h=ui.st==='help';
  v.innerHTML=`<h1>設定</h1><div class="cats" style="margin:14px 0 22px">${[['','賣場與匯率'],['help','使用說明']].map(([k,t])=>`<button class="${k===ui.st?'on':''}" aria-pressed="${k===ui.st}" data-a="st" data-id="${k}">${t}</button>`).join('')}</div>${h?helpHTML():`<form id="setf" novalidate><p class="mut">改匯率後，成本、自動售價和用外幣訂的售價會重新計算；已成立的訂單金額不變。</p><div class="np" style="margin:14px 0 0"><h3>幣別與匯率</h3><p class="mut">登錄後，商品可以用這個幣別填買價和售價，客人的付款幣別選單也會自動出現。</p>${Rd('s_fxm','匯率模式',[['','手動設定'],['auto','每天自動更新']],s.fxm.on?'auto':'')}${s.fxm.on?`<p class="mut" style="margin-top:10px">每天早上約 8 點多換成當天的國際匯率，之後整天不變。客人打開賣場就會自動換算，你不用打開 App。買價和賣價用同一個匯率，利潤來自代購費。</p><p class="mut"><b>匯率加 %</b>：銀行賣你外幣會比國際行情貴一點，已先代入台灣銀行換現鈔的大約差距。設定一次就好，不用每天改；刷卡請改填海外手續費。${fxErr?`<br><b class="redt">今天還沒抓到，先沿用 ${fxDay(s.fxm.day)} 的匯率。</b>`:`<br>目前是 ${fxDay(s.fxm.day)} 的匯率。`}${FXBY}</p>`:''}${s.fxm.on?'':`<p class="mut"><b>買價匯率</b>：你實際換匯或刷卡的匯率，用來算成本，客人看不到。<b>賣價匯率</b>：用來算售價和客人付款，差額就是你的匯差利潤。</p>`}${Object.entries(s.fx).map(([c,x])=>`<div class="fxr"><div class="row sp"><b>${curName(c)}<span class="mut" style="font-weight:400">　1 ${CURS[c][3]}＝${s.fxm.on&&s.fxm.base[c]?r4(s.fxm.base[c])+' 台幣':'多少台幣'}</span></b><button type="button" class="b txt redt" data-a="rmfx" data-id="${c}" aria-label="刪除${curName(c)}">刪除</button></div>${s.fxm.on?`${F('s_ab_'+c,'匯率加 %',s.fxm.add[c]?.b||0,'number','min="-50" max="100" step="any"')}<p class="mut" id="fxr_${c}" style="margin-top:6px">${fxLine(c,draft['s_ab_'+c]??s.fxm.add[c]?.b)}</p>`:`<div class="two">${F('s_fxb_'+c,'買價匯率',buyIn(c),'number','min="0" step="any" inputmode="decimal"')}${F('s_fx_'+c,'賣價匯率',x,'number','min="0" step="any" inputmode="decimal"')}</div>`}</div>`).join('')||'<p style="margin:12px 0">目前沒有外幣，只能新增台灣商品。</p>'}<div class="fxadd"><label>新增幣別<select id="nf_cur">${Object.keys(CURS).filter(c=>!regs().includes(c)).map(c=>`<option value="${c}">${curName(c)}</option>`).join('')}</select></label><label>${s.fxm.on?"匯率加 %":"買價匯率"}<input id="nf_rateb" type="number" step="any" ${s.fxm.on?`value="${GAP[Object.keys(CURS).find(c=>!regs().includes(c))]??0}"`:'min="0" inputmode="decimal"'}></label>${s.fxm.on?"":`<label>賣價匯率<input id="nf_rate" type="number" min="0" step="any" inputmode="decimal"></label>`}<button type="button" class="b dark" data-a="addfx">新增</button></div></div><h2 style="margin:30px 0 4px">付款加成</h2><p class="mut">客人用這個幣別付款時，海外商品的售價再加多少 %，台灣商品不加。商品頁會直接顯示加完的金額；不加就填 0。</p><div class="g2">${regs().map(c=>F('s_pp_'+c,`用${curName(c)}付款，加 %`,s.pfee[c]?.p||0,'number','min="0" max="100" step="any" inputmode="decimal"')).join('')}</div><h2 style="margin:30px 0 10px">代購費</h2><div class="g2">${F('s_jp','海外代購費 %',s.feeJP,'number','min="0" step="any"')}${F('s_tw','台灣代購費 %',s.feeTW,'number','min="0" step="any"')}</div><h2 style="margin:30px 0 10px">賣場資料</h2><div class="g2" style="margin-bottom:14px">${S('s_open','賣場狀態',[['1','接單中'],['0','暫停接單']],s.open?'1':'0')}${F('s_shop','店名',s.shop)}${F('s_trip','首頁標題',s.trip)}${F('s_cut',onlyJ()?'日本商品收單日':'海外商品收單日',s.cutoff,'date')}</div>${T('s_pay','付款說明（有連結的人都看得到，匯款帳號建議用 LINE 傳）',s.pay)}<div class="row" style="margin-top:14px"><button class="b red">儲存設定</button></div></form>`}`}

/* 使用說明：公式和例子直接用目前的設定計算，改了公式要一起改這裡 */
function helpHTML(){
  const s=D.set,n2=x=>(+x.toFixed(2)).toLocaleString('en-US'),E=fc0()==='TWD'?'JPY':fc0(),Er=rateIn(E,s),Eu=CURS[E][3],ex={cur:E,pc:E,cost:1000,costT:null,freight:10,price:null,priceJ:null},
    rb=buyIn(E,s),co=ex.cost*rb+ex.freight,a=ex.cost*Er,b=a*(1+s.feeJP/100),c=b+ex.freight,p=ten(c),au=s.fxm.on,fx=Object.entries(s.fx),li=x=>`<ul>${x.map(t=>`<li>${t}</li>`).join('')}</ul>`,ol=x=>`<ol>${x.map(t=>`<li>${t}</li>`).join('')}</ol>`;
  const sec=[
  ['price','售價怎麼算',`<p>新增商品時，售價留空，就用這個公式自動算：</p>
    <p class="fml">售價 ＝ 外幣買價 × 賣價匯率 ×（1 ＋ 代購費 %）＋ 每件分攤運費<br>最後無條件進位到 10 元</p><p class="fml">成本 ＝ 外幣買價 × 買價匯率 ＋ 每件分攤運費</p><p>台灣商品沒有匯率，直接用台幣買價計算。</p>
    ${li([...(au?[`<b>匯率</b>：你目前用「每天自動更新」，買價和賣價是同一個匯率，今天 1 ${Eu} ＝ ${Er} 台幣。`]:[`<b>買價匯率</b>：你實際換匯或刷卡的匯率，只用來算成本，客人看不到。目前 1 ${Eu} ＝ ${rb} 台幣。`,`<b>賣價匯率</b>：算售價和客人付款用的匯率。目前 1 ${Eu} ＝ ${Er} 台幣。`]),'<b>自己填了台幣買價</b>：成本用你填的金額，自動售價也會跟著調整。',`<b>代購費</b>：海外商品 ${n2(s.feeJP)}%，台灣商品 ${n2(s.feeTW)}%，在「設定」修改。新增商品時選「海外商品」或「台灣商品」來決定用哪一個。`,'<b>每件分攤運費</b>：國際運費或行李費平均到每件的金額，沒填就是 0。'])}
    <h3>用你目前的設定算一次</h3><p>買價 ${fmt(E,1000)}、分攤運費 $10：</p>
    <div class="calc"><span>用賣價匯率換成台幣</span><span>1,000 × ${Er}</span><b>${n2(a)}</b><span>加代購費 ${n2(s.feeJP)}%</span><span>${n2(a)} × ${n2(1+s.feeJP/100)}</span><b>${n2(b)}</b><span>加分攤運費</span><span>${n2(b)} ＋ 10</span><b>${n2(c)}</b><span>進位到 10 元</span><span></span><b class="redt">${nt(p)}</b><span>成本</span><span>1,000 × ${rb} ＋ 10</span><b>${n2(co)}</b><span>每件賺</span><span>${n2(p)} − ${n2(co)}</span><b class="${p<co?'redt':'okt'}">${nt(p-co)}</b></div>${au?'<p class="mut">匯率每天變動時，因為進位的關係，實際售價可能和這裡差 10 元。</p>':''}
    <h3>自己訂價</h3>${li(['填<b>外幣售價</b>：台幣用賣價匯率換算，不足 1 元進位。之後匯率變了，台幣售價會跟著變。','填<b>台幣售價</b>：台幣固定不變，外幣售價跟著匯率變。','想改回自動計算，把售價清空就好。',au?'自動更新匯率不賺匯差，利潤來自代購費。覺得賺太少，就調高代購費。':'利潤可以從代購費賺，也可以從匯差賺。如果賣價匯率已經加上利潤，代購費可以調低或設成 0，避免重複加。'])}
    <h3>沒有自動算進去的費用</h3><p>當地消費稅和刷卡的海外手續費。買價請填含稅價；刷卡的話，把實際扣款金額填在台幣買價，手續費就會算進去。${au?'也可以把手續費填在「匯率加 %」，兩種選一種就好，避免重複算。':''}</p>`],
  ['start','第一次使用',ol(['到「設定」選匯率模式（手動設定或每天自動更新），確認匯率和代購費，填好首頁標題和收單日，按「儲存設定」。','到「商品」按「新增商品」，先選海外商品或台灣商品，再填名稱、買價，加上照片。','按最上方的「分享」，把賣場連結傳給客人。連結固定不變，每位客人給一次就好。','客人下單後，到「訂單」按「確認訂單」。','出門採購時打開「採購」，買到就按 ＋。'])],
  ['pf','付款加成',`<p class="fml">客人付的金額 ＝ 售價 ×（1 ＋ 該幣別的加成 %）<br>台幣和日幣不足 1 元進位</p><p>例如售價 ¥1,000、賣價匯率 0.20，日幣加 5%、台幣加 10%：</p><div class="calc"><span>用日幣付款</span><span>1,000 × 1.05</span><b>¥1,050</b><span>用台幣付款</span><span>1,000 × 0.20 × 1.1</span><b>$220</b></div>${li(['在「設定」的「付款加成」，每種幣別分開設定。','商品頁直接顯示加完的金額，客人不會看到另外加收多少。','只加在海外商品，台灣商品照原本的售價。','加收的金額算進商品收入和利潤。','不含寄給客人的運費。','在訂單「明細」改付款幣別，單價會跟著換算；自己改過的單價不會動。','改設定只影響之後的新訂單。'])}<p>目前設定：${regs().map(c=>`${curName(c)} ${pct(c)}%`).join('、')}</p>`],
  ['order','訂單怎麼處理',`${li(['<b>待報價</b>：客人許願的商品。按「報價」填售價和買價，存檔後變成待確認。','<b>待確認</b>：客人剛送出。按「確認訂單」後才會進入採購清單和帳務。','<b>待採購 → 已買到</b>：採購清單全部買齊，會自動變成已買到。','<b>已買到 → 已出貨</b>：寄出或交貨後按「標記出貨」。','<b>已出貨 → 已完成</b>：還有欠款時，按鈕會變成「收款」，填好收到的金額，收齊才會完成；已經收齊的，直接按「標記完成」。','<b>依客人檢視</b>：手機號碼相同的訂單會放在一起，可以複製合併明細，或一次標記全部付清。訂單本身不會合併，客人的編號照樣能查。','<b>沒有成交的訂單</b>：把狀態改成「已取消」，不要刪除。刪除已確認的訂單，帳務數字會跟著減少。'])}<p>LINE 上收到的訂單，可以按「新增訂單」自己加。看到「金額和目前售價不同」的紅字，請先核對金額再確認。看到「下單後匯率有更新」是正常的，代表客人用下單當時的匯率算，照原金額確認就可以；金額差很多時再核對。</p>`],
  ['pay','怎麼記錄收款',`<p><b>出貨後收款</b>：按訂單上的「收款」，填<b>這次收到</b>的金額，App 會自動加總。只收一部分時，訂單會留在「已出貨」，下次再按一次就好。</p><p><b>出貨前收訂金或全額</b>：</p>${ol(['在訂單按「明細」，找到「已收金額（台幣）」。','按「收一半訂金」、「已付清」，或自己輸入金額。','按「儲存」。'])}${li(['在「明細」填的是<b>累計總數</b>：先收 500，再收 500，要改成 1000。','收到外幣時，填換算後的台幣金額。','「訂單」篩選列最後的「未收齊」，可以只看還沒付完的客人。'])}`],
  ['buy','採購清單',li(['相同商品和款式會自動加總，並列出是哪些客人要的。','先下單的客人優先分到貨。','可以切換只看「未購買」或「已購買」。只買到一部分的商品，兩邊都會列出。','當地價格不同時，改「實際買價」，利潤會重新計算，客人的金額不變。'])],
  ['an','分析表怎麼看',`${li(['在「帳務」下方，可以依<b>月份、商品、客人、購買地點、訂單</b>五種方式看。','上方選的期間（本月、上月、今年、全部）會影響分析表；只有「月份」固定列出最近 12 個月。','長條是成本加利潤，越長金額越大。<b>紅色代表虧損</b>，請檢查售價或匯率。','<b>利潤率</b> ＝ 利潤 ÷ 收入。可以依利潤、收入、件數或利潤率排序，預設列出前 10 名。','按「複製表格」，可以貼到 Excel 或 Google 試算表。'])}<p>「客人」是用手機號碼判斷同一個人，和訂單的「依客人」相同。</p>`],
  ['set','設定頁有什麼',li(['<b>匯率模式</b>：「手動設定」自己填買價和賣價匯率；「每天自動更新」由 App 抓當天匯率。','<b>幣別</b>：可以自己新增或刪除，包含日幣。','<b>付款加成</b>：客人用不同幣別付款時，海外商品的售價再加的 %。','<b>代購費</b>：海外商品和台灣商品分開設定，只影響自動計算的售價。','<b>賣場資料</b>：店名、首頁標題、收單日、賣場狀態和付款說明，客人都看得到。','改完要按最下面的「儲存設定」。改錯了，可以馬上按「復原」。'])],
  ['money','帳務數字的意思',`${li(['<b>商品收入</b>：售價 × 數量，含付款加成，不含寄給客人的運費。','<b>成本</b>：買價換成台幣，加上每件分攤運費。','<b>利潤</b>：商品收入 − 成本。','<b>還沒收的錢</b>：訂單總計 − 已收金額，這裡包含運費。'])}<p>只計算已確認的訂單；待報價、待確認和已取消的不算。訂單成立後，再改商品售價不會影響它的金額。</p>`],
  ['auto','每天自動更新匯率',`<p>目前是<b>${au?'每天自動更新':'手動設定'}</b>。在「設定」的「匯率模式」切換。</p><p class="fml">使用的匯率 ＝ 當天國際匯率 ×（1 ＋ 匯率加 %）</p><p>例如當天 1 日圓 ＝ 0.2038 台幣，加 2%，就用 0.2079。</p>${li(['<b>每天變的是匯率</b>，早上約 8 點多換一次，之後整天不變。客人打開賣場時會自動換算，你不用打開 App。','<b>匯率加 % 設定一次就好</b>，不用每天改。它不是利潤，是補上銀行賣你外幣比國際匯率貴的部分。','<b>買價和賣價用同一個匯率</b>，不賺匯差，利潤來自代購費。','<b>刷卡</b>：把匯率加 % 改成信用卡的海外手續費。','<b>抓不到匯率時</b>，會沿用你上次打開 App 時的售價，客人照樣能下單。'])}<h3>哪些售價會跟著變</h3>${li(['<b>會變</b>：售價留空自動計算的、用外幣訂價的。','<b>台幣售價不變</b>：自己填台幣售價的、自動計算但台幣買價是自己填的、台灣商品。','已送出的訂單，金額照下單當時，不會改變。'])}<h3>匯率加 % 的參考值</h3><p>新增幣別時會先代入，可以自己改。這是台灣銀行現鈔賣出價和國際匯率的大約差距（2026/12/27 牌價），不會每天更新。</p><p>${Object.keys(GAP).map(c=>`${curName(c)} ${GAP[c]}%`).join('、')}</p>`],
  ['cur','幣別和匯率',`<p>目前登錄：</p>${fx.length?li(fx.map(([k,x])=>au?`1 ${CURS[k][3]} ＝ ${x} 台幣`:`1 ${CURS[k][3]}：買價 ${buyIn(k,s)}、賣價 ${x} 台幣`)):'<p>沒有外幣。</p>'}${li(['<b>買價匯率</b>算成本和利潤，<b>賣價匯率</b>算售價、客人看到的外幣金額和付款金額。','<b>手動設定</b>：兩個匯率分開填，固定用你填的數字，請在開團前自己改。','<b>每天自動更新</b>：兩個匯率相同，詳細請看上面的「每天自動更新匯率」。','在「設定」新增或刪除幣別，包含日幣。還有商品在用的幣別不能刪除，要先改掉或刪掉那些商品。','客人結帳可以選台幣，或購物車裡商品顯示的外幣。台灣商品只顯示台幣。','已確認的訂單會記住當時的成本和付款匯率，之後匯率變了不影響它。'])}`],
  ['faq','常見問題',li(['<b>同一位客人下了好幾單？</b>到「訂單」切換「依客人」，手機相同的會放在一起。','<b>客人查不到訂單？</b>要用訂單編號加「下單時」填的手機。','<b>改了價錢，舊訂單會變嗎？</b>不會，只影響之後的新訂單。','<b>為什麼今天的售價和昨天不同？</b>用「每天自動更新」時，售價會跟著匯率變。想要固定，就自己填台幣售價，或改成手動設定。','<b>商品不賣了？</b>按「下架」就好，之後還能重新上架。','<b>可以換手機或電腦用嗎？</b>可以，用同一個 Email 登入，資料都會在。','<b>看不到新功能？</b>重新打開原本的網址，會自動換成最新版；使用中有更新時，畫面下方會出現「有新版本」，按一下就好。','<b>忘記密碼？</b>登入頁填好 Email，再按「忘記密碼」。'])],
  ['shop','客人那邊看到什麼',li(['不用註冊，填姓名和手機就能下單。',`看得到售價、收單日和付款說明；看不到買價、代購費、利潤和其他客人的訂單。${au?'自動更新時買價和賣價用同一個匯率，所以客人看到的換算匯率就是你的成本匯率。':'買價匯率也看不到。'}`,'<b>結帳時剛好換價</b>：會先提醒客人確認新的總計，再送出訂單。','<b>取消訂單</b>：在你按「確認訂單」之前、還沒付款時，客人可以在「查訂單」自己取消。取消後會列在「已取消」，並註明「客人自己取消」。','用訂單編號加下單時的手機，可以查進度和待付金額。','過了收單日，海外商品會停止下單，台灣商品和許願還可以送出。','想全部停止接單，到「設定」把賣場狀態改成「暫停接單」。','沒有庫存上限，商品賣完請自己按「下架」。'])]];
  return`<div class="help">${sec.map(([k,t,h])=>`<details data-h="${k}" ${ui.help.includes(k)?'open':''}><summary>${t}</summary><div>${h}</div></details>`).join('')}</div>`}

/* 邀請碼管理（只有管理者看得到） */
const invDay=t=>new Date(num(t)).toLocaleDateString('zh-TW');
function invite(){
  const a=(invites||[]).slice().sort((x,y)=>y.at-x.at),free=a.filter(x=>!x.used),used=a.filter(x=>x.used);
  v.innerHTML=`<h1>邀請碼</h1><p style="margin:8px 0 18px">有邀請碼的人才能開賣場，每組只能用一次。客人下單不需要邀請碼。</p>${invErr?'<div class="np"><b class="redt">讀不到邀請碼</b><p>請先到 Firebase 更新 Firestore 規則，再重新整理這一頁。</p></div>':`<form id="invf" class="wh" novalidate style="max-width:520px">${F('n_note','備註，例如要給誰（只有你看得到）','','text','maxlength="40"')}<button class="b red">產生</button></form>
  <h2 style="margin:30px 0 8px">還沒使用（${free.length}）</h2>${free.map(x=>`<div class="inv"><div><span class="n">${codeFmt(x.id)}</span><p class="mut">${esc(x.note||'沒有備註')}，${invDay(x.at)} 產生</p></div><div class="act"><button class="b dark" data-a="invcopy" data-id="${x.id}">複製邀請</button><button class="b txt redt" data-a="invdel" data-id="${x.id}">作廢</button></div></div>`).join('')||'<p class="mut">沒有可用的邀請碼，按「產生」新增一組。</p>'}
  ${used.length?`<h2 style="margin:30px 0 8px">已使用（${used.length}）</h2>${used.map(x=>`<div class="inv"><div><b>${esc(x.name||'賣場')}</b><p class="mut">${codeFmt(x.id)}${x.note?'，'+esc(x.note):''}，${invDay(x.usedAt)} 開店</p></div></div>`).join('')}`:''}`}`}
function watchInvites(){if(!isAdmin())return;subs.push(onSnapshot(collection(db,'dgInvites'),q=>{invErr=false;invites=q.docs.filter(d=>/^[A-Z2-9]{8}$/.test(d.id)).map(d=>{const x=d.data();return{id:d.id,at:num(x.at),note:str(x.note,40),used:str(x.used,8),usedAt:num(x.usedAt),name:str(x.name,40)}});if(phase==='ready'&&view0()==='invite'){if(typing())later=true;else render()}},e=>{console.error(e);invErr=true;if(phase==='ready'&&view0()==='invite')render()}))}

/* ========= 畫面切換與操作 ========= */
const R={shop,track,orders,buy,goods:goodsAdmin,money,setup,invite};
const VIEWS=CUST?['shop','track']:['orders','buy','goods','money','setup'];
const view0=()=>{const h=location.hash.slice(1);return VIEWS.includes(h)||h==='invite'&&isAdmin()?h:VIEWS[0]};
const link=()=>location.origin+location.pathname+'?s='+sid;
const box=(h,t,x='')=>`<div class="gate"><h1>${h}</h1><p style="margin:12px 0 20px">${t}</p>${x}</div>`;
let mode=INV?'up':'in';
function gate(){
  $('#tabs').innerHTML='';$('#hero').innerHTML='';$('#shopname').textContent='代購小舖';$('#seg').innerHTML=user&&!CUST?'<a href="#" data-a="logout">登出</a>':'';
  if(phase==='load')v.innerHTML='<p class="empty">載入中…</p>';
  if(phase==='gone')v.innerHTML=CUST?box('找不到這個賣場','請確認連結是否完整，或向賣家再要一次連結。'):box('賣場資料不見了','請重新整理頁面再試。');
  if(phase==='error')v.innerHTML=box('連不上資料庫','請檢查網路，連上後會自動繼續；太久沒反應就重新整理。');
  if(phase==='auth')v.innerHTML=box(mode==='up'?'開一間代購賣場':'賣家登入',mode==='up'?'用 Email 註冊，再輸入邀請碼，就能開自己的賣場。':'登入後管理你的商品、訂單和帳務。',`<form id="authf" novalidate style="display:grid;gap:14px">${F('a_mail','Email','','email','autocomplete="email"')}<label>密碼${mode==='up'?'（至少 6 個字）':''}<input id="a_pw" type="password" autocomplete="${mode==='up'?'new-password':'current-password'}"></label><button class="b red">${mode==='up'?'註冊':'登入'}</button><div class="row sp"><button class="b txt" type="button" data-a="mode">${mode==='up'?'已經有帳號，去登入':'還沒有帳號，去註冊'}</button>${mode==='up'?'':'<button class="b txt" type="button" data-a="forgot">忘記密碼</button>'}</div></form>`);
  if(phase==='open')v.innerHTML=box('設定你的賣場',isAdmin()?'之後都可以在「設定」修改。':'輸入邀請碼就能開賣場，其他設定之後都可以在「設定」修改。',`<form id="openf" novalidate style="display:grid;gap:14px">${isAdmin()?'':F('n_code','邀請碼（沒有的話，請向介紹你來的人索取）',INV&&codeFmt(INV),'text','autocomplete="off" autocapitalize="characters" placeholder="例如 K7M2-9QXF"')}${F('n_shop','店名','','text','maxlength="40"')}${F('n_trip','首頁標題，例如「東京連線代購」','','text','maxlength="60"')}${S('n_cur','主要代購的外幣',Object.keys(CURS).filter(c=>c!=='TWD').map(c=>[c,curName(c)]),'JPY')}<div class="two">${F('n_rateb','買價匯率','','number','min="0" step="any" inputmode="decimal" placeholder="例如 0.21"')}${F('n_rate','賣價匯率','','number','min="0" step="any" inputmode="decimal" placeholder="例如 0.23"')}</div><p class="mut">匯率填「1 單位外幣＝多少台幣」。之後可以在「設定」再加其他幣別。買價匯率算你的成本，賣價匯率算售價；不想分開就填一樣的數字。</p><div class="two">${F('n_jp','海外代購費 %','20','number','min="0" step="any"')}${F('n_tw','台灣代購費 %','10','number','min="0" step="any"')}</div><button class="b red">開張</button></form>`)}
function render(){
  if(phase!=='ready')return gate();
  const h=view0(),own=user&&D.set.owner===user.uid,todo=D.orders.filter(o=>['ask','new'].includes(o.status)).length,tb=CUST?0:lines().reduce((s,g)=>s+g.need-g.got,0),cn=CUST?cartOK().reduce((s,c)=>s+c.qty,0):0;
  document.title=D.set.shop;$('#shopname').textContent=D.set.shop;
  $('#seg').innerHTML=CUST?(own?'<a href="./">回管理端</a>':''):`<a href="#" data-a="share" class="on">分享</a><a href="?s=${sid}">看賣場</a><a href="#" data-a="logout">登出</a>`;
  $('#tabs').innerHTML=(CUST?[['shop','商品'],['track','查訂單']]:[['orders','訂單',todo],['buy','採購',tb],['goods','商品'],['money','帳務'],['setup','設定'],...(isAdmin()?[['invite','邀請碼']]:[])]).map(([k,t,n])=>`<a href="#${k}" class="${k===h?'on':''}" ${k===h?'aria-current="page"':''}>${t}${n?`<i>${n}</i>`:''}</a>`).join('')+(CUST?`<a href="#shop" class="cart" data-a="cart">購物車${cn?`<i>${cn}</i>`:''}</a>`:'');
  $('#hero').innerHTML='';R[h]();if(CUST&&!own)v.insertAdjacentHTML('beforeend','<p class="demo" style="margin-top:36px"><a href="./" style="color:inherit">我也要開代購賣場</a></p>')}
const cats=x=>{const c=$('.cats'),b=c.querySelector('.on');c.scrollLeft=x;if(b){const l=b.offsetLeft-c.offsetLeft;if(l<c.scrollLeft+16||l+b.offsetWidth>c.scrollLeft+c.clientWidth-40)c.scrollLeft=l-c.clientWidth/2+b.offsetWidth/2}};
const A={
  close(){dlg.close()},undo(){if(undo){const u=undo;undo=null;$('#toast').hidden=true;commit(u.map(([p,b])=>[p,b])).catch(fail)}},
  mode(){mode=mode==='up'?'in':'up';gate()},
  async forgot(){const m=$('#a_mail').value.trim();if(!m){toast('先填 Email，再按忘記密碼');return $('#a_mail').focus()}try{await sendPasswordResetEmail(auth,m);toast('如果這個 Email 有註冊，重設信會寄到信箱')}catch(e){toast(authErr(e))}},
  async logout(){await signOut(auth);location.hash='';},
  share(){const u=link(),t=`${D.set.shop}${D.set.trip?'｜'+D.set.trip:''}\n${u}`;open('分享賣場',`<p>把這個連結傳給客人，不用註冊就能下單。</p><label>賣場連結<input id="z_link" readonly value="${esc(u)}"></label><div class="row"><button class="b red" type="button" data-a="copylink" style="flex:1">複製連結</button><a class="b" style="flex:1" target="_blank" rel="noopener" href="https://line.me/R/share?text=${encodeURIComponent(t)}">用 LINE 傳</a>${navigator.share?'<button class="b" type="button" data-a="sysshare" style="flex:1">其他方式</button>':''}</div>${D.products.some(p=>p.on)?'':'<p class="mut">目前還沒有上架商品，建議先上架再分享。</p>'}`)},
  invcopy(b){const c=b.dataset.id;navigator.clipboard.writeText(`邀請你開一間代購賣場！\n邀請碼：${codeFmt(c)}\n打開連結，用 Email 註冊就能開店：\n${location.origin+location.pathname}?i=${c}`).then(()=>toast('已複製邀請，可以貼到 LINE'),()=>toast('無法複製，請再試一次'))},
  async invdel(b){const w=writeBatch(db);w.delete(doc(db,'dgInvites',b.dataset.id));try{await w.commit();toast(`${codeFmt(b.dataset.id)} 已作廢`)}catch(e){fail(e)}},
  copylink(){navigator.clipboard.writeText(link()).then(()=>toast('已複製賣場連結'),()=>{$('#z_link').select();toast('請長按連結複製')})},
  sysshare(){navigator.share({title:D.set.shop,url:link()}).catch(()=>{})},
  where(b){ui.where=b.dataset.id;const x=$('.cats').scrollLeft;shop();cats(x)},view(b){view(byId(b.dataset.id))},cart(){cartV()},
  qs(b){const t=$('#'+b.dataset.id),v=num(t.value)+ +b.dataset.n;if(v>QM)toast(`每項最多 ${QM} 件`);qSet(t,qn(v))},
  addcart(b){const opt=$('#c_opt')?.value||'',q=qn($('#c_qty').value),e=cart.find(c=>c.pid===b.dataset.id&&c.opt===opt);const big=e&&e.qty+q>QM;e?e.qty=qn(e.qty+q):cart.push({pid:b.dataset.id,opt,qty:q});store.set(CART,cart);dlg.close();render();toast(big?`購物車裡這項已達上限 ${QM} 件`:'已加入購物車')},
  cq(b){const c=cart[b.dataset.i];if(c.qty+ +b.dataset.n>QM)return toast(`每項最多 ${QM} 件`);c.qty+=+b.dataset.n;if(c.qty<1)cart.splice(b.dataset.i,1);store.set(CART,cart);const t=dlg.scrollTop;cartV();dlg.scrollTop=t;render()},
  async place(b){b.disabled=true;await custFx();b.disabled=false;if(!$('#k_sum'))return;const t0=$('#k_sum').textContent;kUpd();if($('#k_sum').textContent!==t0){cartV();return toast('售價剛更新，請確認新的總計再送出')}
    if(!need(['k_name','姓名'],['k_phone','正確的手機']))return;const g=id=>document.getElementById(id).value.trim();
    const items=cartOK().map(c=>mk(byId(c.pid),c.opt,c.qty,$('#k_cur').value)),o={no:newNo(),name:g('k_name'),phone:g('k_phone'),line:g('k_line'),fee:0,note:g('k_note'),way:radio('k_way'),payCur:$('#k_cur').value,payRate:1,status:'new',at:Date.now(),items,paid:0,track:''};
    if(!items.length)return;o.payRate=rateFor(o);if(!await add(o,b))return;cart=[];store.set(CART,cart);draft={};render();open('訂單已送出',`<p>訂單編號</p><p class="n redt" style="font-size:56px">${o.no}</p><p>總計 ${nt(tot(o))}${inCur(o,tot(o))}，用${payBy(o)}付款。我確認後會跟你聯絡，之後用編號和手機就能查進度。</p><button class="b dark" type="button" data-a="totrack">查看訂單</button>`)},
  cx(b){ui.cx=b.dataset.id;track()},
  async cxok(b){const id=b.dataset.id;if(!navigator.onLine)return toast('目前沒有網路，連線後再取消');b.disabled=true;b.textContent='取消中…';
    try{await setDoc(ref('orders/'+id),{status:'cancel',by:'guest'},{mergeFields:['status','by']});ui.cx='';raw.orders.set(id,{...raw.orders.get(id),status:'cancel',by:'guest'});refresh();toast('訂單已取消')}
    catch(e){console.error(e);ui.cx='';track();toast(/permission/.test(e?.code||'')?'賣家可能已經確認訂單，請直接聯絡賣家取消':'沒有取消成功，請再試一次')}},
  totrack(){dlg.close();location.hash='track'},
  os(b){ui.os=b.dataset.id;const x=$('.cats').scrollLeft;orders();cats(x)},range(b){ui.range=b.dataset.id;money()},
  who(b){const k=b.dataset.id;ui.who=ui.who.includes(k)?ui.who.filter(x=>x!==k):[...ui.who,k];$('#ol').innerHTML=ordersHTML()},
  an(b){ui.an=b.dataset.id;ui.more=false;const x=$('.cats').scrollLeft;money();cats(x)},more(){ui.more=!ui.more;money()},
  ancopy(){const [cn,ck]=anCols(ui.an),t=[[ANS.find(x=>x[0]===ui.an)[1],cn,'收入','成本','利潤','利潤率'],...anList().map(x=>[x.name.replace(/[\t\n]/g,' '),x[ck],Math.round(x.rev),Math.round(x.cost),Math.round(x.win),x.pct+'%'])].map(x=>x.join('\t')).join('\n');navigator.clipboard.writeText(t).then(()=>toast('已複製，可以貼到 Excel 或 Google 試算表'),()=>toast('無法複製，請再試一次'))},
  st(b){ui.st=b.dataset.id;setup();scrollTo(0,0)},
  bf(b){ui.bf=b.dataset.id;store.set('dg-bf',ui.bf);buy()},
  whomsg(b){navigator.clipboard.writeText(whoMsg(b.dataset.id)).then(()=>toast('已複製合併明細，可以貼到 LINE'),()=>toast('無法複製，請再試一次'))},
  whopay(b){const a=whoOrders(b.dataset.id).filter(o=>owe(o)>0),t=a.reduce((s,o)=>s+owe(o),0);change(`${a[0].name}：${a.length} 單已付清，共收 ${nt(t)}`,()=>a.forEach(o=>o.paid=tot(o)))},
  payok(){const o=D.orders.find(x=>x.id===po),x=num($('#r_t').value);if(!o||!x||x>due(o))return;const all=x>=due(o);
    change(all?`${o.name}：已收齊，訂單完成`:`${o.name}：已收 ${nt(x)}，還差 ${nt(due(o)-x)}`,()=>{o.paid=num(o.paid)+x;if(all)o.status='done'});dlg.close()},
  next(b){const o=D.orders.find(x=>x.id===b.dataset.id);if(o.status==='ask')return A.edit(b);if(o.status==='ok')return location.hash='buy';if(o.status==='sent'&&due(o)>0)return payV(o);const to={new:'ok',bought:'sent',sent:'done'}[o.status];change(`${o.name}：${ST[to]}${to==='sent'&&due(o)>0?'，尾款還有 '+nt(due(o)):''}`,()=>{o.status=to;settle(o)})},
  edit(b){ed=structuredClone(D.orders.find(x=>x.id===b.dataset.id));edNew=false;edWas=ed.status;editV()},
  neworder(){edNew=true;ed={id:'',manual:true,no:newNo(),name:'',phone:'',line:'',fee:0,note:'',way:'轉帳',payCur:'TWD',payRate:1,status:'new',at:Date.now(),items:[],paid:0,track:''};editV()},
  keep(){if(edNew)ed.payRate=rateFor(ed);const t=dlg.scrollTop;editV();dlg.scrollTop=t},
  addline(){readEd();const x=$('#e_add').value,k=x.indexOf('|'),p=byId(x.slice(0,k));ed.items.push(p?mk(p,x.slice(k+1),1,ed.payCur):{pid:'',name:'',opt:'',link:'',qty:1,price:0,cost:0,cur:fc0(),rate:buyIn(fc0()),freight:0,got:0,where:'其他'});A.keep()},
  rmline(b){readEd();ed.items.splice(b.dataset.i,1);A.keep()},
  payhalf(){readEd();$('#e_paid').value=Math.round(tot(ed)/2);readEd();$('#esum').innerHTML=edSum()},payall(){readEd();$('#e_paid').value=tot(ed);readEd();$('#esum').innerHTML=edSum()},
  async saveorder(){readEd();if(!ed.name){toast('請填寫姓名');return $('#e_name').focus()}if(!ed.items.length||ed.items.some(i=>!i.name.trim()))return toast('請加入品項並填好商品名稱');
    const cu=D.orders.find(o=>o.id===ed.id),was=cu?.status;if(cu?.by&&was==='cancel'&&edWas!=='cancel'){dlg.close();return toast('客人剛剛取消了這張訂單，這次的修改沒有儲存')}
    if(ed.status==='ask'&&was==='ask'&&ed.items.every(i=>i.price>0))ed.status='new';
    if(ed.status==='done'&&was!=='done'&&due(ed)>0){toast(`還有 ${nt(due(ed))} 沒收，收齊才能完成`);return $('#e_paid').focus()}
    if(['bought','sent','done'].includes(ed.status)&&ed.status!==was)ed.items.forEach(i=>i.got=i.qty);if(ed.status==='ok'&&was==='bought')ed.items.forEach(i=>i.got=0);settle(ed);
    /* 自己新增的訂單改了手機時，換成新的訂單 ID，客人才查得到 */
    const old=ed.id;if(ed.manual)ed.id=await orderId(ed.no,ed.phone);
    change('訂單已儲存',()=>{const k=D.orders.findIndex(o=>o.id===old);k<0?D.orders.unshift(ed):D.orders[k]=ed});dlg.close()},
  /* 已列入帳務的訂單，刪除前先提醒 */
  delorder(){const o=D.orders.find(x=>x.id===ed.id);if(!o||!['ok','bought','sent','done'].includes(o.status))return A.delnow();
    const w=$('#delw');w.innerHTML=`<b>這張訂單已列入帳務</b><p style="margin:6px 0 12px">刪除後，商品收入會少 ${nt(goods(o))}、利潤會少 ${nt(goods(o)-costOf(o))}，客人也查不到這張訂單。已經成交的請保留；沒有成交的，改成「已取消」就好，紀錄還會留著。</p><div class="row"><button type="button" class="b dark" data-a="cancelorder">改成已取消</button><button type="button" class="b txt redt" data-a="delnow">仍要刪除</button></div>`;w.hidden=false;w.scrollIntoView({block:'nearest'})},
  cancelorder(){$('#e_status').value='cancel';A.saveorder()},
  delnow(){change('訂單已刪除',()=>D.orders=D.orders.filter(o=>o.id!==ed.id));dlg.close()},
  msg(){readEd();navigator.clipboard.writeText(msg(ed)).then(()=>toast('已複製，可以貼到 LINE'),()=>toast('無法複製，請再試一次'))},
  got(b){const g=lines().find(x=>x.key===b.dataset.id);let n=Math.min(g.need,num(b.dataset.n));change(`${g.i.name} 已買 ${n}/${g.need}`,()=>{g.L.forEach(([,i])=>{i.got=Math.min(i.qty,n);n-=i.got});g.L.forEach(([o])=>settle(o))})},
  newp(){pe={id:uid(),ts:Date.now(),name:'',where:'',cur:fc0(),pc:fc0(),cost:0,freight:0,opts:[],price:null,desc:'',img:'',on:true};prodV()},
  editp(b){pe=structuredClone(byId(b.dataset.id));prodV()},onoff(b){const p=byId(b.dataset.id);change(p.name+(p.on?' 已下架':' 已上架'),()=>p.on=!p.on)},
  places(b){const n=$('#np');n.hidden=!n.hidden;b.setAttribute('aria-expanded',!n.hidden);b.textContent=n.hidden?'編輯地點':'收起'},
  addplace(){const e=$('#np_new'),x=e.value.trim();if(!x){toast('請輸入地點名稱');return e.focus()}if(x==='其他'||places().includes(x))return toast('已經有這個地點');readP();change('已新增 '+x,()=>D.set.places=[...places(),x]);pe.where=x;e.value='';placeV()},
  rmplace(b){const x=b.dataset.id,n=D.products.filter(p=>p.where===x).length;readP();change(`已刪除 ${x}${n?`，原有 ${n} 件商品的地點不變`:''}`,()=>D.set.places=places().filter(y=>y!==x));if(pe.where===x&&byId(pe.id)?.where!==x)pe.where='其他';placeV()},
  addfx(){const c=$('#nf_cur').value,b=num($('#nf_rateb').value),x=num($('#nf_rate')?.value);if(!c)return;const m=D.set.fxm;if(m.on){if(!m.base[c])return toast('抓不到這個幣別的匯率');return change(`已新增${curName(c)}`,()=>{const a=sg($('#nf_rateb').value);m.add[c]={b:a,s:a};D.set.fx=fxOf({...D.set.fx,[c]:m.base[c]});calcFx()})}
    if(!b||!x){toast('請填寫買價和賣價匯率');return $(b?'#nf_rate':'#nf_rateb').focus()}
    change(`已新增${curName(c)}`,()=>{D.set.fx=fxOf({...D.set.fx,[c]:x});D.set.fxB=fxOf({...D.set.fxB,[c]:b})})},
  rmfx(b){const c=b.dataset.id,n=D.products.filter(p=>p.cur===c||p.pc===c).length;if(n)return toast(`還有 ${n} 件商品用${curName(c)}，請先改掉再刪除`);delete draft['s_fx_'+c];for(const k of['s_fxb_','s_pp_','s_ab_'])delete draft[k+c];change(`已刪除${curName(c)}`,()=>{for(const k of['fx','fxB','pfee']){const f={...D.set[k]};delete f[c];D.set[k]=f}delete D.set.fxm.add[c]})},
  noimg(){readP();pe.img='';prodV()},
  savep(){readP();if(!pe.name){toast('請填寫商品名稱');return $('#p_name').focus()}if(!priceOf(pe)){toast('請填寫買價或售價');return $('#p_cost').focus()}
    delete pe.man;delete pe.pm;delete pe.tw;if(isPhoto(pe.img)){const id=newPhotoId(pe.id);photoNew=[[id,pe.img]];keepPhoto(id,pe.img);pe.img=id}change('商品已儲存',()=>{const k=D.products.findIndex(p=>p.id===pe.id);k<0?D.products.unshift(pe):D.products[k]=pe});dlg.close()},
  delp(){change('商品已刪除',()=>D.products=D.products.filter(p=>p.id!==pe.id));dlg.close()}
};
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(b){if(b.tagName==='A')e.preventDefault();A[b.dataset.a](b)}else if(e.target===dlg)dlg.close()});
document.addEventListener('submit',async e=>{e.preventDefault();const g=id=>document.getElementById(id).value.trim();
  if(e.target.id==='wish'){if(!need(['w_name','商品名稱'],['w_who','你的名字'],['w_phone','正確的手機']))return;const o={way:'轉帳',payCur:'TWD',payRate:1,no:newNo(),name:g('w_who'),phone:g('w_phone'),line:'',fee:0,note:'',status:'ask',at:Date.now(),paid:0,track:'',items:[{pid:'',name:g('w_name'),opt:'',link:g('w_link'),qty:qn(g('w_qty')),price:0,cost:0,cur:fc0(),rate:rateIn(fc0()),freight:0,got:0,where:'許願商品'}]};if(await add(o,e.target.querySelector('button'))){draft={};render();toast(`許願已送出，編號 ${o.no}`)}}
  if(e.target.id==='find'){const id=await orderId(g('t_no').toUpperCase(),g('t_phone'));try{const s=await getDoc(ref('orders/'+id));if(!s.exists()){ui.look='';return toast('查不到，請確認編號和手機')}raw.orders.set(id,s.data());ui.look=id;watch(id);rebuild();track()}catch(x){console.error(x);toast('查詢失敗，請檢查網路')}}
  if(e.target.id==='setf'){const au=D.set.fxm.on,was=JSON.stringify(D.set.fxm.add),no=!au&&Object.keys(D.set.fx).find(c=>!(num(g('s_fx_'+c))>0&&num(g('s_fxb_'+c))>0));if(no)return toast(`請填寫${curName(no)}的買價和賣價匯率`);change('設定已儲存',()=>{D.set={...D.set,open:g('s_open')==='1',shop:g('s_shop').slice(0,40)||D.set.shop,trip:g('s_trip').slice(0,60),cutoff:g('s_cut'),fx:au?D.set.fx:Object.fromEntries(Object.entries(D.set.fx).map(([c,x])=>[c,num(g('s_fx_'+c))||x])),pfee:pfeeOf(Object.fromEntries(regs().map(c=>[c,{p:g('s_pp_'+c)}]))),fxB:au?D.set.fxB:fxOf(Object.fromEntries(Object.keys(D.set.fx).map(c=>[c,num(g('s_fxb_'+c))||buyIn(c)]))),fxm:au?{...D.set.fxm,add:Object.fromEntries(Object.keys(D.set.fx).map(c=>[c,{b:sg(g('s_ab_'+c)),s:sg(g('s_ab_'+c))}]))}:D.set.fxm,feeJP:num(g('s_jp')),feeTW:num(g('s_tw')),pay:g('s_pay').slice(0,500)};if(au)calcFx(JSON.stringify(D.set.fxm.add)!==was);draft={}});render()}
  if(e.target.id==='authf'){const m=g('a_mail'),pw=document.getElementById('a_pw').value,b=e.target.querySelector('.red');if(!m||!pw)return toast('請填寫 Email 和密碼');b.disabled=true;
    try{await(mode==='up'?createUserWithEmailAndPassword:signInWithEmailAndPassword)(auth,m,pw);draft={}}catch(x){b.disabled=false;toast(authErr(x))}}
  if(e.target.id==='invf'){const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',c=[...crypto.getRandomValues(new Uint8Array(8))].map(x=>a[x%a.length]).join(''),b=e.target.querySelector('.red'),note=g('n_note').slice(0,40);b.disabled=true;
    try{delete draft.n_note;document.getElementById('n_note').value='';await setDoc(doc(db,'dgInvites',c),{at:Date.now(),note,used:'',usedAt:0,by:'',name:''});toast(`已產生 ${codeFmt(c)}`)}catch(x){fail(x)}finally{b.disabled=false}}
  if(e.target.id==='openf'){const code=isAdmin()?'':g('n_code').toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/0/g,'O').replace(/1/g,'I');if(!isAdmin()&&!/^[A-Z2-9]{8}$/.test(code)){toast('請輸入 8 個字的邀請碼');return document.getElementById('n_code').focus()}
    if(!g('n_shop'))return toast('請填寫店名');if(!(num(g('n_rate'))>0&&num(g('n_rateb'))>0))return toast('請填寫買價和賣價匯率');const b=e.target.querySelector('.red');b.disabled=true;
    const a='abcdefghjkmnpqrstuvwxyz23456789',id=[...crypto.getRandomValues(new Uint8Array(8))].map(x=>a[x%a.length]).join(''),w=writeBatch(db),t=Date.now(),n_c=has(CURS,g('n_cur'))&&g('n_cur')!=='TWD'?g('n_cur'):'JPY';
    w.set(doc(db,'dgShops',id),{owner:user.uid,shop:g('n_shop').slice(0,40),trip:g('n_trip').slice(0,60),cutoff:'',pay:'',rate:n_c==='JPY'?num(g('n_rate')):0.21,...(n_c==='JPY'?{}:{fx:{[n_c]:num(g('n_rate')),_v:2}}),open:true,at:t});w.set(doc(db,'dgUsers',user.uid),code?{shop:id,at:t,invite:code}:{shop:id,at:t});if(code)w.set(doc(db,'dgInvites',code),{used:id,usedAt:t,by:user.uid,name:g('n_shop').slice(0,40)},{mergeFields:['used','usedAt','by','name']});w.set(doc(db,'dgShops',id,'private','settings'),{feeJP:num(g('n_jp')),feeTW:num(g('n_tw')),rateB:n_c==='JPY'?num(g('n_rateb')):0,fxB:n_c==='JPY'?{}:{[n_c]:num(g('n_rateb'))},places:null});
    try{await w.commit();draft={};if(INV)history.replaceState(null,'',location.pathname);enter()}catch(x){b.disabled=false;if(code&&/permission|not-found/.test(x?.code||'')){console.error(x);toast('邀請碼不正確，或已經被用過')}else fail(x)}}
});
document.addEventListener('input',e=>{const t=e.target;
  if(t.id==='nf_cur'){if(D.set.fxm.on)$('#nf_rateb').value=GAP[t.value]??0}
  else if(t.name==='o_by'){ui.by=t.value;store.set('dg-by',t.value);$('#ol').innerHTML=ordersHTML()}
  else if(t.name==='s_fxm')setFxm(t.value==='auto');
  else if(t.name==='p_type')setType(t.value==='tw');
  else if(t.type==='radio'){draft[t.name]=t.value;kUpd()}
  else if(t.id==='q'){ui.q=t.value;$('#goods').innerHTML=goodsHTML()}else if(t.id==='oq'){ui.oq=t.value;$('#ol').innerHTML=ordersHTML()}
  else if(/^[wktsn]_|^a_mail$/.test(t.id)){draft[t.id]=t.value;if(t.id==='k_cur')kUpd();const m=/^s_ab_(\w+)$/.exec(t.id);if(m)$('#fxr_'+m[1]).innerHTML=fxLine(m[1],t.value)}
  else if(/^[ei]_/.test(t.id)&&ed&&t.id!=='e_add'){const c0=ed.payCur||'TWD';readEd();if(ed.payCur!==c0){ed.items.forEach((i,k)=>{const p=byId(i.pid);if(p&&i.price===payP(p,c0)){i.price=payP(p,ed.payCur);$('#i_p'+k).value=i.price}});ed.payRate=rateFor(ed)}else if(edNew)ed.payRate=rateFor(ed);$('#esum').innerHTML=edSum()}
  else if(/^r_[ft]$/.test(t.id)){const o=D.orders.find(x=>x.id===po),f=o&&payFc(o);
    if(f){const k=o.payRate||rateIn(o.payCur),n=num(t.value);if(t.id==='r_f')$('#r_t').value=t.value===''?'':n===f?due(o):Math.round(n*k);else $('#r_f').value=t.value===''?'':n===due(o)?f:ceilTo(o.payCur,n/k)}if(o)payUpd()}
  else if(/^p_/.test(t.id)&&t.type!=='file'){if(t.id==='p_twd')pe.man=t.value.trim()!=='';if((t.id==='p_cost'||t.id==='p_cur')&&!pe.man){const j=num($('#p_cost').value);$('#p_twd').value=j?Math.round(j*buyIn(fcur())):''}if(t.id==='p_pj'||t.id==='p_price'){const j=t.id==='p_pj',e=t.value.trim()==='';pe.pm=e?null:j?'J':'T';if(!pe.tw)$(j?'#p_price':'#p_pj').value=e?'':j?up(num(t.value)*rateIn(fcur())):ceilTo(fcur(),num(t.value)/rateIn(fcur()))}if(t.id==='p_cur'){fcLabels();if(pe.pm==='J')$('#p_price').value=up(num($('#p_pj').value)*rateIn(fcur()));if(pe.pm==='T')$('#p_pj').value=ceilTo(fcur(),num($('#p_price').value)/rateIn(fcur()))}readP();$('#phint').innerHTML=pHint();ph()}});
document.addEventListener('change',e=>{const t=e.target;
  if(t.id==='an_sort'){ui.sort=t.value;money()}
  if(t.dataset.cost){const g=lines().find(x=>x.key===t.dataset.cost);g.L.forEach(([,i])=>i.cost=num(t.value));const b=sync();toast('買價已更新，利潤重新計算',b.length?b:null);setTimeout(render,300)}
  if(t.id==='p_img'&&t.files[0]){const u=URL.createObjectURL(t.files[0]),im=new Image();im.onload=()=>{const k=Math.min(1,640/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);readP();let q=.75;do pe.img=c.toDataURL('image/jpeg',q);while(pe.img.length>250000&&(q-=.12)>.2);URL.revokeObjectURL(u);$('#pp').innerHTML=pic(pe)};im.onerror=()=>toast('這張圖片無法讀取，請改用 JPG 或 PNG');im.src=u}});
dlg.addEventListener('close',()=>document.body.append($('#toast')));
df.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();if(e.target.id==='np_new'&&!e.isComposing)A.addplace()}});
document.addEventListener('toggle',e=>{const k=e.target.dataset?.h;if(k)ui.help=e.target.open?[...new Set([...ui.help,k])]:ui.help.filter(x=>x!==k)},true);
addEventListener('hashchange',()=>{if(dlg.open)dlg.close();render();scrollTo(0,0)});

/* ========= 登入與啟動 ========= */
function authErr(e){return{'auth/invalid-email':'Email 格式不正確','auth/email-already-in-use':'這個 Email 已經註冊過，請直接登入','auth/weak-password':'密碼至少要 6 個字','auth/invalid-credential':'Email 或密碼不正確','auth/wrong-password':'Email 或密碼不正確','auth/user-not-found':'Email 或密碼不正確','auth/too-many-requests':'試太多次了，請稍後再試','auth/network-request-failed':'連線失敗，請檢查網路','auth/operation-not-allowed':'Firebase 還沒開啟 Email／密碼登入'}[e?.code]||'沒有成功，請再試一次'}
async function enter(){phase='load';render();
  try{const s=await getDoc(doc(db,'dgUsers',user.uid));if(!s.exists()){phase='open';return render()}
    sid=s.data().shop;listen(['shop','priv','products','costs','orders','ocosts']);watchInvites()}catch(e){console.error(e);phase='error';render()}}
render();
if(CUST){if(/^[a-z0-9]{8}$/.test(SID)){listen(['shop','products']);mine.forEach(watch)}else{phase='gone';render()}}
onAuthStateChanged(auth,u=>{user=u;if(CUST)return void(phase==='ready'&&!typing()&&render());if(u)enter();else{subs.forEach(f=>f());subs=[];invites=null;if(dlg.open)dlg.close();moved=false;phase='auth';render()}});

/* ========= 自動檢查新版 =========
   GitHub Pages 會讓瀏覽器暫存網頁約 10 分鐘。這裡直接問伺服器現在的版本：
   剛打開、還沒操作就自動換新；已經在操作就只在下方提示。網址維持原樣 */
{const mine=+new URL(import.meta.url).searchParams.get('v')||0;let last=0,touched=false;
const clean=()=>{const u=new URL(location.href);u.searchParams.delete('t');return u};
if(new URLSearchParams(location.search).has('t'))history.replaceState(null,'',clean());
for(const e of['pointerdown','keydown'])addEventListener(e,()=>touched=true,{once:true,capture:true});
const go=async n=>{const u=clean();u.hash='';let again=false;try{again=sessionStorage.getItem('dg-upd')===String(n);sessionStorage.setItem('dg-upd',n)}catch{}
  if(again){const x=clean();x.searchParams.set('t',Date.now());return location.replace(x)}
  try{await fetch(u,{cache:'reload'})}catch{}location.reload()};
const check=async()=>{if(!navigator.onLine||Date.now()-last<6e4||$('#upd'))return;last=Date.now();
  try{const t=await(await fetch(location.pathname+'?t='+last,{cache:'no-store'})).text(),n=+/app\.js\?v=(\d+)/.exec(t)?.[1]||0;
    if(!(n>mine)||$('#upd'))return;let tried=false;try{tried=sessionStorage.getItem('dg-upd')===String(n)}catch{tried=true}
    if(!touched&&!tried&&!dlg.open)return go(n);
    const b=document.createElement('button');b.id='upd';b.type='button';b.textContent='有新版本，按這裡更新';b.onclick=()=>go(n);document.body.append(b)}catch{}};
check();setInterval(check,18e5);document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()})}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)autoFx()});setInterval(autoFx,3e5);
