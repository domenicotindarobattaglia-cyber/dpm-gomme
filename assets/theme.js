(() => {
  const name='dpm-theme';
  const root=document.documentElement;
  const preference=matchMedia('(prefers-color-scheme: dark)');
  let theme;
  try { theme=localStorage.getItem(name); } catch {}
  const active=()=>theme==='dark'||theme==='light'?theme:preference.matches?'dark':'light';
  const update=()=>{
    const mode=active();
    root.dataset.theme=mode;
    for(const button of document.querySelectorAll('[data-theme-toggle]')) {
      const dark=mode==='dark';
      button.textContent=dark?'☾ Tema scuro':'☀ Tema chiaro';
      const description=dark?'Tema scuro attivo. Passa al tema chiaro':'Tema chiaro attivo. Passa al tema scuro';
      button.setAttribute('aria-label',description);
      button.title=description;
    }
  };
  update();
  document.addEventListener('DOMContentLoaded',update);
  preference.addEventListener('change',update);
  document.addEventListener('click',e=>{
    if(!e.target.closest('[data-theme-toggle]'))return;
    theme=active()==='dark'?'light':'dark';
    try{localStorage.setItem(name,theme);}catch{}
    update();
  });
  document.addEventListener('dpm:theme-controls',update);
})();
