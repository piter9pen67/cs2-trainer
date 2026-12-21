(async()=>{
 const status=document.querySelector("#status");
 try{
  const r=await fetch("/api/analytics/summary");
  if(r.status===401||r.status===403){status.textContent="Отчёт доступен после входа в аккаунт команды.";return;}
  if(!r.ok)throw Error();
  const x=await r.json();
  status.textContent=x.daily.length?"События за последние 30 дней":"Записанных событий пока нет.";
  const {activated,signups}=x.cohort;
  const rate=signups ? (activated/signups).toLocaleString("ru-RU",{style:"percent",maximumFractionDigits:1}) : null;
  document.querySelector("#metric").textContent=!x.fullWindow
    ? "Первый разбор за 7 дней (предварительно, включая свежие регистрации, без тестов). "+
      (rate ? rate+" ("+activated+" из "+signups+")." : "Нет регистраций с согласием вне тестов.")
    : "Первый разбор за 7 дней. "+(rate
    ? rate+" ("+activated+" из "+signups+")."
    : "Пока нет регистраций с полными семью днями наблюдения.")+
    " Учитываем регистрации от 7 до 30 дней назад с согласием на аналитику, без тестов.";
  document.querySelector("#retention").textContent="Возврат D1: "+x.returns.returned_d1+"/"+x.returns.eligible_d1+"; D7: "+x.returns.returned_d7+"/"+x.returns.eligible_d7+".";
  for(const a of x.daily){
   const tr=document.createElement("tr");
   for(const k of ["day","source","visits","cta","signups","orders","activations","sessions"]){const td=document.createElement("td");td.textContent=a[k];tr.append(td);}
   document.querySelector("#rows").append(tr);
  }
 }catch{status.textContent="Не удалось загрузить отчёт. Обновите страницу.";}
})();
