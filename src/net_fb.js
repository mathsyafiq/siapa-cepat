/* ---- sambungan: Firebase Realtime Database -------------------------------
   Kunci ini memang umum; akses dikawal oleh database.rules.json.
   Pelayar host menjalankan permainan. Semua masa ikut jam pelayan Firebase, jadi soalan keluar serentak.
   sc/r/KOD/h: host   g: keadaan permainan   b: nadi host   p/uid: nama, sedia dan jawapan pemain */
const FB={apiKey:"AIzaSyB-2M8xFVevMLUx_fsz9Lko5y2g1-YRuVM",authDomain:"robomath-1cd81.firebaseapp.com",databaseURL:"https://robomath-1cd81-default-rtdb.asia-southeast1.firebasedatabase.app",projectId:"robomath-1cd81",appId:"1:217643587851:web:045fbe9a7bcb3aec48aa0e"};
const NET=(()=>{
 const MAX=40,SLOW='Tak dapat sambung ke pelayan. Semak internet dan cuba sekali lagi.';
 let db=null,TS=null,ready=null,lp=null,skew=0,down=false,dt=0,code='',name='',off=[],offP=null;
 let st=null,ps={},pOK=false,last=-1,sending=false,sentAt=0,sentPh='',liveKey='',beat=0;   // bila saya host
 let lastV=null,b=0,lostAt=0,lost=false,asked=[];                                            // bila saya pemain
 const now=()=>Date.now()+skew,at=x=>'sc/r/'+code+(x?'/'+x:''),R=x=>db.ref(at(x)),mute=()=>{};
 const limit=(p,ms)=>Promise.race([p,new Promise((y,n)=>setTimeout(()=>n(new Error('masa')),ms||15000))]);
 const lib=src=>new Promise((y,n)=>{const e=document.createElement('script');e.src=src;e.onload=y;e.onerror=()=>{e.remove();n(new Error('lib'))};document.head.append(e)});
 const libs=()=>lp=lp||(async()=>{for(const k of['app','auth','database'])await lib(`lib/firebase-${k}-compat.js`)})().catch(e=>{lp=null;throw e});
 const init=()=>ready=ready||(async()=>{
  await libs();if(!firebase.apps.length)firebase.initializeApp(FB);
  const au=firebase.auth();await au.setPersistence('session');
  const u=await new Promise(y=>{const f=au.onAuthStateChanged(v=>{f();y(v)})});
  pid=(u||(await au.signInAnonymously()).user).uid;
  db=firebase.database();TS=firebase.database.ServerValue.TIMESTAMP;
  db.ref('.info/serverTimeOffset').on('value',s=>{skew=s.val()||0});
  await new Promise(y=>db.ref('.info/connected').on('value',s=>{link(s.val()===true);if(s.val())y()}));
 })().catch(e=>{ready=null;throw e});

 /* data dari pemain lain tidak dipercayai: paksa setiap medan ikut jenisnya */
 const I=(x,a=0,z=1e9)=>Math.min(z,Math.max(a,Math.floor(Number(x))||0)),S=(x,n)=>String(x==null?'':x).slice(0,n);
 function read(s){
  let v;try{v=JSON.parse(s)}catch(e){return null}if(!v||!Array.isArray(v.pl))return null;
  const o={code,h:S(v.h,40),ph:['lobby','ask','show','end'].includes(v.ph)?v.ph:'lobby',gm:I(v.gm),v:I(v.v),z:I(v.z),r:I(v.r,0,60),n:I(v.n,1,60),secs:I(v.secs,5,60),cat:S(v.cat,30),at:Number(v.at)||0,un:Number(v.un)||0,kick:Array.isArray(v.kick)?v.kick.slice(0,200).map(x=>S(x,40)):[]};
  o.pl=v.pl.slice(0,60).map(p=>{p=p||{};const q={i:S(p.i,40),n:S(p.n,14)||'Pemain',k:I(p.k,0,5),on:p.on?1:0,r:p.r?1:0,s:I(p.s),c:I(p.c),t:I(p.t)};if(p.a)q.a=Array.isArray(p.a)?[I(p.a[0],0,3),I(p.a[1])]:1;return q});
  if(o.ph==='ask'||o.ph==='show'){o.q=S(v.q,300);o.o=(Array.isArray(v.o)?v.o:[]).slice(0,4).map(x=>S(x,120))}
  if(o.ph==='show'){o.k=I(v.k,0,3);const w=o.pl.find(p=>p.i===v.win);o.win=w&&Array.isArray(w.a)?w.i:null}
  return o;
 }
 const paint=v=>{if(!sess||!code)return;if(v.q&&!asked.includes(v.q))asked.push(v.q);onView({...v,t0:P()+(v.at||0)-now(),left:(v.un||0)-now()})};
 const show=()=>{if(st)paint(pack());else if(lastV)paint(lost?{...lastV,pl:lastV.pl.map(p=>p.i===lastV.h?{...p,on:0}:p)}:lastV)};

 /* ---- host ---- */
 const live=()=>[pid,...Object.keys(ps).filter(i=>i!==pid&&ps[i]&&ps[i].on===true)];
 const pack=()=>{const v=view(st,now(),live(),BANK);delete v.in;delete v.left;if(st.ph==='ask')v.at=st.at;if(st.ph==='show')v.un=st.until;return v};
 const save=()=>mem.set('sc_host',st);
 async function pub(){
  save();paint(pack());if(sending||down)return;
  sending=true;const v=pack();delete v.cats;last=st.v;sentAt=Date.now();sentPh=st.ph;
  try{await R('g').set(JSON.stringify(v))}catch(e){}   // ditolak = orang lain dah jadi host; pendengar g akan urus
  sending=false;
 }
 function read1(i,q){
  if(!q||i===pid||st.kick.includes(i))return;
  if(!st.pl.some(p=>p.i===i)&&(q.on!==true||addPlayer(st,i,q.n)))return;
  const x=st.pl.find(p=>p.i===i),r=q.g===st.gm?1:0;if(st.ph==='lobby'&&x.r!==r)act(st,i,'ready',r,now(),live(),BANK);
  const a=String(q.a||'').split('.').map(Number);
  if(a.length===4&&a[0]===st.gm&&a[1]===st.z&&q.t)act(st,i,'ans',{r:st.r,c:a[2],ms:a[3]},q.t,live(),BANK);
 }
 function lead(){
  last=-1;pOK=false;ps={};beat=now();lost=false;if(offP)offP();
  R('b').onDisconnect().set(0).catch(mute);
  const r=R('p'),f=r.on('value',s=>{ps=s.val()||{};pOK=true;if(st){for(const i in ps)read1(i,ps[i]);step()}},mute);
  offP=()=>{r.off('value',f);offP=null};
 }
 function step(){
  if(!st||!pOK||down)return;const L=live();tick(st,now(),L);
  if(st.ph==='lobby'){const g=st.pl.filter(p=>!L.includes(p.i));if(g.length){st.pl=st.pl.filter(p=>!g.includes(p));st.v++}}
  const k=st.pl.filter(p=>L.includes(p.i)).map(p=>p.i).join();if(k!==liveKey){liveKey=k;st.v++}
  if(st.v!==last&&!sending&&(st.ph!=='ask'||sentPh!=='ask'||Date.now()-sentAt>500))pub();
  if(now()-beat>5000){beat=now();R('b').set(TS).catch(mute)}
 }
 const demote=()=>{st=null;if(offP)offP();mem.set('sc_host',null);R('b').onDisconnect().cancel().catch(mute)};
 /* sambung permainan daripada apa yang semua orang nampak. Baki soalan diambil semula dari bank. */
 function adopt(v){
  const s=newGame(v.code,pid,'x',900,MAX);Object.assign(s,{slk:2000,ph:v.ph,gm:v.gm,v:v.v+1,z:v.z,r:v.r,secs:v.secs,cat:v.cat,n:v.n,kick:v.kick,used:asked.slice(),kn:v.pl.length,pl:v.pl.map(p=>({i:p.i,n:p.n,k:p.k,r:p.r,s:p.s,c:p.c,t:p.t}))});
  if(v.ph==='ask'||v.ph==='show'){
   let f=pool(s,BANK).filter(x=>!asked.includes(x[1]));const from=v.ph==='ask'?v.r:v.r+1,need=v.n-from;if(f.length<need)f=pool(s,BANK);
   const q=shuffle(f).slice(0,need).map(x=>{const o=shuffle(x.slice(2,6));return[x[1],o,o.indexOf(x[2])]});
   s.qs=Array(from).fill(['',[],0]).concat(q);s.n=s.qs.length;s.used=asked.concat(q.map(x=>x[0]));
   if(v.ph==='ask')ask(s,v.r,now());
   else{s.qs[v.r]=[v.q,v.o,v.k];s.win=v.win;s.until=Math.max(v.un,now()+1500);v.pl.forEach(p=>{if(Array.isArray(p.a))s.an[p.i]={c:p.a[0],ms:p.a[1],at:0}})}
  }
  return s;
 }

 /* ---- sambungan ---- */
 function link(ok){
  clearTimeout(dt);
  if(ok){if(down){down=false;NET.down=false;show()}if(code){join1({on:true});if(st){R('b').onDisconnect().set(0).catch(mute);R('b').set(TS).catch(mute);last=-1;sending=false}}}
  else if(code)dt=setTimeout(()=>{down=true;NET.down=true;show()},1500);
 }
 const join1=u=>{const p=R('p/'+pid);p.child('on').onDisconnect().set(false).catch(mute);return p.update(u)};
 function listen(){
  const w=(k,f)=>{const r=R(k),g=r.on('value',s=>f(s.val()),()=>gone());off.push(()=>r.off('value',g))};
  w('b',v=>{b=Number(v)||0});
  w('g',s=>{
   if(s===null)return gone();const v=read(s);if(!v||!code)return;
   if(st){if(v.h===pid)return;demote()}
   lastV=v;
   if(v.h===pid){st=adopt(v);lead();pub();return}
   show();
  });
  if(st)lead();
 }
 const gone=()=>{if(code){drop();home('Sesi ini sudah ditutup.')}};
 function drop(){off.forEach(f=>f());off=[];if(offP)offP();st=null;code='';lastV=null;lost=false;lostAt=0;asked=[];down=false;NET.down=false;mem.set('sc_host',null);url('')}
 setInterval(()=>{
  if(!code||down)return;if(st)return step();if(!lastV)return;
  const bad=b===0||now()-b>12000;lostAt=bad?lostAt||Date.now():0;const l=bad&&Date.now()-lostAt>(b===0?3000:0);
  if(l!==lost){lost=l;show()}
 },200);
 /* sesi yang ditinggalkan lebih 6 jam dibuang bila sesi baru dibuka */
 async function sweep(){try{const s=await db.ref('sc/x').orderByValue().endAt(Math.floor(now()/36e5)*36e5-216e5).limitToFirst(10).get();s.forEach(c=>{db.ref().update({['sc/r/'+c.key]:null,['sc/x/'+c.key]:null}).catch(mute)})}catch(e){}}
 const url=c=>{try{const u=new URL(location.href);c?u.searchParams.set('sesi',c):u.searchParams.delete('sesi');history.replaceState(null,'',u)}catch(e){}};

 return{canClaim:true,down:false,
  async start(){
   const q=(new URLSearchParams(location.search).get('sesi')||'').toUpperCase().replace(/[^A-Z]/g,'').slice(0,4),s=mem.get('sc_sess');
   if(s&&s.code&&(!q||q===s.code)){sess=s;setBusy(true);const e=await NET.enter(s.code,s.n);if(e)home(e);else setBusy(false)}
   else{if(q.length===4)invited(q);libs().catch(mute)}
  },
  async enter(c,n){
   name=n;asked=[];const hs=mem.get('sc_host');
   try{
    await limit(init(),30000);
    if(c===null)for(let i=0;;i++){
     code=Array.from({length:4},()=>'BCDFGHJKLMNPQRSTVWXZ'[Math.random()*20|0]).join('');
     st=newGame(code,pid,n,900,MAX);st.slk=2000;const v=pack();delete v.cats;
     try{await limit(db.ref().update({[at()]:{h:pid,at:TS,b:TS,g:JSON.stringify(v),p:{[pid]:{n,on:true}}},['sc/x/'+code]:TS}));break}
     catch(e){st=null;code='';if(i>4||e.message==='masa')throw e}
    }
    else{
     const s=await limit(db.ref('sc/r/'+c+'/g').get());if(!s.exists())return`Sesi ${c} tidak dijumpai. Semak kod dengan host.`;
     code=c;const v=read(s.val());if(!v){code='';return SLOW}
     if(v.kick.includes(pid)){code='';return'Host telah keluarkan anda daripada sesi ini.'}
     if(!v.pl.some(p=>p.i===pid)&&v.pl.length>=MAX){code='';return`Sesi ini sudah penuh (${MAX} pemain).`}
     if(v.h===pid)st=hs&&hs.code===c&&hs.h===pid?{...hs,v:Math.max(hs.v,v.v)+1}:adopt(v);
    }
    await limit(join1({n,on:true}));
    sess.code=code;url(code);listen();if(st){if(c!==null)save();pub()}if(c===null)sweep();return'';
   }catch(e){if(code)drop();return SLOW}
  },
  send(a,d){
   if(a==='leave')return leave();
   if(a==='claim')return claim();
   if(st){const e=act(st,pid,a,d,now(),live(),BANK);if(st.v!==last)pub();return e}
   if(a==='ready')return R('p/'+pid+'/g').set(d?V.gm:0).then(()=>'',()=>SLOW);
   if(a==='ans')return R('p/'+pid).update({a:[V.gm,V.z,d.c,d.ms].join('.'),t:TS}).then(()=>'',()=>{if($('stat'))$('stat').textContent='Jawapan tak sampai. Semak sambungan internet.';return''});
   return'';
  },
  close(){if(code)leave();},
  invite(c){
   const B=$('invite');if(B._c===c)return;B._c=c;const l=location.origin+location.pathname+'?sesi='+c,t=`Jom main Siapa Cepat! Kod sesi: ${c}`;
   B.innerHTML='<p class="note" style="margin-top:12px">Imbas QR atau buka pautan ini. Kod terus terisi.</p><div class="join"><input id="link" readonly aria-label="Pautan sesi"><button id="copy" type="button"></button></div>';
   const sh=!!navigator.share&&matchMedia('(pointer:coarse)').matches,k=$('copy'),lbl=sh?'Kongsi':'Salin';
   $('link').value=l;$('link').onfocus=e=>e.target.select();k.textContent=lbl;
   k.onclick=async()=>{if(sh){try{await navigator.share({title:'Siapa Cepat',text:t,url:l});return}catch(e){if(e.name==='AbortError')return}}
    try{await navigator.clipboard.writeText(t+'\n'+l);k.textContent='Disalin'}catch(e){$('link').select();k.textContent='Salin manual'}setTimeout(()=>{k.textContent=lbl},1800)};
   $('qr').hidden=true;(window.qrcode?Promise.resolve():lib('lib/qrcode.js')).then(()=>{const q=qrcode(0,'M');q.addData(l);q.make();$('qr').innerHTML=q.createSvgTag({cellSize:4,margin:0,scalable:true});$('qr').hidden=false}).catch(mute);
  }
 };
 async function claim(){
  if(!lastV||st)return'';pOK=false;st=adopt(lastV);const g=pack();delete g.cats;last=st.v;
  try{await limit(db.ref().update({[at('h')]:pid,[at('b')]:TS,[at('g')]:JSON.stringify(g)}))}catch(e){if(st){demote();show()}return'Host dah sambung semula.'}
  if(st&&code){lead();pub()}return'';
 }
 function leave(){
  if(!code)return'';const u={},h=st,c=code,L=h?live().filter(i=>i!==pid&&h.pl.some(p=>p.i===i)):[];
  R('p/'+pid+'/on').onDisconnect().cancel().catch(mute);if(h)R('b').onDisconnect().cancel().catch(mute);
  if(h&&!L.length){u[at()]=null;u['sc/x/'+c]=null}
  else{u[at('p/'+pid)]=null;if(h){act(st,pid,'leave',0,now(),live(),BANK);const v=pack();delete v.cats;u[at('h')]=st.h;u[at('g')]=JSON.stringify(v);u[at('b')]=TS}}
  drop();db.ref().update(u).catch(mute);return'';
 }
})();
