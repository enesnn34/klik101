const http=require('http'),fs=require('fs');
const {WebSocketServer}=require('ws');
const PENALTY=+process.env.PENALTY||101, OPEN=101,B1=+process.env.BONUS1||141,B2=+process.env.BONUS2||165, PORT=process.env.PORT||3000;
const page=fs.readFileSync(__dirname+'/index.html');
const manifest=JSON.stringify({name:'101 Masası',short_name:'101',start_url:'/',display:'fullscreen',orientation:'landscape',background_color:'#06281a',theme_color:'#0b2447',icons:[{src:'/icon.svg',sizes:'any',type:'image/svg+xml',purpose:'any'}]});
const icon='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#0d4a28"/><rect x="26" y="16" width="48" height="68" rx="8" fill="#f3ead7"/><text x="50" y="60" font-size="30" font-weight="800" text-anchor="middle" fill="#c8372d" font-family="Arial">101</text></svg>';
const srv=http.createServer((q,r)=>{
  if(q.url==='/manifest.json'){r.writeHead(200,{'Content-Type':'application/manifest+json'});return r.end(manifest)}
  if(q.url==='/icon.svg'){r.writeHead(200,{'Content-Type':'image/svg+xml'});return r.end(icon)}
  r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(page)});
const chats=[];
const wss=new WebSocketServer({server:srv});
const P=new Map(), seats=[null,null,null,null];
const TURN=30000,EXTRA=30000;let assist=true;
let hist=[],pp=[0,0,0,0];
let G=null,total=[0,0],round=0,log=[],host=null,maxRounds=3,done=false;
const send=(p,m)=>p.ws&&p.ws.readyState===1&&p.ws.send(JSON.stringify(m));
const say=s=>{log.push(s);log=log.slice(-5)};
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}};
const name=i=>P.get(seats[i]).name;
const addp=(s,v)=>{pp[s]+=v;total[s%2]+=v};
const pen=(s,why)=>{addp(s,PENALTY);say(`${name(s)} takımına +${PENALTY} ceza (${why})`)};
const swapAt=(t,m)=>{
  if(isW(t))return -1;
  const k=m.findIndex(isW);if(k<0)return -1;
  const nm=m.map((y,j)=>j===k?t:y),nw=m.filter(x=>!isW(x));
  if(!gval(nm))return -1;
  if(nw.every(x=>x.n===nw[0].n))return nm.length===4&&!nm.some(isW)?k:-1; // grup: 4 renk tamamlanınca
  const ns=nw.map(x=>x.n);return t.n>Math.min(...ns)&&t.n<Math.max(...ns)?k:-1; // seri: yalnızca ara taş
};
const fits=(t,m)=>gval([...m,t])>0||swapAt(t,m)>=0;
const allMelds=()=>G.melds.flatMap((ms,s)=>ms.map((m,i)=>[s,i]));
const fixHost=()=>{const hs=seats.filter(x=>x&&!P.get(x).bot);
  if(!hs.length){seats.forEach((x,i)=>{if(x){P.delete(x);seats[i]=null}});host=null}else if(!hs.includes(host))host=hs[0]};
const BOTS=['Bot Ali','Bot Ayşe','Bot Veli','Bot Can'];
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
  const first=round++%4;
  const hands=[0,1,2,3].map(i=>d.splice(0,i===first?22:21));
  G={hands,deck:d,ind,ok,turn:first,phase:'discard',piles:[[],[],[],[]],melds:[[],[],[],[]],pairs:[[],[],[],[]],cift:[0,0,0,0],openSum:[0,0,0,0],opened:[0,0,0,0],over:false,winner:-1,deadline:Date.now()+TURN,lastDraw:-1,pend:null,need:[OPEN,OPEN],needP:[5,5],botAt:Date.now()+1500};
  say(`El ${round} başladı. İlk oyuncu: ${name(first)}`);
}
function endRound(w,okeyFin){
  G.over=true;G.winner=w;
  const pts=i=>G.opened[i]?G.hands[i].reduce((a,t)=>a+t.n,0):202;
  if(w<0){for(let i=0;i<4;i++)addp(i,pts(i));say('Deste bitti, el sona erdi.')}
  else{
    const opp=1-w%2,mult=(G.cift[w]||okeyFin)?2:1,none=!G.opened.some((o,i)=>o&&i!==w);
    addp(w,-101);
    if(none){addp(opp,400);addp(opp+2,400);say(`${name(w)} kimse açmadan bitirdi: rakibe +800, kendine -101`)}
    else{addp(opp,pts(opp)*mult);addp(opp+2,pts(opp+2)*mult);say(`${name(w)} bitirdi (-101)${mult>1?', rakip eli x2 ('+(G.cift[w]?'çift':'okey')+')':''}`)}
  }
  hist.push({r:round,p:[...pp]});
  if(round>=maxRounds){done=true;say('Oyun bitti.')}
}
function discard(me,id){
  const h=G.hands[me],i=h.findIndex(t=>t.id===id);if(i<0)return;
  const t=h.splice(i,1)[0];
  if(!h.length)return endRound(me,isW(t));
  if(isW(t))pen(me,'okey attı');
  else if(allMelds().some(([a,b])=>fits(t,G.melds[a][b])))pen(me,'işlek taş attı');
  G.piles[me].push(t);
  if(!G.deck.length)return endRound(-1);
  G.turn=(me+1)%4;G.phase='draw';G.deadline=Date.now()+TURN;G.botAt=Date.now()+1500;
}
function autoPlay(){
  const me=G.turn,h=G.hands[me];
  say(`${name(me)} süresinde taş atmadı, otomatik taş atıldı`);
  if(G.pend&&G.pend.seat===me){const i=h.findIndex(t=>t.id===G.pend.id);if(i>=0){G.piles[G.pend.from].push(h.splice(i,1)[0]);G.phase='draw'}G.pend=null}
  if(G.phase==='draw'){const t=G.deck.pop();h.push(t);G.lastDraw=t.id;G.phase='discard'}
  let t=h.find(x=>x.id===G.lastDraw);
  if(!t||isW(t))t=h.filter(x=>!isW(x)).sort((a,b)=>b.n-a.n)[0]||h[0];
  discard(me,t.id);
}
function bRuns(pool){const g=[],left=[];
  for(let c=0;c<4;c++){const seen=new Set(),u=[];
    pool.filter(t=>t.c===c).sort((a,b)=>a.n-b.n).forEach(t=>seen.has(t.n)?left.push(t):(seen.add(t.n),u.push(t)));
    let cur=[];const fl=()=>{cur.length>=3?g.push(cur):left.push(...cur);cur=[]};
    u.forEach(t=>{if(cur.length&&t.n!==cur[cur.length-1].n+1)fl();cur.push(t)});fl()}
  return[g,left]}
function bSets(pool){const g=[],left=[];
  for(let v=1;v<=13;v++){const bc=[];pool.filter(t=>t.n===v).forEach(t=>bc.find(x=>x.c===t.c)?left.push(t):bc.push(t));
    bc.length>=3?g.push(bc):left.push(...bc)}
  return[g,left]}
function botGroups(h){
  const w=h.filter(isW),n=h.filter(t=>!isW(t));
  const A=(f1,f2)=>{const[g1,l1]=f1(n),[g2]=f2(l1);return[...g1,...g2]};
  const fin=gs=>{gs=gs.map(g=>[...g]);w.forEach(x=>{let b=-1,bg=0;gs.forEach((g,i)=>{const d=gval([...g,x])-gval(g);if(d>bg){bg=d;b=i}});if(b>=0)gs[b].push(x)});return gs};
  const tot=gs=>gs.reduce((a,g)=>a+gval(g),0);
  return[fin(A(bRuns,bSets)),fin(A(bSets,bRuns))].sort((a,b)=>tot(b)-tot(a))[0]}
function botPick(h){
  const c=h.filter(t=>!isW(t));if(!c.length)return h[0].id;
  const safe=c.filter(t=>!allMelds().some(([a,b])=>fits(t,G.melds[a][b]))),pool=safe.length?safe:c;
  const sc=t=>h.filter(x=>x!==t&&((x.n===t.n&&x.c!==t.c)||(x.c===t.c&&x.n!==t.n&&Math.abs(x.n-t.n)<=2))).length;
  return pool.sort((a,b)=>sc(a)-sc(b)||b.n-a.n)[0].id}
function botMove(){
  const me=G.turn;let h=G.hands[me];
  if(G.phase==='draw'){const t=G.deck.pop();h.push(t);G.lastDraw=t.id;G.phase='discard'}
  if(!G.opened[me]){
    const gs=botGroups(h).filter(g=>gval(g)>0),v0=gs.reduce((a,g)=>a+gval(g),0);
    if(v0>=G.need[me%2]){
      let used=gs.flat();
      if(used.length>=h.length){const g=gs.find(g=>g.length>3);if(g){g.pop();used=gs.flat()}else used=null}
      if(used){
        const ids=used.map(t=>t.id),v=gs.reduce((a,g)=>a+gval(g),0);
        G.hands[me]=h.filter(t=>!ids.includes(t.id));h=G.hands[me];
        G.melds[me].push(...gs);G.opened[me]=1;G.openSum[me]+=v;G.need[1-me%2]=Math.max(G.need[1-me%2],v+1);say(`${name(me)} elini açtı (${v})`);
        const bn=v>=B2?2:v>=B1?1:0;if(bn){addp(me,-101*bn);say(`${name(me)} ${bn} ödül aldı (-${101*bn})`)}
      }
    }
  }
  if(G.opened[me])for(const t of [...h]){
    if(h.length<2)break;
    for(const [a,b] of allMelds()){const ml=G.melds[a][b];if(gval([...ml,t])>0){ml.push(h.splice(h.indexOf(t),1)[0]);break}}
  }
  discard(me,botPick(h));
}
setInterval(()=>{
  if(!G||G.over)return;
  if(P.get(seats[G.turn]).bot&&Date.now()>=G.botAt){botMove();push();return}
  if(Date.now()>=G.deadline){autoPlay();push()}
},1000);
const bump=()=>{const n=Date.now();G.deadline=Math.min(Math.max(G.deadline,n)+EXTRA,n+TURN*2)};
function used(me,ids){if(G.pend&&G.pend.seat===me&&ids.includes(G.pend.id)){if(G.pend.pen)pen(G.pend.from,`5'ten büyük taş alınıp kullanıldı`);G.pend=null}}
function describe(m){
  const nw=m.filter(t=>!isW(t)),L=m.length;
  if(nw.length>1?nw.every(t=>t.n===nw[0].n):L<=4){
    const miss=[0,1,2,3].filter(c=>!nw.some(t=>t.c===c));let mi=0;
    return {k:'set',t:m,pos:m.map(t=>isW(t)?miss[mi++]:t.c)}}
  const ns=nw.map(t=>t.n),mn=Math.min(...ns),mx=Math.max(...ns);let best=-1,bs=1;
  for(let st=Math.max(1,mx-L+1);st<=Math.min(mn,14-L);st++){const v=(2*st+L-1)*L/2;if(v>best){best=v;bs=st}}
  const free=[];for(let v=bs;v<bs+L;v++)if(!ns.includes(v))free.push(v);let fi=0;
  return {k:'run',t:m,pos:m.map(t=>isW(t)?free[fi++]:t.n)}}
function act(p,m){
  const me=p.seat;
  if(m.t==='sit'){
    if(G&&!G.over)return;
    const s=+m.seat;if(!(s>=0&&s<4)||seats[s])return;
    if(me>=0)seats[me]=null;seats[s]=p.id;p.seat=s;if(!host)host=p.id;return;
  }
  if(m.t==='stand'){if(G&&!G.over)return;if(me>=0)seats[me]=null;p.seat=-1;fixHost();return}
  if(m.t==='start'){if(me>=0&&(!G||G.over)&&seats.every(Boolean))start();return}
  if(m.t==='assist'){if(p.id===host)assist=!!m.on;return}
  if(m.t==='bot'){if(me>=0&&(!G||G.over)){const q=+m.seat;if(q>=0&&q<4&&!seats[q]){P.set('bot'+q,{id:'bot'+q,name:BOTS[q],seat:q,bot:true,voice:false});seats[q]='bot'+q}}return}
  if(m.t==='unbot'){if(me>=0&&(!G||G.over)){const q=+m.seat;if(seats[q]&&P.get(seats[q]).bot){P.delete(seats[q]);seats[q]=null}}return}
  if(m.t==='rounds'){if(p.id===host&&(!G||G.over)&&m.n>=1&&m.n<=7)maxRounds=m.n|0;return}
  if(!G||G.over||me<0||G.turn!==me)return;
  const h=G.hands[me];
  if(m.t==='draw'&&G.phase==='draw'&&G.deck.length){
    {const t0=G.deck.pop();h.push(t0);G.lastDraw=t0.id}G.phase='discard';
  }else if(m.t==='take'&&G.phase==='draw'){
    const prev=(me+3)%4,pile=G.piles[prev];if(!pile.length)return;
    const t=pile.pop();h.push(t);G.lastDraw=t.id;G.phase='discard';
    G.pend={seat:me,id:t.id,from:prev,pen:t.n>5&&!isW(t)};say(`${name(me)} yerden taş aldı`);
  }else if(m.t==='open'&&G.phase==='discard'){
    if(!Array.isArray(m.groups)||!m.groups.length)return;
    const ids=m.groups.flat();
    if(new Set(ids).size!==ids.length)return err(p,'Geçersiz seçim');
    const gs=m.groups.map(g=>g.map(i=>h.find(t=>t.id===i)));
    if(gs.some(g=>g.some(t=>!t)))return err(p,'Geçersiz taş');
    let bonus=0,osum=0;
    if(m.pairs){
      if(G.opened[me]&&!G.cift[me])return err(p,'Per ile açtın, çift açamazsın');
      if(!G.opened[me]&&gs.length<G.needP[me%2])return err(p,`Çift açmak için en az ${G.needP[me%2]} çift gerekir`);
      if(gs.some(g=>g.length!==2||!(isW(g[0])||isW(g[1])||isGT(g[0])||isGT(g[1])||(g[0].c===g[1].c&&g[0].n===g[1].n))))return err(p,'Geçersiz çift');
    }else{
      if(G.cift[me])return err(p,'Çiftten açtın, per açamazsın');
      const vals=gs.map(gval);
      if(vals.some(v=>!v))return err(p,'Geçersiz per');
      const sum=vals.reduce((a,b)=>a+b);osum=sum;
      if(!G.opened[me]&&sum<G.need[me%2])return err(p,`Takımın için açılış en az ${G.need[me%2]} olmalı`);
      if(!G.opened[me])bonus=sum>=B2?2:sum>=B1?1:0;
    }
    if(G.pend&&G.pend.seat===me&&!ids.includes(G.pend.id))return err(p,'Yerden aldığın taşı açtığın perlerde kullanmalısın (olmuyorsa taşı geri bırak)');
    if(h.length-ids.length<1)return err(p,'Son taşı atmak için elde taş kalmalı');
    G.hands[me]=h.filter(t=>!ids.includes(t.id));
    const first=!G.opened[me];
    if(first){const o=1-me%2;if(m.pairs)G.needP[o]=Math.max(G.needP[o],gs.length+1);else G.need[o]=Math.max(G.need[o],osum+1)}
    if(m.pairs){G.pairs[me].push(...gs);G.cift[me]=1;if(first)bonus=gs.length>=9?2:gs.length>=7?1:0}else G.melds[me].push(...gs);
    G.opened[me]=1;G.openSum[me]+=osum;bump();say(`${name(me)} ${m.pairs?'çiftten ':''}elini açtı (${m.pairs?gs.length+' çift':osum})`);
    if(first&&bonus){addp(me,-101*bonus);say(`${name(me)} ${bonus} ödül aldı (-${101*bonus})`)}
    used(me,ids);
  }else if(m.t==='add'&&G.phase==='discard'){
    if(!G.opened[me])return err(p,'Önce açmalısın');
    const t=h.find(x=>x.id===m.id);if(!t)return err(p,'Geçersiz taş');
    let ok=false;
    for(const [a,b] of Array.isArray(m.to)?[m.to]:allMelds()){
      const ml=G.melds[a]&&G.melds[a][b];if(!ml)continue;
      const k=swapAt(t,ml);
      if(k>=0){const w=ml[k];ml[k]=t;h[h.indexOf(t)]=w;ok=true;
        if(a%2!==me%2)pen(a,'okeyi perden alındı');else say(`${name(me)} eşinin perindeki okeyi aldı`);used(me,[t.id]);bump();break}
      if(h.length>1&&gval([...ml,t])>0){ml.push(h.splice(h.indexOf(t),1)[0]);ok=true;used(me,[t.id]);bump();break}
    }
    if(!ok)return err(p,'Bu taş işlemiyor');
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
    const k=pr.findIndex(isGT),o=pr[1-k];
    if(k<0||isW(o)||isW(t)||isGT(t)||o.c!==t.c||o.n!==t.n)return err(p,'Göstergeyi almak için çiftteki taşın aynısı elinde olmalı');
    const gt=pr[k];pr[k]=t;h[h.indexOf(t)]=gt;
    say(`${name(me)} göstergeyi aldı (ceza yok)`);used(me,[t.id]);bump();
  }else if(m.t==='giveback'&&G.phase==='discard'&&G.pend&&G.pend.seat===me){
    const i=h.findIndex(t=>t.id===G.pend.id);if(i<0)return;
    G.piles[G.pend.from].push(h.splice(i,1)[0]);G.pend=null;G.phase='draw';say(`${name(me)} taşı geri bıraktı`);
  }
}
const err=(p,msg)=>send(p,{t:'err',msg});
function view(p){
  return {t:'state',id:p.id,seat:p.seat,max:maxRounds,assist,left:G?Math.max(0,Math.round((G.deadline-Date.now())/1000)):0,host:host&&P.get(host).name,isHost:p.id===host,done,seats:seats.map(i=>i&&P.get(i).name),total,round,log,hist,cur:pp,need:G?G.need:[OPEN,OPEN],needP:G?G.needP:[5,5],bots:seats.map(i=>!!(i&&P.get(i).bot)),pen:PENALTY,
    G:G&&{n:G.hands.map(h=>h.length),hand:p.seat>=0?G.hands[p.seat]:null,ind:G.ind,ok:G.ok,turn:G.turn,phase:G.phase,
      deck:G.deck.length,top:G.piles.map(a=>a[a.length-1]||null),piles:G.piles.map(a=>a.slice(-6)),melds:G.melds.map(ms=>ms.map(describe)),pend:G.pend?{seat:G.pend.seat,id:G.pend.id}:null,pairs:G.pairs,sum:G.openSum,opened:G.opened,over:G.over,winner:G.winner}};
}
const push=()=>P.forEach(p=>send(p,view(p)));
wss.on('connection',ws=>{
  let p;
  ws.on('message',raw=>{
    let m;try{m=JSON.parse(raw)}catch{return}
    if(m.t==='join'){
      const id=String(m.id||'').slice(0,40)||Math.random().toString(36).slice(2);
      p=P.get(id)||{id,seat:-1,voice:false};
      p.name=String(m.name||'Misafir').slice(0,16);
      if(p.ws&&p.ws!==ws)try{p.ws.close()}catch{}
      if(p.voice){p.voice=false;P.forEach(q=>send(q,{t:'vl',id}))}
      p.ws=ws;P.set(id,p);send(p,{t:'hello',id});send(p,{t:'chats',list:chats});return push();
    }
    if(!p)return;
    if(m.t==='chat'){const text=String(m.text||'').slice(0,200);if(text){const c={from:p.name,text,sp:p.seat<0};chats.push(c);if(chats.length>60)chats.shift();P.forEach(q=>send(q,{t:'chat',...c}))}return}
    if(m.t==='voice'){
      if(m.on){send(p,{t:'vp',peers:[...P.values()].filter(q=>q.voice&&q!==p).map(q=>q.id)});p.voice=true}
      else{p.voice=false;P.forEach(q=>send(q,{t:'vl',id:p.id}))}
      return;
    }
    if(m.t==='sig'){const q=P.get(m.to);if(q)send(q,{t:'sig',from:p.id,data:m.data});return}
    act(p,m);push();
  });
  ws.on('close',()=>{
    if(!p||p.ws!==ws)return;
    p.ws=null;
    if(p.voice){p.voice=false;P.forEach(q=>send(q,{t:'vl',id:p.id}))}
    if(p.seat<0)P.delete(p.id);
    push();
  });
});
srv.listen(PORT,()=>console.log('101 oyunu hazır: port '+PORT));

if(process.env.TEST)module.exports={get G(){return G},get total(){return total},act,botMove,autoPlay,start,seats,P,push,endRound,describe,set host(v){host=v}};
