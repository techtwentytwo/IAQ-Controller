// IAQ Controller shared chrome (mockup 2026-12-16): light/dark theme + bottom tab bar.
// Loaded in <head> of every screen. Theme is stored in localStorage, so the toggle on any screen
// changes every screen (other open tabs update through the 'storage' event).
(function(){
  const KEY='iaq-theme', root=document.documentElement;
  const get=()=>localStorage.getItem(KEY)||'light';
  const apply=t=>{root.dataset.theme=t;document.querySelectorAll('.themeTog button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.t===t))};
  apply(get());
  window.addEventListener('storage',e=>{if(e.key===KEY)apply(get())});

  const I={
    sun:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    moon:'<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
    overview:'<svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
    trends:'<svg viewBox="0 0 24 24"><path d="M3 17l5-6 4 4 8-9"/><path d="M3 21h18"/></svg>',
    activity:'<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>',
    filters:'<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M7 7l2.5 10L12 7l2.5 10L17 7"/></svg>',
    settings:'<svg viewBox="0 0 24 24"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>',
    docs:'<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/></svg>'};
  const DEMO=location.search.includes('demo');
  const q=(u,extra)=>{const [path,hash]=u.split('#');const sep=path.includes('?')?'&':'?';return path+(DEMO?sep+'demo':'')+(hash?'#'+hash:'')};
  let lastTrend='erv';try{lastTrend=localStorage.getItem('iaq-trend')||'erv'}catch(_){}
  const TABS=[['overview','Overview',q('index.html')],['trends','Trends',q('detail.html?id='+lastTrend)],['activity','Activity',q('activity.html')],
              ['filters','Filters',q('filters.html')],['settings','Settings',q('index.html#settings')],['docs','Docs',q('guide.html')]];

  document.addEventListener('DOMContentLoaded',()=>{
    const page=(location.pathname.split('/').pop()||'index.html');
    const cur=location.hash==='#settings'?'settings':page.startsWith('activity')?'activity':page.startsWith('detail')?'trends':page.startsWith('filters')?'filters':page.startsWith('docs')?'docs':'overview';
    const nav=document.createElement('nav'); nav.id='tabs';
    nav.innerHTML=TABS.map(([k,n,h])=>`<a href="${h}" data-k="${k}" class="${k===cur?'cur':''}">${I[k]}<span>${n}</span></a>`).join('');
    document.body.appendChild(nav);
    if(page==='index.html'||page===''){  // same page: switch views without reloading
      nav.querySelector('[data-k=settings]').addEventListener('click',e=>{e.preventDefault();location.hash='settings'});
      nav.querySelector('[data-k=overview]').addEventListener('click',e=>{e.preventDefault();history.pushState(null,'',location.pathname+location.search);dispatchEvent(new HashChangeEvent('hashchange'))});}
    const h=document.querySelector('header');
    if(h){const t=document.createElement('span');t.className='themeTog';t.setAttribute('role','group');t.setAttribute('aria-label','Light or dark mode');
      t.innerHTML=`<button data-t="light" title="Light mode">${I.sun}</button><button data-t="dark" title="Dark mode">${I.moon}</button>`;
      t.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;localStorage.setItem(KEY,b.dataset.t);apply(b.dataset.t)});
      h.appendChild(t); apply(get())}
  });
  // every command the UI sends carries this device's name (Settings > Display) for the activity log
  function tagSends(){const u=window.uibuilder;if(!u||u.__iaqTagged||typeof u.send!=='function')return;const orig=u.send.bind(u);
    u.send=(m,...r)=>{if(m&&m.payload&&m.payload.cmd){const n=localStorage.getItem('iaq-device');if(n)m.payload.who=n}return orig(m,...r)};u.__iaqTagged=true}
  document.addEventListener('DOMContentLoaded',tagSends);addEventListener('load',tagSends);
})();
