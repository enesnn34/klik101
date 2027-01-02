const http=require('http'),fs=require('fs');
const {WebSocketServer}=require('ws');
const PENALTY=+process.env.PENALTY||101, OPEN=101,B1=+process.env.BONUS1||141,B2=+process.env.BONUS2||165, PORT=process.env.PORT||3000;
const page=fs.readFileSync(__dirname+'/index.html');
const splash=fs.readFileSync(__dirname+'/splash.jpg');
const manifest=JSON.stringify({name:'101 Masası',short_name:'101',start_url:'/',display:'fullscreen',orientation:'landscape',background_color:'#06281a',theme_color:'#0b2447',icons:[{src:'/icon.svg',sizes:'any',type:'image/svg+xml',purpose:'any'}]});
const icon='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#0d4a28"/><rect x="26" y="16" width="48" height="68" rx="8" fill="#f3ead7"/><text x="50" y="60" font-size="30" font-weight="800" text-anchor="middle" fill="#c8372d" font-family="Arial">101</text></svg>';
const srv=http.createServer((q,r)=>{
  const u=q.url.split('?')[0];
  if(u==='/healthz'){r.writeHead(200,{'Content-Type':'text/plain','Access-Control-Allow-Origin':'*','Cache-Control':'no-store'});return r.end('ok')}
  if(u==='/splash.jpg'){r.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'public, max-age=86400'});return r.end(splash)}
  if(q.url==='/manifest.json'){r.writeHead(200,{'Content-Type':'application/manifest+json'});return r.end(manifest)}
  if(q.url==='/icon.svg'){r.writeHead(200,{'Content-Type':'image/svg+xml'});return r.end(icon)}
  r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(page)});
const chats=[];
const wss=new WebSocketServer({server:srv});
const P=new Map(), seats=[null,null,null,null];
const EXTRA=30000;let assist=true;
const turnMs=()=>assist?45000:90000;
let hist=[],pp=[0,0,0,0];
let dealNo=0;
const freshStats=()=>[0,1,2,3].map(()=>({wins:0,opens:0,pairOpens:0,bestOpen:0,bonus:0,pen:0,penPts:0,adds:0,okey:0,timeouts:0,special:0,noOpen:0}));
let stats=freshStats(),teamNames=['1. Takım','2. Takım'],gameT0=0,gameT1=0;
const clean=(x,n)=>String(x||'').replace(/[<>&"'`\\]/g,'').trim().slice(0,n);
const EMOJIS=['👏','❤️','😂','😭','👍','👎','😮','😡','🔥','🎉','🤔','😎'];
let G=null,total=[0,0],round=0,log=[],host=null,maxRounds=3,done=false;
const send=(p,m)=>p.ws&&p.ws.readyState===1&&p.ws.send(JSON.stringify(m));
const say=s=>{log.push(s);log=log.slice(-5)};
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}};
const name=i=>P.get(seats[i]).name;
const addp=(s,v)=>{pp[s]+=v;total[s%2]+=v};
const pen=(s,why)=>{stats[s].pen++;stats[s].penPts+=PENALTY;addp(s,PENALTY);say(`${name(s)} takımına +${PENALTY} ceza (${why})`)};
/* Perler: okeyin temsil ettiği değer per açılırken sabitlenir (G.wv) */
const kindOf=m=>{const nw=m.filter(t=>!isW(t));
  if(m.some(t=>isW(t)&&G.wv[t.id]!=null))return 'run';
  return (nw.length>1?nw.every(t=>t.n===nw[0].n):m.length<=4)?'set':'run'};
function assignRun(m){
  const wl=m.filter(t=>isW(t)&&G.wv[t.id]==null);if(!wl.length)return;
  const L=m.length,nw=m.filter(t=>!isW(t));
  let st=null;const k0=m.findIndex(t=>!isW(t));
  if(k0>=0){
    const s0=m[k0].n-k0;let ok=s0>=1&&s0+L-1<=13;
    if(ok)m.forEach((t,i)=>{if(!isW(t)&&t.n!==s0+i)ok=false;if(isW(t)&&G.wv[t.id]!=null&&G.wv[t.id]!==s0+i)ok=false});
    if(ok)st=s0}
  if(st!=null){m.forEach((t,i)=>{if(isW(t)&&G.wv[t.id]==null)G.wv[t.id]=st+i});return}
  const taken=new Set([...nw.map(t=>t.n),...m.filter(t=>isW(t)&&G.wv[t.id]!=null).map(t=>G.wv[t.id])]);
  const ns=nw.map(t=>t.n),mn=Math.min(...ns),mx=Math.max(...ns);let best=-1,bs=1;
  for(let a=Math.max(1,mx-L+1);a<=Math.min(mn,14-L);a++){const v=(2*a+L-1)*L/2;if(v>best){best=v;bs=a}}
  const free=[];for(let v=bs;v<bs+L;v++)if(!taken.has(v))free.push(v);
  wl.forEach((w,i)=>{G.wv[w.id]=free[i]})}
const swapSet=(t,m)=>{
  if(isW(t))return -1;const k=m.findIndex(isW);if(k<0)return -1;
  const nm=m.map((y,j)=>j===k?t:y);
  return gval(nm)&&nm.length===4&&!nm.some(isW)?k:-1}; // grup: 4 renk tamamlanınca
function place(t,m,swapOk){
  if(kindOf(m)==='set'){
    if(swapOk){const k=swapSet(t,m);if(k>=0)return{swap:k}}
    return gval([...m,t])>0?{add:1}:null}
  assignRun(m);
  const o=new Map();m.forEach(x=>o.set(isW(x)?G.wv[x.id]:x.n,x));
  const c=(m.find(x=>!isW(x))||{}).c,vals=[...o.keys()],lo=Math.min(...vals),hi=Math.max(...vals);
  if(isW(t)){if(m.length>=13)return null;if(hi<13)return{add:1,v:hi+1};if(lo>1)return{add:1,v:lo-1};return null}
  if(t.c!==c)return null;
  const cur=o.get(t.n);
  if(cur)return swapOk&&isW(cur)?{swap:m.indexOf(cur)}:null;   // okeyin durduğu yerin taşı: okey alınır
  if((t.n===hi+1&&t.n<=13)||(t.n===lo-1&&t.n>=1))return{add:1};
  return null}
const fits=(t,m)=>!!place(t,m,true);
const allMelds=()=>G.melds.flatMap((ms,s)=>ms.map((m,i)=>[s,i]));
const fixHost=()=>{const hs=seats.filter(x=>x&&!P.get(x).bot);
  if(!hs.length){seats.forEach((x,i)=>{if(x){P.delete(x);seats[i]=null}});host=null}else if(!hs.includes(host))host=hs[0]};
const BOTS=['RamBot','AkBot','DoğBot','EnBot'];
const isW=t=>!t.f&&t.c===G.ok.c&&t.n===G.ok.n;
const isGT=t=>!t.f&&!isW(t)&&t.c===G.ind.c&&t.n===G.ind.n&&t.id!==G.ind.id;
function gval(ts){
  const nw=ts.filter(t=>!isW(t)),L=ts.length; if(L<3||!nw.length)return 0;
  const ns=nw.map(t=>t.n),cs=new Set(nw.map(t=>t.c));
  if(ns.every(n=>n===ns[0])&&cs.size===nw.length&&L<=4)return ns[0]*L;
  if(cs.size===1&&new Set(ns).size===ns.length&&L<=13){
    const mn=Math.min(...ns),mx=Math.max(...ns);let b=0;
    for(let s=Math.max(1,mx-L+1);s<=Math.min(mn,14-L);s++)b=Math.max(b,(2*s+L-1)*L/2);
    return b;}
  return 0;
}
function start(){
  if(done){total=[0,0];round=0;done=false;hist=[]}
  pp=[0,0,0,0];
  let d=[],id=0;
  for(let k=0;k<2;k++)for(let c=0;c<4;c++)for(let n=1;n<=13;n++)d.push({id:id++,c,n});
  shuffle(d);const ind=d.pop(),ok={c:ind.c,n:ind.n%13+1};
  d.push({id:id++,c:ok.c,n:ok.n,f:1},{id:id++,c:ok.c,n:ok.n,f:1});shuffle(d);
  P.forEach(q=>{q.idleMs=0});
  const first=round++%4;if(round===1){gameT0=Date.now();gameT1=0;stats=freshStats()}
  const hands=[0,1,2,3].map(i=>d.splice(0,i===first?22:21));
  G={hands,deck:d,ind,ok,turn:first,phase:'discard',piles:[[],[],[],[]],melds:[[],[],[],[]],pairs:[[],[],[],[]],cift:[0,0,0,0],openSum:[0,0,0,0],openP:[0,0,0,0],opened:[0,0,0,0],over:false,winner:-1,deadline:Date.now()+turnMs(),lastDraw:-1,pend:null,wv:{},cg:[0,0,0,0],tk:[[],[],[],[]],did:++dealNo,padd:[0,0,0,0],acnt:[{},{},{},{}],need:[OPEN,OPEN],needP:[5,5],botAt:Date.now()+1500};
  say(`El ${round} başladı. İlk oyuncu: ${name(first)}`);
}
function endRound(w,okeyFin){
  G.over=true;G.winner=w;
  if(w>=0){stats[w].wins++;if(G.cift[w]||okeyFin)stats[w].special++}
  for(let i=0;i<4;i++)if(!G.opened[i])stats[i].noOpen++;
  const bs=i=>G.hands[i].reduce((a,t)=>a+t.n,0),cap=i=>!!(G.opened[i]&&G.cift[i]&&bs(i)>99);
  const pts=(i,m=1)=>!G.opened[i]?(G.cg[i]?404:202)*m:cap(i)?101:bs(i)*(G.cift[i]?2:1)*m;
  if(w<0){for(let i=0;i<4;i++)addp(i,pts(i));say('Deste bitti, el sona erdi.')}
  else{
    const opp=1-w%2,mult=(G.cift[w]||okeyFin)?2:1,none=!G.opened.some((o,i)=>o&&i!==w);
    addp(w,-101);
    if(none){addp(opp,400);addp(opp+2,400);say(`${name(w)} kimse açmadan bitirdi: rakibe +800, kendine -101`)}
    else{addp(opp,pts(opp,mult));addp(opp+2,pts(opp+2,mult));say(`${name(w)} bitirdi (-101)${mult>1?', rakip eli x2 ('+(G.cift[w]?'çift':'okey')+')':''}`)}
  }
  hist.push({r:round,p:[...pp]});
  if(round>=maxRounds){done=true;gameT1=Date.now();say('Oyun bitti.')}
}
function discard(me,id){
  const h=G.hands[me],i=h.findIndex(t=>t.id===id);if(i<0)return;
  const t=h.splice(i,1)[0];
  if(!h.length)return endRound(me,isW(t));
  if(isW(t))pen(me,'okey attı');
  else if(allMelds().some(([a,b])=>fits(t,G.melds[a][b])))pen(me,'işlek taş attı');
  G.piles[me].push(t);
  if(!G.deck.length)return endRound(-1);
  G.turn=(me+1)%4;G.phase='draw';G.padd=[0,0,0,0];G.acnt=[{},{},{},{}];G.deadline=Date.now()+turnMs();G.botAt=Date.now()+1500;
}
function autoPlay(){
  const me=G.turn,h=G.hands[me];
  say(`${name(me)} süresinde taş atmadı, otomatik taş atıldı`);stats[me].timeouts++;
  {const hp=P.get(seats[me]);if(hp&&!hp.bot)hp.idleMs=(hp.idleMs||0)+turnMs()}
  if(G.pend&&G.pend.seat===me){const i=h.findIndex(t=>t.id===G.pend.id);if(i>=0){G.piles[G.pend.from].push(h.splice(i,1)[0]);G.phase='draw'}G.pend=null}
  if(G.phase==='draw'){const t=G.deck.pop();h.push(t);G.lastDraw=t.id;G.phase='discard'}
  let t=h.find(x=>x.id===G.lastDraw);
  if(!t||isW(t))t=h.filter(x=>!isW(x)).sort((a,b)=>b.n-a.n)[0]||h[0];
  discard(me,t.id);
}
/* Bot zekası: olası tüm perlerden en yüksek toplamı veren dağılımı bitmask DP ile bulur */
function cands(h){
  const R=[],W=[];h.forEach((t,i)=>(isW(t)?W:R).push(i));
  const out=[],seen=new Set(),W2=W.slice(0,2);
  const push=idx=>{const v=gval(idx.map(i=>h[i]));if(!v)return;let m=0;idx.forEach(i=>m|=1<<i);if(seen.has(m))return;seen.add(m);out.push({m,v,idx})};
  for(let n=1;n<=13;n++){
    const byc=[0,1,2,3].map(c=>R.filter(i=>h[i].c===c&&h[i].n===n));
    for(let mask=1;mask<16;mask++){
      const cs=[0,1,2,3].filter(c=>mask>>c&1);if(cs.length<2||cs.some(c=>!byc[c].length))continue;
      for(const pk of [0,1]){const idx=cs.map(c=>byc[c][pk?byc[c].length-1:0]);if(cs.length>=3)push(idx);else W2.forEach(w=>push([...idx,w]))}
    }
  }
  for(let c=0;c<4;c++){
    const by=[];for(let n=1;n<=13;n++)by[n]=R.filter(i=>h[i].c===c&&h[i].n===n);
    for(let s=1;s<=13;s++)for(let e=s+1;e<=13;e++){
      const miss=[];for(let n=s;n<=e;n++)if(!by[n].length)miss.push(n);
      if(miss.length>1)break;
      if(miss.length===1&&(miss[0]===s||miss[0]===e))continue;
      for(const pk of [0,1]){
        const idx=[];for(let n=s;n<=e;n++)if(by[n].length)idx.push(by[n][pk?by[n].length-1:0]);
        if(!miss.length&&e-s>=2)push(idx);else W2.forEach(w=>push([...idx,w]));
      }
    }
  }
  return out}
function bestPart(h){
  const n=h.length,cs=cands(h),by=Array.from({length:n},()=>[]);
  cs.forEach(c=>by[31-Math.clz32(c.m&-c.m)].push(c));
  const full=(1<<n)-1,memo=new Map();
  const f=m=>{
    if(m===full)return{v:0,pick:null,next:m};
    if(memo.has(m))return memo.get(m);
    let i=0;while(m>>i&1)i++;
    let b={v:f(m|1<<i).v,pick:null,next:m|1<<i};
    for(const c of by[i]){if(c.m&m)continue;const r=f(m|c.m);if(r.v+c.v>b.v)b={v:r.v+c.v,pick:c,next:m|c.m}}
    memo.set(m,b);return b};
  const sum=f(0).v,groups=[];let m=0;
  while(m!==full){const b=f(m);if(b.pick)groups.push(b.pick.idx.map(i=>h[i]));m=b.next}
  return{groups,sum}}
function botFill(groups,h){
  const u=new Set(groups.flat());
  h.filter(t=>isW(t)&&!u.has(t)).forEach(w=>{let b=-1,bg=0;groups.forEach((g,i)=>{const d=gval([...g,w])-gval(g);if(d>bg){bg=d;b=i}});if(b>=0)groups[b].push(w)});
  return groups}
function botPairs(h){
  const m={};h.filter(t=>!isW(t)&&!isGT(t)).forEach(t=>(m[t.c+'-'+t.n]=m[t.c+'-'+t.n]||[]).push(t));
  const prs=[],left=[];
  Object.values(m).forEach(a=>{for(let i=0;i+1<a.length;i+=2)prs.push([a[i],a[i+1]]);if(a.length%2)left.push(a[a.length-1])});
  left.sort((a,b)=>b.n-a.n);
  h.filter(t=>isW(t)||isGT(t)).forEach(w=>{const x=left.shift();if(x)prs.push([w,x])});
  return prs}
const link=(a,b)=>{if(isW(a)||isW(b))return 0;if(a.n===b.n)return a.c===b.c?2:3;if(a.c===b.c){const d=Math.abs(a.n-b.n);return d===1?4:d===2?2:0}return 0};
function handScore(hh){let s=bestPart(hh).sum;for(let i=0;i<hh.length;i++)for(let j=i+1;j<hh.length;j++)s+=link(hh[i],hh[j]);return s}
function botPick(h){
  const c=h.filter(t=>!isW(t));if(!c.length)return h[0].id;
  const safe=c.filter(t=>!allMelds().some(([a,b])=>fits(t,G.melds[a][b]))),pool=safe.length?safe:c;
  const conn=t=>h.reduce((s,x)=>s+(x===t?0:link(t,x)),0);
  const cand=[...pool].sort((a,b)=>conn(a)-conn(b)||a.n-b.n).slice(0,8);
  const sc=cand.map(t=>[t,handScore(h.filter(x=>x!==t))]),top=Math.max(...sc.map(x=>x[1]));
  /* eli en az bozan taşlar arasında (en iyiye 3 puan yakın) küçük (<=5) olanı seç: büyük taş atınca rakip alıp açarsa ceza yenir */
  const near=sc.filter(x=>x[1]>=top-3).map(x=>x[0]),small=near.filter(t=>t.n<=5);
  if(small.length)return small.sort((a,b)=>a.n-b.n)[0].id;
  return sc.sort((a,b)=>b[1]-a[1]||a[0].n-b[0].n)[0][0].id}
function botOpenAdd(me){
  let h=G.hands[me];const mustUse=()=>G.pend&&G.pend.seat===me?G.pend.id:null;
  if(!G.opened[me]){
    const gs=botFill(bestPart(h).groups,h).filter(g=>gval(g)>0),v0=gs.reduce((a,g)=>a+gval(g),0);let did=false;
    let usd=gs.flat();
    if(gs.length&&(v0>=G.need[me%2]||usd.length===h.length-1)){
      if(usd.length>=h.length){const g=gs.find(g=>g.length>3);if(g){g.pop();usd=gs.flat()}else usd=null}
      if(usd&&(mustUse()===null||usd.some(t=>t.id===mustUse()))){
        const ids=usd.map(t=>t.id),v=gs.reduce((a,g)=>a+gval(g),0);
        G.hands[me]=h.filter(t=>!ids.includes(t.id));
        G.melds[me].push(...gs);gs.forEach(g=>{if(kindOf(g)==='run')assignRun(g)});G.opened[me]=1;G.openSum[me]=v;G.need[1-me%2]=Math.max(G.need[1-me%2],v+1);bump();
        say(`${name(me)} elini açtı (${v})`);stats[me].opens++;stats[me].bestOpen=Math.max(stats[me].bestOpen,v);const bn=v>=B2?2:v>=B1?1:0;if(bn){stats[me].bonus+=bn;addp(me,-101*bn);say(`${name(me)} ${bn} ödül aldı (-${101*bn})`)}
        used(me,ids);did=true}
    }
    if(!did){
      const ps=botPairs(h);
      if(ps.length>=G.needP[me%2]&&ps.length*2<h.length&&(mustUse()===null||ps.flat().some(t=>t.id===mustUse()))){
        const ids=ps.flat().map(t=>t.id);
        G.hands[me]=h.filter(t=>!ids.includes(t.id));G.pairs[me].push(...ps);G.cift[me]=1;G.opened[me]=1;G.openP[me]=ps.length;
        G.needP[1-me%2]=Math.max(G.needP[1-me%2],ps.length+1);bump();say(`${name(me)} çiftten elini açtı (${ps.length} çift)`);
        stats[me].opens++;stats[me].pairOpens++;const bn=ps.length>=9?2:ps.length>=7?1:0;if(bn){stats[me].bonus+=bn;addp(me,-101*bn);say(`${name(me)} ${bn} ödül aldı (-${101*bn})`)}
        used(me,ids)}
    }
    h=G.hands[me]}
  if(G.opened[me])for(const t of [...h]){if(h.length<2)break;tryAdd(me,t,allMelds(),false)}
}
function botWants(me,top){
  const h=G.hands[me];
  if(G.opened[me])return h.length>1&&allMelds().some(([a,b])=>place(top,G.melds[a][b],false));
  const hy=[...h,top],part=bestPart(hy);
  return part.sum>=G.need[me%2]&&botFill(part.groups,hy).flat().includes(top)}
function botMove(){
  const me=G.turn;
  if(G.phase==='draw'){
    const prev=(me+3)%4,pl=G.piles[prev],top=pl[pl.length-1];
    if(top&&botWants(me,top)){pl.pop();G.hands[me].push(top);G.lastDraw=top.id;G.phase='discard';
      G.pend={seat:me,id:top.id,from:prev,pen:top.n>5&&!isW(top)&&!G.opened[me]};say(`${name(me)} yerden taş aldı`)}
    else{const t=G.deck.pop();G.hands[me].push(t);G.lastDraw=t.id;G.phase='discard'}
  }
  botOpenAdd(me);
  if(G.pend&&G.pend.seat===me){
    const h=G.hands[me],i=h.findIndex(t=>t.id===G.pend.id);
    if(i>=0){G.piles[G.pend.from].push(h.splice(i,1)[0]);G.pend=null;const t=G.deck.pop();h.push(t);G.lastDraw=t.id;botOpenAdd(me)}else G.pend=null}
  discard(me,botPick(G.hands[me]));
}
const AFK=135000,banned=new Map();
function toBot(s,reclaimable=true){
  const id=seats[s],p=id&&P.get(id);if(!p||p.bot)return;
  const bid='bot'+s;P.set(bid,{id:bid,name:BOTS[s],seat:s,bot:true,voice:false,for:reclaimable?id:null});
  seats[s]=bid;p.seat=-1;
  if(p.voice){p.voice=false;P.forEach(q=>send(q,{t:'vl',id:p.id}))}p.mic=false;p.snd=false;
  say(`${p.name} oyundan düştü, yerine ${BOTS[s]} geçti`);
  if(!p.ws)P.delete(id);
  if(G&&!G.over&&G.turn===s)G.botAt=Date.now()+1200}
function reclaim(p){
  const b=[...P.values()].find(x=>x.bot&&x.for===p.id);if(!b||p.seat>=0)return false;
  seats[b.seat]=p.id;p.seat=b.seat;P.delete(b.id);p.idleMs=0;p.offAt=0;if(!host)host=p.id;
  if(G&&!G.over&&G.turn===p.seat)G.deadline=Date.now()+turnMs();
  say(`${p.name} masaya geri döndü`);return true}
function sweep(){
  const now=Date.now();let ch=false;
  for(let s=0;s<4;s++){
    const id=seats[s],p=id&&P.get(id);if(!p||p.bot)continue;
    const off=!p.ws&&p.offAt&&now-p.offAt>=AFK,idle=(p.idleMs||0)>=AFK;
    if(G&&!G.over){if(off||idle){toBot(s);ch=true}}
    else if(off){seats[s]=null;P.delete(id);ch=true}
  }
  if(ch){fixHost();push()}}
setInterval(()=>{
  sweep();
  if(!G||G.over)return;
  if(P.get(seats[G.turn]).bot&&Date.now()>=G.botAt){botMove();push();return}
  if(Date.now()>=G.deadline){autoPlay();push()}
},1000);
const bump=()=>{const n=Date.now();G.deadline=Math.min(Math.max(G.deadline,n)+EXTRA,n+turnMs()*2)};
function tryAdd(me,t,tg,swap){
  const h=G.hands[me];
  for(const [a,b] of tg){
    const ml=G.melds[a]&&G.melds[a][b];if(!ml)continue;
    const key=a+','+b;if(G.cift[me]&&(G.acnt[me][key]||0)>=2)continue;
    const pl=place(t,ml,swap);if(!pl)continue;
    if(pl.swap!=null){
      const w=ml[pl.swap];ml[pl.swap]=t;h[h.indexOf(t)]=w;delete G.wv[w.id];
      if(a%2!==me%2)pen(a,'okeyi perden alındı');else say(`${name(me)} eşinin perindeki okeyi aldı`);
      G.acnt[me][key]=(G.acnt[me][key]||0)+1;stats[me].adds++;if(isW(w))stats[me].okey++;used(me,[t.id]);bump();return true}
    if(h.length<=1)continue;
    if(pl.v!=null)G.wv[t.id]=pl.v;
    ml.push(h.splice(h.indexOf(t),1)[0]);G.acnt[me][key]=(G.acnt[me][key]||0)+1;stats[me].adds++;used(me,[t.id]);bump();return true}
  return false}
function used(me,ids){
  if(G.pend&&G.pend.seat===me&&ids.includes(G.pend.id)){if(G.pend.pen)pen(G.pend.from,`5'ten büyük taş alınıp kullanıldı`);G.pend=null}
  G.tk[me]=G.tk[me].filter(e=>{if(!ids.includes(e.id))return true;if(e.pen)pen(e.from,`5'ten büyük taş alınıp kullanıldı`);return false})}
function describe(m){
  if(kindOf(m)==='set'){
    const nw=m.filter(t=>!isW(t)),miss=[0,1,2,3].filter(c=>!nw.some(t=>t.c===c));let mi=0;
    return {k:'set',t:m,pos:m.map(t=>isW(t)?miss[mi++]:t.c)}}
  assignRun(m);
  return {k:'run',t:m,pos:m.map(t=>isW(t)?G.wv[t.id]:t.n)}}
function act(p,m){
  const me=p.seat;
  if(me>=0)p.idleMs=0;
  if(m.t==='reclaim'){reclaim(p);return}
  if(m.t==='team'){
    const i=m.i===1?1:0;
    if(p.id!==host&&!(me>=0&&me%2===i))return err(p,'Takım adını yalnızca o takımın oyuncuları ya da kurucu değiştirebilir');
    teamNames[i]=clean(m.name,14)||(i?'2. Takım':'1. Takım');return}
  if(m.t==='emoji'){
    const now=Date.now();if(!EMOJIS.includes(m.e)||now-(p.lastEmo||0)<900)return;p.lastEmo=now;
    P.forEach(q=>send(q,{t:'emoji',id:p.id,name:p.name,seat:p.seat,e:m.e}));return}
  if(m.t==='kick'){
    if(p.id!==host)return err(p,'Oyuncu atma yetkisi yalnızca masayı kuranda');
    const q=P.get(m.id);if(!q||q.bot||q.id===p.id)return;
    banned.set(q.id,Date.now()+300000);
    if(q.seat>=0){if(G&&!G.over)toBot(q.seat,false);else{seats[q.seat]=null;q.seat=-1}}
    if(q.ws){send(q,{t:'kicked'});try{q.ws.close()}catch(e){}}
    P.delete(q.id);say(`${q.name} masadan atıldı`);fixHost();return}
  if(m.t==='sit'){
    if((banned.get(p.id)||0)>Date.now())return err(p,'Masadan atıldığın için bir süre oturamazsın');
    if(G&&!G.over)return;
    const s=+m.seat;if(!(s>=0&&s<4)||seats[s])return;
    if(me>=0)seats[me]=null;seats[s]=p.id;p.seat=s;if(!host)host=p.id;return;
  }
  if(m.t==='stand'){if(G&&!G.over)return;if(me>=0)seats[me]=null;p.seat=-1;fixHost();return}
  if(m.t==='start'){if(p.id!==host)return err(p,'Oyunu yalnızca masayı kuran başlatabilir');if(me>=0&&(!G||G.over)&&seats.every(Boolean))start();return}
  if(m.t==='assist'){if(p.id===host)assist=!!m.on;return}
  if(m.t==='bot'){if(me>=0&&(!G||G.over)){const q=+m.seat;if(q>=0&&q<4&&!seats[q]){P.set('bot'+q,{id:'bot'+q,name:BOTS[q],seat:q,bot:true,voice:false});seats[q]='bot'+q}}return}
  if(m.t==='unbot'){if(me>=0&&(!G||G.over)){const q=+m.seat;if(seats[q]&&P.get(seats[q]).bot){P.delete(seats[q]);seats[q]=null}}return}
  if(m.t==='reset'){G=null;total=[0,0];round=0;hist=[];done=false;pp=[0,0,0,0];log=[];stats=freshStats();teamNames=['1. Takım','2. Takım'];gameT0=0;gameT1=0;seats.fill(null);
    [...P.keys()].forEach(k=>{const q=P.get(k);if(q.bot||!q.ws)P.delete(k);else q.seat=-1});host=null;return}
  if(m.t==='rounds'){if(p.id===host&&(!G||G.over)&&m.n>=1&&m.n<=7)maxRounds=m.n|0;return}
  if(!G||G.over||me<0||G.turn!==me)return;
  const h=G.hands[me];
  if(m.t==='draw'&&G.phase==='draw'&&G.deck.length){
    {const t0=G.deck.pop();h.push(t0);G.lastDraw=t0.id}G.phase='discard';
  }else if(m.t==='take'&&G.phase==='draw'){
    const prev=(me+3)%4,pile=G.piles[prev];if(!pile.length)return;
    const t=pile.pop();h.push(t);G.lastDraw=t.id;G.phase='discard';
    const pn=t.n>5&&!isW(t)&&!G.opened[me];
    if(G.cg[me])G.tk[me].push({id:t.id,from:prev,pen:pn});   /* çifte gidiyorum dedi: taşı kullanma zorunluluğu yok */
    else G.pend={seat:me,id:t.id,from:prev,pen:pn};
    say(`${name(me)} yerden taş aldı`);
  }else if(m.t==='open'&&G.phase==='discard'){
    if(!Array.isArray(m.groups)||!m.groups.length)return;
    const ids=m.groups.flat();
    if(new Set(ids).size!==ids.length)return err(p,'Geçersiz seçim');
    const gs=m.groups.map(g=>g.map(i=>h.find(t=>t.id===i)));
    if(gs.some(g=>g.some(t=>!t)))return err(p,'Geçersiz taş');
    let bonus=0,osum=0;
    if(m.pairs){
      if(G.opened[me]&&!G.cift[me]){
        if(!G.cift.some(Boolean))return err(p,'Çift işlemek için önce biri çiftten açmalı');
        if(G.padd[me]+gs.length>3)return err(p,'Bir turda en fazla 3 çift işleyebilirsin');
      }
      if(!G.opened[me]&&h.length-ids.length!==1&&gs.length<G.needP[me%2])return err(p,`Çift açmak için en az ${G.needP[me%2]} çift gerekir`);
      if(gs.some(g=>g.length!==2||!(isW(g[0])||isW(g[1])||isGT(g[0])||isGT(g[1])||(g[0].c===g[1].c&&g[0].n===g[1].n))))return err(p,'Geçersiz çift');
    }else{
      if(G.cift[me])return err(p,'Çiftten açtın, per açamazsın');
      const vals=gs.map(gval);
      if(vals.some(v=>!v))return err(p,'Geçersiz per');
      const sum=vals.reduce((a,b)=>a+b);osum=sum;
      if(!G.opened[me]&&h.length-ids.length!==1&&sum<G.need[me%2])return err(p,`Takımın için açılış en az ${G.need[me%2]} olmalı`);
      if(!G.opened[me])bonus=sum>=B2?2:sum>=B1?1:0;
    }
    if(G.pend&&G.pend.seat===me&&!ids.includes(G.pend.id))return err(p,'Yerden aldığın taşı açtığın perlerde kullanmalısın (olmuyorsa taşı geri bırak)');
    if(h.length-ids.length<1)return err(p,'Son taşı atmak için elde taş kalmalı');
    G.hands[me]=h.filter(t=>!ids.includes(t.id));
    const first=!G.opened[me];
    if(first){const o=1-me%2;if(m.pairs)G.needP[o]=Math.max(G.needP[o],gs.length+1);else G.need[o]=Math.max(G.need[o],osum+1)}
    if(m.pairs){G.pairs[me].push(...gs);if(G.opened[me])G.padd[me]+=gs.length;else G.cift[me]=1;if(first)bonus=gs.length>=9?2:gs.length>=7?1:0}else{G.melds[me].push(...gs);gs.forEach(g=>{if(kindOf(g)==='run')assignRun(g)})}
    G.opened[me]=1;if(first&&!m.pairs)G.openSum[me]=osum;if(first&&m.pairs)G.openP[me]=gs.length;bump();say(first?`${name(me)} ${m.pairs?'çiftten ':''}elini açtı (${m.pairs?gs.length+' çift':osum})`:`${name(me)} ${gs.length} çift işledi`);
    if(first){const sx=stats[me];sx.opens++;if(m.pairs)sx.pairOpens++;else sx.bestOpen=Math.max(sx.bestOpen,osum);sx.bonus+=bonus}
    if(first&&bonus){addp(me,-101*bonus);say(`${name(me)} ${bonus} ödül aldı (-${101*bonus})`)}
    used(me,ids);
  }else if(m.t==='add'&&G.phase==='discard'){
    if(!G.opened[me])return err(p,'Önce açmalısın');
    const t=h.find(x=>x.id===m.id);if(!t)return err(p,'Geçersiz taş');
    if(!tryAdd(me,t,Array.isArray(m.to)?[m.to]:allMelds(),true))return err(p,G.cift[me]?'Bu taş işlemiyor (çift açan bir pere bir turda en fazla 2 taş işleyebilir)':'Bu taş işlemiyor');
  }else if(m.t==='autoadd'&&G.phase==='discard'){
    if(!G.opened[me])return err(p,'Önce açmalısın');
    let n=0,again=true;
    while(again){again=false;for(const t of [...h]){if(tryAdd(me,t,allMelds(),false)){n++;again=true;break}}}
    if(!n)return err(p,'İşlenecek taş yok');
    say(`${name(me)} ${n} taşı otomatik işledi`);
  }else if(m.t==='discard'&&G.phase==='discard'){
    if(G.pend&&G.pend.seat===me)return err(p,'Yerden aldığın taşla elini aç ya da taşı işle; olmuyorsa taşı geri bırak');
    if(h.length===1)return err(p,'Eli bitirmek için son taşı göstergenin üzerine bırak');
    discard(me,m.id);
  }else if(m.t==='finish'&&G.phase==='discard'){
    if(G.pend&&G.pend.seat===me)return err(p,'Yerden aldığın taşı kullanmadan bitiremezsin');
    if(h.length!==1||h[0].id!==m.id)return err(p,'Bitirmek için elinde tek taş kalmalı');
    discard(me,m.id);
  }else if(m.t==='pswap'&&G.phase==='discard'){
    const [a,b]=Array.isArray(m.to)?m.to:[-1,-1],pr=G.pairs[a]&&G.pairs[a][b],t=h.find(x=>x.id===m.id);
    if(!pr||!t||a===me)return err(p,'Bu taşla göstergeyi alamazsın');
    const k=pr.findIndex(x=>isW(x)||isGT(x)),o=pr[1-k];
    if(k<0||isW(o)||isGT(o)||isW(t)||isGT(t)||o.c!==t.c||o.n!==t.n)return err(p,'Okeyi ya da göstergeyi almak için çiftteki taşın aynısı elinde olmalı');
    const got=pr[k];pr[k]=t;h[h.indexOf(t)]=got;stats[me].adds++;if(isW(got))stats[me].okey++;
    if(isW(got)){if(a%2!==me%2)pen(a,'okeyi çiftten alındı');else say(`${name(me)} eşinin çiftindeki okeyi aldı`)}
    else say(`${name(me)} göstergeyi aldı (ceza yok)`);
    used(me,[t.id]);bump();
  }else if(m.t==='cgit'&&G.phase==='discard'){
    if(G.opened[me])return err(p,'Elini açtıktan sonra çifte gidiyorum denmez');
    if(G.cg[me])return;
    if(!(G.pend&&G.pend.seat===me))return err(p,'Çifte gidiyorum demek için önce yerden taş almalısın');
    G.tk[me].push({id:G.pend.id,from:G.pend.from,pen:G.pend.pen});G.pend=null;G.cg[me]=1;
    say(`${name(me)} çifte gidiyor`);
  }else if(m.t==='giveback'&&G.phase==='discard'&&G.pend&&G.pend.seat===me){
    const i=h.findIndex(t=>t.id===G.pend.id);if(i<0)return;
    G.piles[G.pend.from].push(h.splice(i,1)[0]);G.pend=null;G.phase='draw';say(`${name(me)} taşı geri bıraktı`);
  }
}
const err=(p,msg)=>send(p,{t:'err',msg});
function view(p){
  return {t:'state',id:p.id,seat:p.seat,max:maxRounds,assist,left:G?Math.max(0,Math.round((G.deadline-Date.now())/1000)):0,host:host&&P.get(host).name,isHost:p.id===host,done,seats:seats.map(i=>i&&P.get(i).name),total,round,log,hist,cur:pp,teams:teamNames,stats,gid:gameT0,elapsed:gameT0?Math.round(((gameT1||Date.now())-gameT0)/1000):0,canReclaim:p.seat<0&&[...P.values()].some(x=>x.bot&&x.for===p.id),people:[...P.values()].filter(q=>!q.bot).map(q=>({id:q.id,name:q.name,seat:q.seat,on:!!q.ws,voice:!!q.voice,mic:!!q.mic,snd:!!q.snd})),need:G?G.need:[OPEN,OPEN],needP:G?G.needP:[5,5],bots:seats.map(i=>!!(i&&P.get(i).bot)),pen:PENALTY,
    G:G&&{n:G.hands.map(h=>h.length),hand:p.seat>=0?G.hands[p.seat]:null,ind:G.ind,ok:G.ok,turn:G.turn,phase:G.phase,
      deck:G.deck.length,top:G.piles.map(a=>a[a.length-1]||null),piles:G.piles.map(a=>a.slice(-6)),melds:G.melds.map(ms=>ms.map(describe)),pend:G.pend?{seat:G.pend.seat,id:G.pend.id}:null,pairs:G.pairs,sum:G.openSum,openP:G.openP,cift:G.cift,cg:G.cg,did:G.did,opened:G.opened,over:G.over,winner:G.winner}};
}
const push=()=>P.forEach(p=>send(p,view(p)));
wss.on('connection',ws=>{
  let p;
  ws.on('message',raw=>{
    let m;try{m=JSON.parse(raw)}catch{return}
    if(m.t==='join'){
      const id=String(m.id||'').slice(0,40)||Math.random().toString(36).slice(2);
      p=P.get(id)||{id,seat:-1,voice:false};
      p.name=String(m.name||'Misafir').replace(/[<>&"'`\\]/g,'').trim().slice(0,16)||'Misafir';
      if(p.ws&&p.ws!==ws)try{p.ws.close()}catch{}
      if(p.voice){p.voice=false;p.mic=false;p.snd=false;P.forEach(q=>send(q,{t:'vl',id}))}
      p.ws=ws;p.offAt=0;p.idleMs=0;P.set(id,p);reclaim(p);send(p,{t:'hello',id});send(p,{t:'chats',list:chats});return push();
    }
    if(!p)return;
    if(m.t==='chat'){const text=String(m.text||'').slice(0,200);if(text){const c={from:p.name,text,sp:p.seat<0};chats.push(c);if(chats.length>60)chats.shift();P.forEach(q=>send(q,{t:'chat',...c}))}return}
    if(m.t==='voice'){
      if(m.on){send(p,{t:'vp',peers:[...P.values()].filter(q=>q.voice&&q!==p&&q.ws).map(q=>q.id)});p.voice=true}
      else{p.voice=false;p.mic=false;p.snd=false;P.forEach(q=>send(q,{t:'vl',id:p.id}))}
      return push();
    }
    if(m.t==='vstate'){p.mic=!!m.mic;p.snd=!!m.snd;return push()}
    if(m.t==='sig'){const q=P.get(m.to);if(q)send(q,{t:'sig',from:p.id,data:m.data});return}
    act(p,m);push();
  });
  ws.on('close',()=>{
    if(!p||p.ws!==ws)return;
    p.ws=null;p.offAt=Date.now();
    if(p.voice){p.voice=false;p.mic=false;p.snd=false;P.forEach(q=>send(q,{t:'vl',id:p.id}))}
    if(p.seat<0)P.delete(p.id);
    push();
  });
});
srv.listen(PORT,()=>console.log('101 oyunu hazır: port '+PORT));

if(process.env.TEST)module.exports={get G(){return G},get total(){return total},act,botMove,autoPlay,start,seats,P,push,endRound,describe,sweep,toBot,reclaim,banned,get stats(){return stats},get teams(){return teamNames},get host(){return host},set host(v){host=v}};
