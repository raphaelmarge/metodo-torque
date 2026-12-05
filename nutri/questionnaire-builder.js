export const QUESTION_PRESETS = [
  {id:'preset-disposicao',name:'Disposição',code:'DISPO',title:'Como está sua disposição hoje?',type:'scale',direction:'positive'},
  {id:'preset-sono',name:'Sono',code:'SONO',title:'Como foi a qualidade do seu sono?',type:'scale',direction:'positive'},
  {id:'preset-dor',name:'Dor',code:'DOR',title:'De 0 a 10, qual foi a intensidade da dor?',type:'scale',direction:'inverse'},
  {id:'preset-recado',name:'Recado',code:'REC',title:'Tem algo que gostaria de contar à sua nutricionista?',type:'text'}
].map(q=>({...q,required:q.type!=='text'}));

const types = [['scale','Nota de 0 a 10'],['faces','Carinhas com pontuação'],['text','Texto livre'],['choice','Escolha de opção']];
const defaultFaces = [
  {label:'Altíssimo',emoji:'😍',score:2},{label:'Alto',emoji:'🙂',score:1},{label:'Médio',emoji:'😐',score:0},
  {label:'Baixo',emoji:'🙁',score:-1},{label:'Nenhum',emoji:'😫',score:-2}
];
const questionType = q=>q.type==='choice' && q.visual==='faces' ? 'faces' : q.type;
const normalCode = value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,5);
function availableCode(base,used) {
  const stem=normalCode(base)||'PERG';
  if(!used.has(stem)) return stem;
  for(let i=1;i<=9999;i++){
    const suffix=String(i), code=stem.slice(0,5-suffix.length)+suffix;
    if(!used.has(code)) return code;
  }
  throw Error('Escolha um código diferente para esta pergunta.');
}

// Only "text", "scale" and "choice" are wire types, including for the existing PostgreSQL validator.
export function prepareQuestion(source) {
  const q=structuredClone(source);
  q.title=String(q.title||'').trim();
  if(!q.title || q.title.length>300) throw Error('Escreva a pergunta para o paciente em até 300 caracteres.');
  if(typeof q.id!=='string' || !/^[A-Za-z0-9_-]{1,80}$/.test(q.id) || ['__proto__','constructor','prototype'].includes(q.id)) throw Error('A pergunta tem um identificador inválido.');
  if(!['scale','text','choice'].includes(q.type)) throw Error('Escolha um formato de resposta.');
  q.name=String(q.name||'').trim();
  q.code=normalCode(q.code);
  if(q.type==='choice'){
    if(q.visual==='faces'){
      q.faces=(q.faces||[]).map(({label,emoji,score})=>{
        if(String(score??'').trim()==='' || !Number.isFinite(Number(score))) throw Error('Defina os pontos de cada carinha.');
        if(!String(emoji||'').trim() || !String(label||'').trim()) throw Error('Cada carinha precisa de um símbolo e um rótulo.');
        return {emoji:String(emoji).trim(),label:String(label).trim(),score:Number(score)};
      });
      if(q.faces.length<2) throw Error('Use pelo menos duas carinhas.');
      q.options=q.faces.map(f=>f.label);
    } else {
      delete q.faces; delete q.visual;
      q.options=(q.options||[]).map(value=>String(value).trim()).filter(Boolean);
    }
    if(!q.options.length || q.options.length>30 || q.options.some(s=>s.length>300)) throw Error('Use de 1 a 30 opções de até 300 caracteres.');
    // Existing ordinary choice lists may contain repeated labels. Preserve their accepted snapshots.
    if(q.visual==='faces' && new Set(q.options).size!==q.options.length) throw Error('Dê um rótulo diferente a cada carinha.');
  } else {
    delete q.visual; delete q.faces; delete q.options;
  }
  if(q.type!=='scale'){ delete q.minLabel; delete q.maxLabel; }
  if(q.type==='scale' || q.visual==='faces') q.direction=q.direction==='inverse'?'inverse':'positive';
  else delete q.direction;
  return q;
}

function shortPreview(q,esc) {
  const title='<p><b>'+esc(q.title||'Sua pergunta')+'</b></p>';
  if(questionType(q)==='faces') return title+'<div class="actions">'+(q.faces||[]).map(f=>'<span class="pill">'+esc(f.emoji)+' '+esc(f.label)+'</span>').join('')+'</div>';
  if(q.type==='scale') return title+(q.minLabel||q.maxLabel?'<p class="sub">'+[q.minLabel&&'0 · '+esc(q.minLabel),q.maxLabel&&'10 · '+esc(q.maxLabel)].filter(Boolean).join(' / ')+'</p>':'')+'<div class="actions">'+Array.from({length:11},(_,i)=>'<span class="pill">'+i+'</span>').join('')+'</div>';
  if(q.type==='choice') return title+'<div class="actions">'+(q.options||[]).filter(Boolean).map(s=>'<span class="pill">'+esc(s)+'</span>').join('')+'</div>';
  return title+'<p class="sub">Espaço para escrever uma resposta.</p>';
}

export function openQuestionnaireBuilder({existing,uid,esc,today,modal,scope,listBank,saveBankQuestion,saveModel,toast,preset,bankOnly=false,bankQuestion,bankVersion=0,isCurrent=()=>true}) {
  function ensureCurrent() {
    if(!isCurrent()) throw Error('A conta ou o contexto mudou. Abra o editor novamente.');
  }
  const fresh=()=>({id:uid(),title:'',type:'text',required:true});
  const data=existing?.data||preset||{};
  const initialQuestions=bankOnly ? [bankQuestion||fresh()] : (data.questions??[fresh()]);
  const draftId=bankOnly?'bank:'+(bankQuestion?.id||'new'):'model:'+(existing?.id||preset?.id||preset?.title||'new');
  const key='torque-nutri-questionnaire-draft:'+scope+':'+draftId+':'+(existing?.version||bankVersion||0);
  const restore=()=>{try{return JSON.parse(sessionStorage.getItem(key)||'null');}catch{return null;}};
  const saved=restore();
  let questions=structuredClone(Array.isArray(saved?.questions)?saved.questions:initialQuestions);
  const lookup=(selector)=>form.querySelector(selector);
  const button=(label,action,attrs='')=>'<button type="button" class="btn small" data-q-action="'+action+'" '+attrs+'>'+label+'</button>';
  const field=(label,attrs,value)=>'<label>'+label+'<input '+attrs+' value="'+esc(value)+'"></label>';
  const options=(pairs,selected)=>pairs.map(([v,l])=>'<option value="'+esc(v)+'" '+(v===selected?'selected':'')+'>'+esc(l)+'</option>').join('');
  const starterTools='<div class="actions" aria-label="Modelos de pergunta">'+QUESTION_PRESETS.map((p,i)=>button(esc(p.name),'preset','data-index="'+i+'"')).join('')+'</div>';
  const body=(bankOnly?'':field('Nome do questionário','id="x-title" required maxlength="200"',saved?.title??existing?.title??preset?.title??''))+
    '<details '+(bankOnly?'':'open')+'><summary>Modelos de pergunta</summary>'+starterTools+'</details>'+
    (bankOnly?'':'<details><summary>Banco de perguntas do consultório</summary><label>Buscar pergunta<input type="search" id="question-bank-search"></label><div id="question-bank-list"></div></details>')+
    '<div id="question-builder"></div>'+
    (bankOnly?'':button('+ Adicionar pergunta','add','id="question-add"')+
    '<div class="form-grid">'+field('Disponível a partir de','id="x-availableOn" type="date" required',saved?.availableOn??data.availableOn??today())+
    field('Repetir a cada quantos dias? (0 = envio único)','id="x-intervalDays" type="number" min="0" max="365" step="1" required',saved?.intervalDays??data.intervalDays??0)+'</div>')+
    '<details id="questionnaire-preview"><summary>Prévia do paciente</summary><div id="question-preview-body"></div></details>';
  modal(bankOnly?'Pergunta do banco':'Questionário do consultório',body,async()=>{
    ensureCurrent();
    if(bankOnly){
      await storeInBank(questions[0]);
    }else {
      if(!questions.length || questions.length>60) throw Error('Use entre 1 e 60 perguntas.');
      const prepared=questions.map(prepareQuestion);
      if(new Set(prepared.map(q=>q.id)).size!==prepared.length) throw Error('Cada pergunta deve aparecer uma única vez no modelo.');
      const title=lookup('#x-title').value.trim(), availableOn=lookup('#x-availableOn').value, intervalDays=Number(lookup('#x-intervalDays').value);
      if(!title || title.length>200) throw Error('Informe um nome de até 200 caracteres.');
      if(!availableOn || !Number.isInteger(intervalDays) || intervalDays<0 || intervalDays>365) throw Error('Confira a data de disponibilidade e o intervalo do questionário.');
      await saveModel(title,{...existing?.data,questions:prepared,availableOn,intervalDays},existing);
    }
    try { sessionStorage.removeItem(key); } catch { /* Storage can be disabled. */ }
  });
  const form=document.querySelector('#modal-form'), builder=lookup('#question-builder');
  form.querySelector('button[type="submit"]').textContent=bankOnly?'Salvar pergunta no banco':'Salvar modelo';
  function remember() {
    const next={questions};
    if(!bankOnly) Object.assign(next,{title:lookup('#x-title').value,availableOn:lookup('#x-availableOn').value,intervalDays:lookup('#x-intervalDays').value});
    try {sessionStorage.setItem(key,JSON.stringify(next));} catch { /* Keep the current edit when browser storage is unavailable. */ }
  }
  function preview() {
    if(lookup('#questionnaire-preview').open) lookup('#question-preview-body').innerHTML=questions.map(q=>'<section class="meal-editor">'+shortPreview(q,esc)+'</section>').join('')||'<p>Adicione uma pergunta para visualizar o modelo.</p>';
  }
  lookup('#questionnaire-preview').ontoggle=preview;
  const bank=()=>listBank()||[];
  function bankList() {
    if(bankOnly) return;
    const search=lookup('#question-bank-search').value.trim().toLocaleLowerCase('pt-BR');
    const entries=bank().filter(q=>[q.title,q.name,q.code].some(v=>String(v||'').toLocaleLowerCase('pt-BR').includes(search)));
    lookup('#question-bank-list').innerHTML=entries.map(q=>'<div class="patient-row"><div class="grow"><b>'+esc(q.name||q.title)+'</b>'+(q.name?'<small>'+esc(q.title)+'</small>':'')+'</div>'+
      button(questions.some(item=>q.id===item.id)?'Incluída':'Adicionar','from-bank','data-q-id="'+esc(q.id)+'" '+(questions.some(item=>item.id===q.id)?'disabled':''))+'</div>').join('')||
      '<p class="sub">'+(search?'Nenhuma pergunta encontrada.':'Salve perguntas no banco para usá-las em outros questionários.')+'</p>';
  }
  function renderQuestions(focusIndex) {
    builder.innerHTML=questions.map((q,i)=>{
      const type=questionType(q), n=i+1;
      const advanced='<details><summary>Nome curto e código</summary><div class="form-grid">'+
        field('Nome curto','data-key="name" maxlength="80"',q.name)+
        field('Código (opcional)','data-key="code" maxlength="5" placeholder="Automático no banco"',q.code)+'</div></details>';
      const faces=type!=='faces'?'':'<details open><summary>Carinhas, respostas e pontos</summary>'+(q.faces||[]).map((f,j)=>
        '<div class="meal-editor" data-face="'+j+'"><div class="form-grid">'+field('Carinha '+(j+1),'data-face-key="emoji" maxlength="16" required',f.emoji)+
        field('Rótulo '+(j+1),'data-face-key="label" maxlength="80" required',f.label)+
        field('Pontos '+(j+1),'data-face-key="score" type="number" step="any" required',f.score)+'</div>'+
        button('Remover carinha','remove-face',(q.faces.length<=2?'disabled':''))+'</div>').join('')+
        button('+ Carinha','add-face',(q.faces.length>=30?'disabled':''))+'</details>';
      return '<section class="meal-editor" data-question="'+i+'"><h3>Pergunta '+n+'</h3>'+
        field('Pergunta para o paciente','id="question-title-'+i+'" data-key="title" required maxlength="300"',q.title)+
        '<label>Tipo de resposta '+n+'<select id="question-type-'+i+'" data-key="type">'+options(types,type)+'</select></label>'+
        (type==='choice'?'<label>Opções (uma por linha)<textarea id="question-options-'+i+'" data-key="options" required>'+esc((q.options||[]).join('\n'))+'</textarea></label>':'')+
        faces+
        (type==='scale'?'<details><summary>Rótulos da escala</summary><div class="form-grid">'+field('Significado da nota 0','data-key="minLabel" maxlength="80"',q.minLabel)+field('Significado da nota 10','data-key="maxLabel" maxlength="80"',q.maxLabel)+'</div></details>':'')+
        (type==='scale'||type==='faces'?'<label>Interpretação da pontuação<select data-key="direction">'+options([['positive','Nota maior é melhor'],['inverse','Nota menor é melhor']],q.direction||'positive')+'</select></label>':'')+
        '<label class="check-label"><input id="question-required-'+i+'" type="checkbox" data-key="required" '+(q.required?'checked':'')+'> Resposta obrigatória</label>'+advanced+
        (bankOnly?'':'<div class="actions">'+button('Subir','up',i===0?'disabled':'')+button('Descer','down',i===questions.length-1?'disabled':'')+
        button('Remover pergunta','remove','data-remove-question="'+i+'"')+button('Salvar no banco','save-bank')+'</div>')+'</section>';
    }).join('');
    if(!bankOnly) lookup('#question-add').disabled=questions.length>=60;
    bankList(); preview();
    if(focusIndex!=null) lookup('#question-title-'+focusIndex)?.focus();
  }
  function addQuestion(candidate) {
    const hasBlank=questions.length===1 && !questions[0].title.trim() && !questions[0].name && !questions[0].code;
    if(bankOnly && !hasBlank && !confirm('Substituir a pergunta deste rascunho pelo modelo escolhido?')) return;
    if(bankOnly) questions=[{...structuredClone(candidate),id:questions[0].id}];
    else if(hasBlank && candidate.title) questions=[structuredClone(candidate)];
    else {
      if(questions.some(q=>q.id===candidate.id)) return toast('Esta pergunta já está no modelo.');
      if(questions.length>=60) return toast('Use até 60 perguntas.');
      questions.push(structuredClone(candidate));
    }
    remember(); renderQuestions(questions.length-1);
  }
  function syncInput(e) {
    const el=e.target;
    if(el.id==='question-bank-search'){bankList();return;}
    const section=el.closest('[data-question]');
    if(section){
      const item=questions[Number(section.dataset.question)], key=el.dataset.key, face=el.closest('[data-face]');
      if(face && el.dataset.faceKey) item.faces[Number(face.dataset.face)][el.dataset.faceKey]=el.value;
      else if(key==='type'){
        const type=el.value;
        item.type=type==='faces'?'choice':type;
        if(type==='faces'){item.visual='faces'; item.faces??=structuredClone(defaultFaces);}
        else delete item.visual;
        renderQuestions();
      } else if(key==='required') item.required=el.checked;
      else if(key==='options') item.options=el.value.split('\n');
      else if(key) item[key]=el.value;
    }
    remember(); preview();
  }
  form.addEventListener('input',e=>{if(e.target.tagName!=='SELECT')syncInput(e);});
  form.addEventListener('change',e=>{if(e.target.tagName==='SELECT')syncInput(e);});
  async function storeInBank(source) {
    ensureCurrent();
    const question=prepareQuestion(source), others=bank().filter(q=>q.id!==question.id), used=new Set(others.map(q=>normalCode(q.code)).filter(Boolean));
    if(source.code && !question.code) throw Error('Use letras ou números no código da pergunta.');
    if(question.code && used.has(question.code)) throw Error('Este código já está em uso no banco.');
    question.code=question.code||availableCode(question.name||question.title,used);
    await saveBankQuestion(question);
    source.code=question.code;
  }
  form.addEventListener('click',async e=>{
    const b=e.target.closest('[data-q-action]');
    if(!b || b.disabled) return;
    const action=b.dataset.qAction, section=b.closest('[data-question]'), i=Number(section?.dataset.question);
    if(action==='add') return addQuestion(fresh());
    if(action==='preset') return addQuestion(QUESTION_PRESETS[Number(b.dataset.index)]);
    if(action==='from-bank'){
      const q=bank().find(q=>q.id===b.dataset.qId);
      if(q) addQuestion(q);
      return;
    }
    const item=questions[i];
    if(!item) return;
    if(action==='save-bank'){
      b.disabled=true;
      try{await storeInBank(item); remember(); renderQuestions(); toast('Pergunta salva no banco.');}
      catch(error){toast(error.message);}
      finally{if(b.isConnected)b.disabled=false;}
      return;
    }
    let nextFocus=i;
    if(action==='remove'){questions.splice(i,1);nextFocus=Math.min(i,questions.length-1);}
    if(action==='up'||action==='down'){
      nextFocus=i+(action==='up'?-1:1);
      [questions[i],questions[nextFocus]]=[questions[nextFocus],questions[i]];
    }
    if(action==='add-face') item.faces.push({emoji:'🙂',label:'',score:0});
    if(action==='remove-face') item.faces.splice(Number(b.closest('[data-face]').dataset.face),1);
    remember();renderQuestions(nextFocus);
  });
  renderQuestions();
}
