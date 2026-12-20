(() => {
  "use strict";
  const TOKEN_KEY = "guerreiros_dashboard_token";
  const STORAGE_KEY = "guerreiros_rfid_timing_v1";
  const MAX_LAPS = 3;
  const $ = id => document.getElementById(id);
  const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
  const nowLocalInput = () => { const d = new Date(); d.setMinutes(d.getMinutes()-d.getTimezoneOffset()); return d.toISOString().slice(0,16); };
  const load = () => { try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {race:{status:"not_started",startedAt:null,finishedAt:null},participants:[],passages:[]}; } catch { return {race:{status:"not_started",startedAt:null,finishedAt:null},participants:[],passages:[]}; } };
  let data = load();
  const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  const toast = message => { const el=$("toast"); el.textContent=message; el.classList.remove("hidden"); setTimeout(()=>el.classList.add("hidden"),3500); };
  const activePassages = participantId => data.passages.filter(p=>p.participantId===participantId && !p.voidedAt);
  const participant = id => data.participants.find(p=>p.id===id);
  const formatDate = value => new Date(value).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"medium"});
  const setDefaultTime = () => { if (!$("passageTime").value) $("passageTime").value=nowLocalInput(); };

  function render(){
    $("raceStatus").textContent = data.race.status==="running"?"Em andamento":data.race.status==="finished"?"Encerrada":"Não iniciada";
    $("participantTotal").textContent = data.participants.length;
    $("passageTotal").textContent = data.passages.filter(p=>!p.voidedAt).length;
    $("participantCount").textContent = data.participants.length+" cadastrados";
    $("startRace").disabled = data.race.status!=="not_started";
    $("finishRace").disabled = data.race.status!=="running";
    $("participantsTable").innerHTML = data.participants.length ? data.participants.slice().sort((a,b)=>Number(a.bib)-Number(b.bib)).map(p=>`<tr><td>${escapeHTML(p.bib)}</td><td>${escapeHTML(p.name)}</td><td>${escapeHTML(p.sex)}</td><td>${escapeHTML(p.distance)}</td><td>${activePassages(p.id).length}/${MAX_LAPS}</td><td><button class="table-action" data-remove-participant="${p.id}">Remover</button></td></tr>`).join("") : '<tr><td colspan="6" class="empty">Nenhum participante cadastrado.</td></tr>';
    const select=$("passageParticipant"), selected=select.value;
    select.innerHTML='<option value="">Selecione um participante</option>'+data.participants.slice().sort((a,b)=>Number(a.bib)-Number(b.bib)).map(p=>`<option value="${p.id}">${escapeHTML(p.bib)} — ${escapeHTML(p.name)}</option>`).join("");
    if(data.participants.some(p=>p.id===selected)) select.value=selected;
    $("passagesTable").innerHTML = data.passages.length ? data.passages.slice().sort((a,b)=>b.timestamp.localeCompare(a.timestamp)).map(p=>{const person=participant(p.participantId);return `<tr><td>${formatDate(p.timestamp)}</td><td>${escapeHTML(person?.bib||"—")}</td><td>${escapeHTML(person?.name||"Participante removido")}</td><td>${p.lap}ª de ${MAX_LAPS}</td><td>${escapeHTML(p.source)}</td><td><span class="tag ${p.voidedAt?"void":""}">${p.voidedAt?"Anulada":"Válida"}</span></td><td><button class="table-action" data-void-passage="${p.id}" ${p.voidedAt?"disabled":""}>Anular</button></td></tr>`}).join("") : '<tr><td colspan="7" class="empty">Nenhuma passagem registrada.</td></tr>';
  }

  $("participantForm").addEventListener("submit", event=>{
    event.preventDefault();
    const bib=$("bibNumber").value.trim(), name=$("participantName").value.trim();
    if(data.participants.some(p=>p.bib.toLowerCase()===bib.toLowerCase())){toast("Esse número de peito já está cadastrado.");return;}
    data.participants.push({id:crypto.randomUUID(),bib,name,sex:$("participantSex").value,distance:$("participantDistance").value,createdAt:new Date().toISOString()});
    save(); event.target.reset(); render(); toast("Participante cadastrado.");
  });

  $("passageForm").addEventListener("submit",event=>{
    event.preventDefault();
    if(data.race.status!=="running"){toast("Inicie a prova antes de registrar passagens.");return;}
    const person=participant($("passageParticipant").value), lap=Number($("passageLap").value);
    if(!person){toast("Selecione um participante.");return;}
    if(activePassages(person.id).some(p=>p.lap===lap)){toast("Essa volta já possui um registro válido. Anule o registro anterior antes de substituí-lo.");return;}
    const localDate=new Date($("passageTime").value);
    if(Number.isNaN(localDate.getTime())){toast("Informe um horário válido.");return;}
    if(localDate.getTime()<new Date(data.race.startedAt).getTime()){toast("O horário da passagem não pode ser anterior ao início da prova.");return;}
    data.passages.push({id:crypto.randomUUID(),participantId:person.id,lap,timestamp:localDate.toISOString(),source:"Manual",createdAt:new Date().toISOString(),voidedAt:null});
    save(); $("passageMessage").textContent="Passagem registrada com sucesso."; $("passageLap").value=String(Math.min(lap+1,MAX_LAPS)); $("passageTime").value=nowLocalInput(); render();
  });

  $("startRace").addEventListener("click",()=>{
    if(!data.participants.length){toast("Cadastre pelo menos um participante antes de iniciar.");return;}
    if(!confirm("Iniciar a prova agora? O horário será usado como referência."))return;
    data.race={status:"running",startedAt:new Date().toISOString(),finishedAt:null};save();render();toast("Prova iniciada.");
  });
  $("finishRace").addEventListener("click",()=>{
    if(!confirm("Encerrar a prova? Novas passagens manuais ficarão bloqueadas."))return;
    data.race.status="finished";data.race.finishedAt=new Date().toISOString();save();render();toast("Prova encerrada.");
  });
  $("participantsTable").addEventListener("click",event=>{
    const button=event.target.closest("[data-remove-participant]");if(!button)return;
    const id=button.dataset.removeParticipant;
    if(data.passages.some(p=>p.participantId===id)){toast("Este participante já possui passagens. Preserve o histórico e não remova o cadastro.");return;}
    if(!confirm("Remover este participante?"))return;
    data.participants=data.participants.filter(p=>p.id!==id);save();render();
  });
  $("passagesTable").addEventListener("click",event=>{
    const button=event.target.closest("[data-void-passage]");if(!button)return;
    const p=data.passages.find(item=>item.id===button.dataset.voidPassage);if(!p||p.voidedAt)return;
    if(!confirm("Anular esta passagem? O registro original permanecerá no histórico."))return;
    p.voidedAt=new Date().toISOString();p.voidReason="Anulação manual";save();render();toast("Passagem anulada; histórico preservado.");
  });
  $("exportCsv").addEventListener("click",()=>{
    const rows=[["Horário","Número","Participante","Sexo","Distância","Volta","Origem","Situação"]];
    data.passages.forEach(p=>{const person=participant(p.participantId);rows.push([p.timestamp,person?.bib||"",person?.name||"",person?.sex||"",person?.distance||"",p.lap,p.source,p.voidedAt?"Anulada":"Válida"]);});
    const csv="\uFEFF"+rows.map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(";")).join("\r\n");
    download(new Blob([csv],{type:"text/csv;charset=utf-8"}),"cronometragem.csv");
  });
  $("backupData").addEventListener("click",()=>download(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}),"backup-cronometragem.json"));
  function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);}
  if(!sessionStorage.getItem(TOKEN_KEY)){document.body.innerHTML='<main style="max-width:520px;margin:12vh auto;padding:24px;font-family:Arial"><h2>Acesso ao painel necessário</h2><p>Entre no painel administrativo antes de abrir a cronometragem.</p><a href="index.html">Voltar para o login</a></main>';return;}
  setDefaultTime();render();
})();