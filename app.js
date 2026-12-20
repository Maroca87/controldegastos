const DB_KEY = 'cuenta-clara-v1';
const $ = (id) => document.getElementById(id);
let key = null;
let records = [];
const DEFAULT_SOURCES = ["BCR Credito", "BCR Debito", "BAC Planilla", "BAC Walmart"];
let sources = [...DEFAULT_SOURCES];
let firstSetup = false;
let editingIndex = null;
let currentView = 'pending';
const encoder = new TextEncoder();
const formatter = new Intl.NumberFormat('es-CR', { style: 'currency', currency: 'CRC', maximumFractionDigits: 0 });
const localDate = (date) => { const d = new Date(date); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,10); };
const today = () => localDate(new Date());
const prettyDate = (value) => new Intl.DateTimeFormat('es-CR', { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' }).format(new Date(`${value}T12:00:00Z`));
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (str) => Uint8Array.from(atob(str), c => c.charCodeAt(0));
async function derive(pin, salt) { const material = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({name:'PBKDF2', salt, iterations:250000, hash:'SHA-256'}, material, {name:'AES-GCM', length:256}, false, ['encrypt','decrypt']); }
async function seal() { const iv=crypto.getRandomValues(new Uint8Array(12)); const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, encoder.encode(JSON.stringify({records,sources}))); localStorage.setItem(DB_KEY, JSON.stringify({salt:localStorage.getItem(`${DB_KEY}-salt`),iv:b64(iv),data:b64(encrypted)})); }
async function openData(pin) {
  const salt=unb64(localStorage.getItem(`${DB_KEY}-salt`));
  key=await derive(pin,salt);
  const box=JSON.parse(localStorage.getItem(DB_KEY));
  const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(box.iv)},key,unb64(box.data));
  const payload=JSON.parse(new TextDecoder().decode(decoded));
  const savedRecords=Array.isArray(payload)?payload:(Array.isArray(payload.records)?payload.records:[]);
  const hasSavedSources=!Array.isArray(payload)&&Array.isArray(payload.sources);
  const embeddedSources=hasSavedSources?payload.sources:[];
  const legacySources=savedRecords.map(item=>item.source||item.card||'').filter(Boolean);
  records=savedRecords.map(item=>{const {card,...rest}=item;return {...rest,source:item.source||card||''};});
  sources=[...new Set([...(hasSavedSources?embeddedSources:DEFAULT_SOURCES),...legacySources])];
}
function showApp(){ $('lockScreen').hidden=true; $('app').hidden=false; render(); }
function showLock(){ key=null; records=[]; $('app').hidden=true; $('lockScreen').hidden=false; firstSetup=!localStorage.getItem(DB_KEY); $('lockTitle').textContent=firstSetup?'Protege tus datos':'Cuenta Clara'; $('lockMessage').textContent=firstSetup?'Crea un PIN para cifrar tus compras en este dispositivo.':'Ingresa tu PIN para abrir tus compras.'; $('pinLabel').textContent=firstSetup?'Crea un PIN de 6 dígitos':'PIN de 6 dígitos'; $('unlockButton').textContent=firstSetup?'Crear acceso':'Desbloquear'; $('pinInput').value=''; $('lockError').textContent=''; }
$('unlockForm').addEventListener('submit', async (event)=>{event.preventDefault();const pin=$('pinInput').value;if(!/^\d{6}$/.test(pin)){ $('lockError').textContent='El PIN debe tener 6 dígitos.';return; } $('unlockButton').disabled=true; try{ if(firstSetup){const salt=crypto.getRandomValues(new Uint8Array(16));localStorage.setItem(`${DB_KEY}-salt`,b64(salt));key=await derive(pin,salt);records=[];await seal();}else await openData(pin);if(pruneExpiredHistory())await seal();showApp();}catch(error){key=null;if(firstSetup){localStorage.removeItem(DB_KEY+'-salt');localStorage.removeItem(DB_KEY);$('lockError').textContent='No se pudo crear el acceso. Abre la app desde su URL HTTPS y vuelve a intentarlo.';}else{$('lockError').textContent='PIN incorrecto o datos no disponibles en este navegador.';}console.error('Error al abrir Cuenta Clara:',error);}finally{$('unlockButton').disabled=false;} });
$('lockButton').addEventListener('click',showLock);
function threeMonthsAgo(){const now=new Date();const day=now.getDate();const monthStart=new Date(now.getFullYear(),now.getMonth()-3,1);const lastDay=new Date(monthStart.getFullYear(),monthStart.getMonth()+1,0).getDate();const month=String(monthStart.getMonth()+1).padStart(2,'0');const cutoffDay=String(Math.min(day,lastDay)).padStart(2,'0');return `${monthStart.getFullYear()}-${month}-${cutoffDay}`;}
function pruneExpiredHistory(){const cutoff=threeMonthsAgo();const retained=records.filter(item=>!item.paid||!item.purchaseDate||item.purchaseDate>=cutoff);const changed=retained.length!==records.length;if(changed)records=retained;return changed;}
function render(){
  $('todayLabel').textContent=new Intl.DateTimeFormat('es-CR',{weekday:'long',day:'numeric',month:'long'}).format(new Date());
  const pending=records.filter(item=>!item.paid);const history=records.filter(item=>item.paid);
  $('pendingTotal').textContent=formatter.format(pending.reduce((sum,item)=>sum+Number(item.amount),0));$('pendingCount').textContent=pending.length;$('historyCount').textContent=history.length;
  $('pendingTab').classList.toggle('selected',currentView==='pending');$('historyTab').classList.toggle('selected',currentView==='history');$('pendingTab').setAttribute('aria-pressed',String(currentView==='pending'));$('historyTab').setAttribute('aria-pressed',String(currentView==='history'));
  $('viewTitle').textContent=currentView==='pending'?'Pendientes':'Historial';$('addButton').hidden=currentView==='history';$('historyNote').hidden=currentView!=='history';
  const source=currentView==='pending'?pending:history;const list=$('expenseList');list.replaceChildren();const sorted=source.map(item=>({item,index:records.indexOf(item)})).sort((a,b)=>b.item.purchaseDate.localeCompare(a.item.purchaseDate));
  $('emptyState').hidden=sorted.length>0;$('emptyTitle').textContent=currentView==='pending'?'Todo empieza aquí':'Sin compras en el historial';$('emptyMessage').textContent=currentView==='pending'?'Agrega una compra de tarjeta para llevar el control.':'Las compras que marques como pagadas aparecerán aquí.';
  for(const {item,index} of sorted){const li=document.createElement('li');li.className='expense-card';li.innerHTML='<div class="expense-main"><p class="expense-name"></p><p class="expense-meta"></p></div><div class="expense-amount"></div><div class="expense-due"><span class="due-tag"></span></div><div class="card-actions"></div>';li.querySelector('.expense-name').textContent=item.description;li.querySelector('.expense-meta').textContent=`${item.source || 'Sin fuente'} · Compra ${prettyDate(item.purchaseDate)}`;li.querySelector('.expense-amount').textContent=formatter.format(item.amount);const status=li.querySelector('.due-tag');status.textContent=item.paid?'Pagada':'Pendiente';if(item.paid)status.classList.add('paid');const actions=li.querySelector('.card-actions');const edit=document.createElement('button');edit.className='text-button';edit.textContent='Editar';edit.setAttribute('aria-label',`Editar ${item.description}`);edit.addEventListener('click',()=>openEdit(index));actions.append(edit);const stateButton=document.createElement('button');stateButton.className='text-button';stateButton.textContent=item.paid?'Devolver a pendientes':'Marcar pagada';stateButton.addEventListener('click',()=>updateAt(index,{paid:!records[index].paid}));actions.append(stateButton);const del=document.createElement('button');del.className='text-button danger';del.textContent='Eliminar';del.addEventListener('click',()=>removeAt(index));actions.append(del);list.append(li);}
}
$('pendingTab').addEventListener('click',()=>{currentView='pending';render();});$('historyTab').addEventListener('click',()=>{currentView='history';render();});
async function updateAt(index,changes){const previous=records;records=records.map((item,i)=>i===index?{...item,...changes}:item);pruneExpiredHistory();try{await seal();}catch(error){records=previous;alert('No se pudo guardar el cambio. Inténtalo de nuevo.');console.error('Error al actualizar movimiento:',error);return;}render();}
async function removeAt(index){if(!confirm('¿Eliminar esta compra?'))return;const previous=records;records=records.filter((_,i)=>i!==index);try{await seal();}catch(error){records=previous;alert('No se pudo eliminar la compra. Inténtalo de nuevo.');console.error('Error al eliminar movimiento:',error);return;}render();}
function renderSourceOptions(selectedValue=''){const select=$('source');select.replaceChildren();for(const name of sources){const option=document.createElement('option');option.value=name;option.textContent=name;select.append(option);}select.value=sources.includes(selectedValue)?selectedValue:'';}
async function addSource(){
  const entered=prompt('Escribe el nombre de la nueva fuente');if(entered===null)return;
  const name=entered.trim().replace(/\s+/g,' ').slice(0,40);if(!name){alert('Escribe un nombre para la fuente.');return;}
  const existing=sources.find(item=>item.toLocaleLowerCase()===name.toLocaleLowerCase());if(existing){renderSourceOptions(existing);if(!$('sourcesDialog').hidden)renderSourceManagement();return;}
  const previous=sources;sources=[...sources,name];renderSourceOptions(name);
  try{await seal();if(!$('sourcesDialog').hidden)renderSourceManagement();}catch(error){sources=previous;renderSourceOptions('');alert('No se pudo guardar la fuente. Inténtalo de nuevo.');console.error('Error al guardar fuente:',error);}
}function openAdd(){editingIndex=null;$('expenseForm').reset();renderSourceOptions('');$('source').selectedIndex=-1;$('dialogEyebrow').textContent='NUEVO MOVIMIENTO';$('dialogTitle').textContent='Agregar compra';$('saveExpenseButton').textContent='Guardar compra';$('purchaseDate').value=today();$('saveError').textContent='';$('expenseDialog').showModal();$('description').focus();}
function openEdit(index){editingIndex=index;const item=records[index];$('description').value=item.description;$('amount').value=item.amount;renderSourceOptions(item.source);if($('source').selectedIndex<0)$('source').selectedIndex=-1;$('purchaseDate').value=item.purchaseDate;$('dialogEyebrow').textContent='EDITAR MOVIMIENTO';$('dialogTitle').textContent='Editar compra';$('saveExpenseButton').textContent='Guardar cambios';$('saveError').textContent='';$('expenseDialog').showModal();$('description').focus();}
function renderSourceManagement(){
  const list=$('sourceList');list.replaceChildren();$('sourceEmpty').hidden=sources.length>0;
  for(const sourceName of sources){const item=document.createElement('li');item.className='source-row';const name=document.createElement('span');name.className='source-row-name';name.textContent=sourceName;const actions=document.createElement('div');actions.className='source-row-actions';const edit=document.createElement('button');edit.type='button';edit.className='text-button';edit.textContent='Editar';edit.addEventListener('click',()=>renameSource(sourceName));const remove=document.createElement('button');remove.type='button';remove.className='text-button danger';remove.textContent='Eliminar';remove.addEventListener('click',()=>deleteSource(sourceName));actions.append(edit,remove);item.append(name,actions);list.append(item);}
}
async function renameSource(oldName){const entered=prompt('Escribe el nuevo nombre de la fuente',oldName);if(entered===null)return;const newName=entered.trim().replace(/\s+/g,' ').slice(0,40);if(!newName){alert('El nombre no puede quedar vacío.');return;}const duplicate=sources.find(sourceName=>sourceName.toLocaleLowerCase()===newName.toLocaleLowerCase());if(duplicate&&duplicate!==oldName){alert('Ya existe una fuente con ese nombre.');return;}if(newName===oldName)return;const previousSources=sources;const previousRecords=records;const selected=$('source').value;sources=sources.map(sourceName=>sourceName===oldName?newName:sourceName);records=records.map(item=>item.source===oldName?{...item,source:newName}:item);try{await seal();}catch(error){sources=previousSources;records=previousRecords;alert('No se pudo guardar el nuevo nombre.');console.error('Error al editar fuente:',error);return;}renderSourceOptions(selected===oldName?newName:selected);renderSourceManagement();render();}
async function deleteSource(sourceName){const used=records.filter(item=>item.source===sourceName).length;const detail=used?` Se quitará de ${used} compra${used===1?'':'s'}, que se conservarán sin fuente.`:'';if(!confirm(`¿Eliminar la fuente “${sourceName}”?${detail}`))return;const previousSources=sources;const previousRecords=records;const selected=$('source').value;sources=sources.filter(item=>item!==sourceName);records=records.map(item=>item.source===sourceName?{...item,source:''}:item);try{await seal();}catch(error){sources=previousSources;records=previousRecords;alert('No se pudo eliminar la fuente.');console.error('Error al eliminar fuente:',error);return;}renderSourceOptions(selected===sourceName?'':selected);renderSourceManagement();render();}
$('manageSourcesButton').addEventListener('click',()=>{renderSourceManagement();$('sourcesDialog').showModal();});
$('closeSourcesDialog').addEventListener('click',()=>$('sourcesDialog').close());
$('createSourceButton').addEventListener('click',addSource);$('addSourceButton').addEventListener('click',addSource);$('addButton').addEventListener('click',openAdd);$('closeDialog').addEventListener('click',()=>$('expenseDialog').close());
$('expenseForm').addEventListener('submit',async(e)=>{e.preventDefault();const targetIndex=editingIndex;const updated={...(targetIndex===null?{}:records[targetIndex]),id:targetIndex===null?crypto.randomUUID():records[targetIndex].id,description:$('description').value.trim(),amount:Number($('amount').value),source:$('source').value,purchaseDate:$('purchaseDate').value,paid:targetIndex===null?false:Boolean(records[targetIndex].paid)};const previous=records;if(targetIndex===null)records=[...records,updated];else records=records.map((item,index)=>index===targetIndex?updated:item);pruneExpiredHistory();try{await seal();}catch(error){records=previous;$('saveError').textContent='No se pudo guardar. Inténtalo de nuevo.';console.error('Error al guardar movimiento:',error);return;}$('expenseDialog').close();e.target.reset();editingIndex=null;render();});
$('exportButton').addEventListener('click',()=>{const data=JSON.stringify({app:'Cuenta Clara',version:1,exportedAt:new Date().toISOString(),records},null,2);const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));link.download=`cuenta-clara-respaldo-${today()}.json`;link.click();URL.revokeObjectURL(link.href);});const calc={current:'0',stored:null,operator:null,replace:false};
function showCalc(){ $('calcDisplay').textContent=calc.current; }
function runCalculation(a,b,operator){if(operator==='+')return a+b;if(operator==='-')return a-b;if(operator==='*')return a*b;if(operator==='/')return b===0?null:a/b;return b;}
function calculatorAction(action,value){if(action==='clear'){calc.current='0';calc.stored=null;calc.operator=null;calc.replace=false;showCalc();return;}if(action==='digit'){if(calc.current==='Error'||calc.replace){calc.current=value==='.'?'0.':value;calc.replace=false;}else if(value==='.'&&!calc.current.includes('.'))calc.current+='.';else if(value!=='.'&&calc.current.replace('-','').replace('.','').length<12)calc.current=calc.current==='0'?value:calc.current+value;showCalc();return;}if(action==='backspace'){if(calc.replace||calc.current==='Error')calc.current='0';else calc.current=calc.current.length<=1||calc.current.length===2&&calc.current.startsWith('-')?'0':calc.current.slice(0,-1);showCalc();return;}if(action==='sign'){if(calc.current!=='0'&&calc.current!=='Error')calc.current=String(-Number(calc.current));showCalc();return;}if(action==='operator'){if(calc.operator&&calc.stored!==null&&!calc.replace){const result=runCalculation(calc.stored,Number(calc.current),calc.operator);if(result===null){calc.current='Error';calc.stored=null;calc.operator=null;calc.replace=true;showCalc();return;}calc.current=String(Number(result.toPrecision(10)));}calc.stored=Number(calc.current);calc.operator=value;calc.replace=true;showCalc();return;}if(action==='equals'&&calc.operator&&calc.stored!==null){const result=runCalculation(calc.stored,Number(calc.current),calc.operator);calc.current=result===null?'Error':String(Number(result.toPrecision(10)));calc.stored=null;calc.operator=null;calc.replace=true;showCalc();}}
$('calculatorToggle').addEventListener('click',()=>{const open=$('calculatorPanel').hidden;$('calculatorPanel').hidden=!open;$('calculatorToggle').setAttribute('aria-expanded',String(open));if(open)showCalc();});$('calculatorClose').addEventListener('click',()=>{$('calculatorPanel').hidden=true;$('calculatorToggle').setAttribute('aria-expanded','false');});document.querySelector('.calculator-keys').addEventListener('click',(event)=>{const button=event.target.closest('button[data-calc]');if(button)calculatorAction(button.dataset.calc,button.dataset.value);});
const calculatorPanel=$('calculatorPanel');
const calculatorDragHandle=$('calculatorDragHandle');
let calculatorDrag=null;
calculatorDragHandle.addEventListener('pointerdown',(event)=>{
  if(event.target.closest('button'))return;
  const rect=calculatorPanel.getBoundingClientRect();
  calculatorPanel.style.left=`${rect.left}px`;
  calculatorPanel.style.top=`${rect.top}px`;
  calculatorPanel.style.right='auto';
  calculatorPanel.style.bottom='auto';
  calculatorDrag={id:event.pointerId,offsetX:event.clientX-rect.left,offsetY:event.clientY-rect.top};
  calculatorDragHandle.setPointerCapture(event.pointerId);
});
calculatorDragHandle.addEventListener('pointermove',(event)=>{
  if(!calculatorDrag||calculatorDrag.id!==event.pointerId)return;
  const left=Math.max(8,Math.min(window.innerWidth-calculatorPanel.offsetWidth-8,event.clientX-calculatorDrag.offsetX));
  const top=Math.max(8,Math.min(window.innerHeight-calculatorPanel.offsetHeight-8,event.clientY-calculatorDrag.offsetY));
  calculatorPanel.style.left=`${left}px`;
  calculatorPanel.style.top=`${top}px`;
});
function endCalculatorDrag(event){if(calculatorDrag&&calculatorDrag.id===event.pointerId){calculatorDrag=null;if(calculatorDragHandle.hasPointerCapture(event.pointerId))calculatorDragHandle.releasePointerCapture(event.pointerId);}}
calculatorDragHandle.addEventListener('pointerup',endCalculatorDrag);
calculatorDragHandle.addEventListener('pointercancel',endCalculatorDrag);
window.addEventListener('resize',()=>{if(calculatorPanel.hidden||!calculatorPanel.style.left)return;const left=Math.max(8,Math.min(window.innerWidth-calculatorPanel.offsetWidth-8,parseFloat(calculatorPanel.style.left)));const top=Math.max(8,Math.min(window.innerHeight-calculatorPanel.offsetHeight-8,parseFloat(calculatorPanel.style.top)));calculatorPanel.style.left=`${left}px`;calculatorPanel.style.top=`${top}px`;});if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
const userAgent=navigator.userAgent||'';
const appleMobile=/iPhone|iPod/i.test(userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const mobileDevice=appleMobile||/Android/i.test(userAgent);
const installedApp=window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
if(!mobileDevice||!installedApp){
  $('webNotice').hidden=false;$('lockScreen').hidden=true;$('app').hidden=true;
  if(!mobileDevice){$('webNoticeTitle').textContent='Solo para celular';$('webNoticeMessage').textContent='Cuenta Clara solo está disponible como app instalada en un celular. No se puede usar desde una computadora.';$('installNote').hidden=true;}
  else if(/Android/i.test(userAgent)){$('webNoticeTitle').textContent='Abre la app instalada';$('webNoticeMessage').textContent='Cuenta Clara se usa desde su icono en la pantalla de inicio.';$('installLabel').textContent='En Android';$('installInstructions').textContent='Abre el menú del navegador y elige Instalar app o Añadir a pantalla de inicio.';}
}else if(!window.crypto?.subtle){$('lockMessage').textContent='La seguridad requiere una conexión HTTPS. Publica esta app con GitHub Pages para usarla.';$('unlockForm').hidden=true;}else showLock();











