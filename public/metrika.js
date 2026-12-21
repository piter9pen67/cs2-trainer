window.addEventListener("message",e=>{
  if (e.source !== parent || e.origin !== location.origin || !e.ports[0]) return;
  const id = e.data?.counter;
  if (!Number.isSafeInteger(id) || id <= 0) return;
  const ym = window.ym = function(){ (ym.a = ym.a || []).push(arguments); };
  ym.l = Date.now();
  ym(id,"init",{defer:true,webvisor:false,clickmap:false,trackLinks:false,
    trackHash:false,sendTitle:false,accurateTrackBounce:false});
  ym(id,"hit",location.origin + "/");
  e.ports[0].onmessage = ({data})=>{
    if (["cta_click","signup","activation"].includes(data)) window.ym(id,"reachGoal",data);
  };
  const script = document.createElement("script");
  script.src = "https://mc.yandex.ru/metrika/tag.js";
  script.async = true;
  script.referrerPolicy = "no-referrer";
  document.head.append(script);
},{once:true});
