(() => {
  const banner = document.querySelector("#analytics-consent");
  const settings = document.querySelector("#analytics-settings");
  if (!banner || !settings) return;
  const source = new URLSearchParams(location.search).get("utm_source") || "direct";
  let opted = false, counter = null, frame, port;
  const api = async (path, body) => {
    const response = await fetch("/api/analytics/" + path, body ? {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify(body), keepalive:true
    } : {});
    if (!response.ok) throw Error("analytics");
    return response.json();
  };
  function stop() {
    opted = false;
    port?.close();
    frame?.remove();
    frame = port = null;
  }
  function apply({choice, counter:id}) {
    counter = id || null;
    document.querySelector("#ym-disclosure").hidden = !counter;
    banner.hidden = choice !== null;
    if (choice !== "yes") return stop();
    opted = true;
    api("event",{event:"pageview"}).catch(()=>{});
    if (!counter || frame) return;
    // Keep private routes, forms and account data out of the counter document.
    const channel = new MessageChannel();
    port = channel.port1;
    const child = document.createElement("iframe");
    frame = child;
    child.hidden = true;
    child.title = "Яндекс Метрика";
    child.referrerPolicy = "no-referrer";
    child.src = "/metrika.html";
    child.addEventListener("load",()=>{
      if (frame === child && opted)
        child.contentWindow.postMessage({counter},location.origin,[channel.port2]);
    },{once:true});
    document.body.append(child);
  }
  const ready = api("consent").then(apply).catch(()=>{});
  function goal(name) {
    ready.then(()=>{if (opted) port?.postMessage(name);});
  }
  document.addEventListener("replay:goal",e=>goal(e.detail));
  settings.addEventListener("click",async()=>{
    await ready;
    banner.hidden = false;
    banner.querySelector("button")?.focus();
  });
  banner.addEventListener("click",async e=>{
    const choice = e.target.closest("[data-choice]")?.dataset.choice;
    if (!choice) return;
    if (choice === "no") stop();
    const buttons = banner.querySelectorAll("button");
    buttons.forEach(b=>b.disabled=true);
    try {
      apply(await api("consent",{choice,source,counter}));
      try { localStorage.setItem("replay:consent-change",JSON.stringify({choice,time:Date.now()})); } catch {}
    } catch {
      banner.querySelector("[role=status]").textContent="Не сохранилось. Обнови страницу и попробуй ещё раз.";
    } finally { buttons.forEach(b=>b.disabled=false); }
  });
  window.addEventListener("storage",e=>{
    if (e.key === "replay:consent-change") {
      stop();
      api("consent").then(apply).catch(()=>{});
    }
  });
  document.addEventListener("click",e=>{
    if (opted && e.target.closest("main button.primary[data-act='new'], #view button[data-act='new']"))
      api("event",{event:"cta_click"}).then(x=>{if(x.goal) goal(x.goal);}).catch(()=>{});
  });
})();
