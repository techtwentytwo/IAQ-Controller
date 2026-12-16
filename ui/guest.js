// IAQ Controller guest mode (2026-12-16). Only in the guest build (tools/build-guest.py adds it after theme.js
// in every page of the uibuilder instance "iaqg"). The pages are the same as the household's; this file:
//   - shows a banner with the rules, the guest's name field and countdowns for settings that will revert
//   - limits manual demands to 5 min in the dialogs, hides filter record buttons, makes min vent view-only
//   - points history/activity requests at /iaqgapi/ (guest entries only) and Docs at the public guide
// The real limits are enforced on the Pi by the "IAQ guest gate" node; this only makes the page match them.
(function(){
  window.IAQ_GUEST=true;
  // API: the guest tunnel only passes /iaqg/, /iaqgapi/ and the uibuilder client paths
  const f0=window.fetch.bind(window);
  window.fetch=(u,o)=>f0(typeof u==='string'?u.replace('../iaqapi/','../iaqgapi/'):u,o);
  const css=document.createElement('style');
  css.textContent=`
#gBan{position:sticky;top:0;z-index:12;background:var(--note);border-bottom:1px solid var(--line);padding:8px 14px;font-size:13px;color:var(--text);display:flex;gap:10px;flex-wrap:wrap;align-items:center}
#gBan b{color:var(--strong)} #gBan input{font:inherit;font-size:14px;padding:4px 8px;border-radius:6px;border:1px solid var(--line);background:var(--input);color:var(--text);width:140px}
#gBan .rv{width:100%;color:var(--pend);font-weight:500} #gBan .rv:empty{display:none}
#bCheck,#bRep,#dMinOk,#dDur .row,#dDur div:has(> #dDurH){display:none!important}
#dMin input,#dMin button[data-s],#dMin select{pointer-events:none;opacity:.55}
#dMin .act::before{content:"Ventilation settings are view-only for guests.";color:var(--muted);font-size:13px;margin-right:auto}
.devname-row{display:none!important}`;
  document.head.appendChild(css);
  const NAMES={rh:'Humidity (RH) settings',dp:'Dew point settings',mix:'Mixing settings'};
  let rev=[], skew=0;
  function mmss(ms){ms=Math.max(0,ms);const s=Math.round(ms/1000);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
  function paint(){const el=document.querySelector('#gBan .rv');if(!el)return;
    el.textContent=rev.map(r=>`${NAMES[r.group]||r.group} go back in ${mmss(r.due-(Date.now()-skew))}`).join(' · ')}
  document.addEventListener('DOMContentLoaded',()=>{
    const b=document.createElement('div');b.id='gBan';
    b.innerHTML='<span><b>Guest access.</b> Manual demands run up to 5 minutes. Setting changes go back after 5 minutes. Ventilation and filter records are view-only.</span>'+
      '<label>Your name <input id="gName" maxlength="40" placeholder="for the activity log"></label><span class="rv"></span>';
    document.body.insertBefore(b,document.body.firstChild);
    const n=b.querySelector('#gName');n.value=localStorage.getItem('iaq-device')||'';
    n.addEventListener('change',()=>{const v=n.value.replace(/[^\w .'()&-]/g,'').trim().slice(0,40);n.value=v;v?localStorage.setItem('iaq-device',v):localStorage.removeItem('iaq-device')});
    document.querySelectorAll('a[href^="docs.html"]').forEach(a=>a.href=a.href.replace('docs.html','guide.html'));
    // duration choices: 5 minutes only (both the overview and the trends page)
    for(const k of ['DUR','DURS'])try{const a=(0,eval)(k);if(Array.isArray(a)){a.length=0;a.push([1,'1 min'],[2,'2 min'],[5,'5 min'])}}catch(_){}
    setInterval(paint,1000);
  });
  addEventListener('load',()=>{const u=window.uibuilder;if(!u||!u.onChange)return;
    u.onChange('msg',m=>{if(!m||m.topic!=='iaq/guest'||!m.payload)return;rev=m.payload.reverts||[];if(m.payload.now)skew=Date.now()-m.payload.now;paint();
      if(m.payload.refused&&window.toast)window.toast(m.payload.refused)})});
})();
