const http=require('http'),fs=require('fs');
const {WebSocketServer}=require('ws');
const PENALTY=+process.env.PENALTY||101, OPEN=101,B1=+process.env.BONUS1||141,B2=+process.env.BONUS2||165, PORT=process.env.PORT||3000;
const page=fs.readFileSync(__dirname+'/index.html');
const srv=http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(page)});
const wss=new WebSocketServer({server:srv});
const P=new Map(), seats=[null,null,null,null];
const TURN=60000;let assist=true;
let G=null,total=[0,0],round=0,log=[],host=null,maxRounds=3,done=false;
const send=(p,m)=>p.ws&&p.ws.readyState===1&&p.ws.send(JSON.stringify(m));
const say=s=>{log.push(s);log=log.slice(-5)};
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}};
const name=i=>P.get(seats[i]).name;
const pen=(s,why)=>{total[s%2]+=PENALTY;say(`${name(s)} takımına +${PENALTY} ceza (${why})`)};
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
const fixHost=()=>{if(!seats.some(Boolean))host=null;else if(!seats.includes(host))host=seats.find(Boolean)};
const isW=t=>!t.f&&t.c===G.ok.c&&t.n===G.ok.n;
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
  if(done){total=[0,0];round=0;done=false}
  let d=[],id=0;
  for(let k=0;k<2;k++)for(let c=0;c<4;c++)for(let n=1;n<=13;n++)d.push({id:id++,c,n});
  shuffle(d);const ind=d.pop(),ok={c:ind.c,n:ind.n%13+1};
  d.push({id:id++,c:ok.c,n:ok.n,f:1},{id:id++,c:ok.c,n:ok.n,f:1});shuffle(d);
  const first=round++%4;
  const hands=[0,1,2,3].map(i=>d.splice(0,i===first?22:21));
  G={hands,deck:d,ind,ok,turn:first,phase:'discard',piles:[[],[],[],[]],melds:[[],[],[],[]],pairs:[[],[],[],[]],cift:[0,0,0,0],openSum:[0,0,0,0],opened:[0,0,0,0],over:false,winner:-1,deadline:Date.now()+TURN,lastDraw:-1};
  say(`El ${round} başladı. İlk oyuncu: ${name(first)}`);
}
function endRound(w,okeyFin){
  G.over=true;G.winner=w;
  const pts=i=>G.opened[i]?G.hands[i].reduce((a,t)=>a+t.n,0):202;
  if(w<0){for(let i=0;i<4;i++)total[i%2]+=pts(i);say('Deste bitti, el sona erdi.')}
  else{
    const opp=1-w%2,mult=(G.cift[w]||okeyFin)?2:1,none=!G.opened.some((o,i)=>o&&i!==w);
    total[w%2]-=101;
    if(none){total[opp]+=800;say(`${name(w)} kimse açmadan bitirdi: rakibe +800, kendine -101`)}
    else{total[opp]+=pts(opp)*mult+pts(opp+2)*mult;say(`${name(w)} bitirdi (-101)${mult>1?', rakip eli x2 ('+(G.cift[w]?'çift':'okey')+')':''}`)}
  }
  if(round>=maxRounds){done=true;say('Oyun bitti.')}
}
function discard(me,id){
  const h=G.hands[me],i=h.findIndex(t=>t.id===id);if(i<0)return;
  const t=h.splice(i,1)[0];
  if(!h.length)return endRound(me,isW(t));
  if(isW(t))pen(me,'okey attı');
  else if(allMelds().some(([a,b])=>fits(t,G.melds[a][b])))pen(me,'işlek taş attı');
  G.piles[me].push(t);G.turn=(me+1)%4;G.phase='draw';G.deadline=Date.now()+TURN;
}
function autoPlay(){
  const me=G.turn,h=G.hands[me];
  say(`${name(me)} süresinde taş atmadı, otomatik taş atıldı`);
  if(G.phase==='draw'){const t=G.deck.pop();h.push(t);G.lastDraw=t.id;G.phase='discard';if(!G.deck.length)return endRound(-1)}
  let t=h.find(x=>x.id===G.lastDraw);
  if(!t||isW(t))t=h.filter(x=>!isW(x)).sort((a,b)=>b.n-a.n)[0]||h[0];
  discard(me,t.id);
}
setInterval(()=>{if(G&&!G.over&&Date.now()>=G.deadline){autoPlay();push()}},1000);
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
  if(m.t==='rounds'){if(p.id===host&&(!G||G.over)&&m.n>=1&&m.n<=7)maxRounds=m.n|0;return}
  if(!G||G.over||me<0||G.turn!==me)return;
  const h=G.hands[me];
  if(m.t==='draw'&&G.phase==='draw'){
    {const t0=G.deck.pop();h.push(t0);G.lastDraw=t0.id}G.phase='discard';if(!G.deck.length)endRound(-1);
  }else if(m.t==='take'&&G.phase==='draw'){
    const prev=(me+3)%4,pile=G.piles[prev];if(!pile.length)return;
    const t=pile.pop();h.push(t);G.lastDraw=t.id;G.phase='discard';
    if(t.n>5&&!isW(t))pen(prev,'5 ten büyük taş alındı');
  }else if(m.t==='open'&&G.phase==='discard'){
    if(!Array.isArray(m.groups)||!m.groups.length)return;
    const ids=m.groups.flat();
    if(new Set(ids).size!==ids.length)return err(p,'Geçersiz seçim');
    const gs=m.groups.map(g=>g.map(i=>h.find(t=>t.id===i)));
    if(gs.some(g=>g.some(t=>!t)))return err(p,'Geçersiz taş');
    let bonus=0,osum=0;
    if(m.pairs){
      if(G.opened[me]&&!G.cift[me])return err(p,'Per ile açtın, çift açamazsın');
      if((!G.opened[me]&&gs.length<5)||gs.some(g=>g.length!==2||!(isW(g[0])||isW(g[1])||(g[0].c===g[1].c&&g[0].n===g[1].n))))return err(p,'En az 5 geçerli çift gerekir');
    }else{
      if(G.cift[me])return err(p,'Çiftten açtın, per açamazsın');
      const vals=gs.map(gval);
      if(vals.some(v=>!v))return err(p,'Geçersiz per');
      const sum=vals.reduce((a,b)=>a+b);osum=sum;
      if(!G.opened[me]&&sum<OPEN)return err(p,`Açmak için en az ${OPEN} gerekir`);
      if(!G.opened[me])bonus=sum>=B2?2:sum>=B1?1:0;
    }
    if(h.length-ids.length<1)return err(p,'Son taşı atmak için elde taş kalmalı');
    G.hands[me]=h.filter(t=>!ids.includes(t.id));
    const first=!G.opened[me];
    if(m.pairs){G.pairs[me].push(...gs);G.cift[me]=1;if(first)bonus=gs.length>=9?2:gs.length>=7?1:0}else G.melds[me].push(...gs);
    G.opened[me]=1;G.openSum[me]+=osum;G.deadline=Date.now()+TURN;say(`${name(me)} ${m.pairs?'çiftten ':''}elini açtı`);
    if(first&&bonus){total[me%2]-=101*bonus;say(`${name(me)} ${bonus} ödül aldı (-${101*bonus})`)}
  }else if(m.t==='add'&&G.phase==='discard'){
    if(!G.opened[me])return err(p,'Önce açmalısın');
    const t=h.find(x=>x.id===m.id);if(!t)return err(p,'Geçersiz taş');
    let ok=false;
    for(const [a,b] of Array.isArray(m.to)?[m.to]:allMelds()){
      const ml=G.melds[a]&&G.melds[a][b];if(!ml)continue;
      const k=swapAt(t,ml);
      if(k>=0){const w=ml[k];ml[k]=t;h[h.indexOf(t)]=w;ok=true;
        if(a%2!==me%2)pen(a,'okeyi perden alındı');else say(`${name(me)} eşinin perindeki okeyi aldı`);break}
      if(h.length>1&&gval([...ml,t])>0){ml.push(h.splice(h.indexOf(t),1)[0]);ok=true;break}
    }
    if(!ok)return err(p,'Bu taş işlemiyor');
  }else if(m.t==='discard'&&G.phase==='discard'){
    discard(me,m.id);
  }
}
const err=(p,msg)=>send(p,{t:'err',msg});
function view(p){
  return {t:'state',id:p.id,seat:p.seat,max:maxRounds,assist,left:G?Math.max(0,Math.round((G.deadline-Date.now())/1000)):0,host:host&&P.get(host).name,isHost:p.id===host,done,seats:seats.map(i=>i&&P.get(i).name),total,round,log,pen:PENALTY,
    G:G&&{n:G.hands.map(h=>h.length),hand:p.seat>=0?G.hands[p.seat]:null,ind:G.ind,ok:G.ok,turn:G.turn,phase:G.phase,
      deck:G.deck.length,top:G.piles.map(a=>a[a.length-1]||null),piles:G.piles.map(a=>a.slice(-6)),melds:G.melds,pairs:G.pairs,sum:G.openSum,opened:G.opened,over:G.over,winner:G.winner}};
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
      p.ws=ws;P.set(id,p);send(p,{t:'hello',id});return push();
    }
    if(!p)return;
    if(m.t==='chat'){const text=String(m.text||'').slice(0,200);if(text)P.forEach(q=>send(q,{t:'chat',from:p.name,text,sp:p.seat<0}));return}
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
