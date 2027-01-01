/* ---- sambungan: Google Apps Script (tinjau pelayan setiap ~1 saat) ---- */
const NET=(()=>{
 let code='',timer=0,off=null,best=1e9,url='',run=0,bad=0;
 const call=q=>new Promise((ok,no)=>{const a=P();google.script.run.withSuccessHandler(r=>{const b=P();if(b-a<best){best=b-a;off=r.now-(a+b)/2}ok(r)}).withFailureHandler(no).api({...q,id:pid,code})});
 const show=r=>{if(r.url)url=r.url;if(r.g){const v=r.g;v.t0=r.now+(v.in||0)-off;onView(v)}return r.err};
 const loop=()=>{clearTimeout(timer);if(!code)return;const w=!V||V.ph==='lobby'||V.ph==='end'?1500:900;timer=setTimeout(poll,document.hidden?4000:w)};
 async function poll(){const n=++run;try{const r=await call({a:'poll'});if(n!==run||!code)return;bad=0;if(!r.g){NET.close();return home(r.err)}show(r)}catch(e){if(++bad>4){bad=0;$('stat').textContent='Sambungan perlahan. Cuba sambung semula…'}}loop()}
 async function req(a,d){const n=++run;try{const r=await call({a,d});if(!code)return '';const e=n===run||a==='ans'?show(r):r.err;loop();return e}catch(e){loop();return 'Tak dapat hubungi pelayan. Cuba sekali lagi.'}}
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&code)poll()});
 return{canClaim:true,
  async start(){
   const s=mem.get('sc_sess');
   google.script.url.getLocation(l=>{const k=(l.parameter.k||'').toUpperCase();if(k&&!sess)invited(k)});
   if(s){sess=s;const e=await NET.enter(s.code,s.n);if(e)home(e)}
  },
  async enter(c,n){
   code=c||'';try{const r=await call({a:c?'join':'create',d:n,u:c?0:seen.list()});if(r.err){code='';return r.err}code=sess.code=r.g.code;show(r);loop();return ''}catch(e){code='';return 'Tak dapat hubungi pelayan. Cuba sekali lagi.'}
  },
  send(a,d){if(a==='leave'){call({a}).catch(()=>{});return ''}return req(a,d)},
  close(){code='';clearTimeout(timer);run++},
  invite(c){const b=$('invite');if(b._c===c||!url)return;b._c=c;const l=url+'?k='+c;
   b.innerHTML=`<p class="note" style="margin-top:12px">Imbas QR atau buka pautan ini. Kod terus terisi.</p><div class="join"><input id="link" readonly aria-label="Pautan sesi"><button id="copy" type="button">Salin</button></div>`;
   $('link').value=l;$('link').onfocus=e=>e.target.select();
   $('copy').onclick=async()=>{let ok=1;try{await navigator.clipboard.writeText(l)}catch(e){$('link').select();ok=document.execCommand('copy')}$('copy').textContent=ok?'Disalin':'Pilih & salin'};
   const s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';s.onload=()=>{$('qr').innerHTML='';new QRCode($('qr'),{text:l,width:148,height:148});$('qr').hidden=false};document.head.append(s)}
 };
})();
