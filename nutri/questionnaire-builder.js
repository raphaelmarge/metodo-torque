import {questionnaireScaleMaximum} from './questionnaire-response.js';

export const QUESTION_PRESETS = [
  {id:'preset-disposicao',name:'Disposição',code:'DISPO',title:'Como está sua disposição hoje?',type:'scale',direction:'positive'},
  {id:'preset-sono',name:'Sono',code:'SONO',title:'Como foi a qualidade do seu sono?',type:'scale',direction:'positive'},
  {id:'preset-dor',name:'Dor',code:'DOR',title:'Qual foi a intensidade da dor?',type:'scale',direction:'inverse'},
  {id:'preset-recado',name:'Recado',code:'REC',title:'Tem algo que gostaria de contar à sua nutricionista?',type:'text'}
].map(q=>({...q,required:q.type!=='text'}));

const formats = [
  {id:'choice', label:'Múltipla escolha', symbol:'☷'},
  {id:'faces', label:'Emojis', symbol:'🙂'},
  {id:'scale', label:'Escala numérica', symbol:'↔'},
  {id:'text', label:'Discursiva', symbol:'Aa'}
];
const MAX_SCALE = 2147483647;
function scaleLimit(question) {
  if (typeof question.max !== 'string') return questionnaireScaleMaximum(question);
  return /^\d+$/.test(question.max) ? questionnaireScaleMaximum({max:Number(question.max)}) : null;
}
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

// Text, scale and choice retain the wire types used by existing models and responses.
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
      delete q.multiple;
      q.faces=(q.faces||[]).map(({label,emoji,score})=>{
        if(String(score??'').trim()==='' || !Number.isFinite(Number(score))) throw Error('Defina os pontos de cada carinha.');
        if(!String(emoji||'').trim() || !String(label||'').trim()) throw Error('Cada carinha precisa de um símbolo e um rótulo.');
        return {emoji:String(emoji).trim(),label:String(label).trim(),score:Number(score)};
      });
      if(q.faces.length<2) throw Error('Use pelo menos duas carinhas.');
      q.options=q.faces.map(f=>f.label);
    } else {
      delete q.faces; delete q.visual;
      q.options=(q.options||[]).map(value=>String(value).trim());
      if(q.multiple!==true) delete q.multiple;
    }
    if(!q.options.length || q.options.length>30 || q.options.some(s=>!s.length||s.length>300)) throw Error('Use de 1 a 30 opções de até 300 caracteres.');
    // Existing ordinary choice lists may contain repeated labels. Preserve their accepted snapshots.
    if((q.visual==='faces' || q.multiple) && new Set(q.options).size!==q.options.length) throw Error('Use um rótulo diferente para cada alternativa.');
  } else {
    delete q.visual; delete q.faces; delete q.options; delete q.multiple;
  }
  if(q.type==='scale'){
    q.max=scaleLimit(q);
    if(q.max===null) throw Error('Informe uma nota máxima inteira entre 1 e 2147483647.');
  } else { delete q.max; delete q.minLabel; delete q.maxLabel; }
  if(q.type==='scale' || q.visual==='faces') q.direction=q.direction==='inverse'?'inverse':'positive';
  else delete q.direction;
  return q;
}

function shortPreview(question,esc) {
  const title='<strong>'+esc(question.title||'Sua pergunta')+'</strong>';
  const line=html=>'<div class="q-preview-answers">'+html+'</div>';
  if(questionType(question)==='faces'){
    return title+line(question.faces.map(f=>'<span class="pill">'+esc(f.emoji)+' '+esc(f.label)+'</span>').join(''));
  }
  if(question.type==='scale'){
    const max=scaleLimit(question);
    if(max===null) return title+'<p class="sub">Defina a nota máxima para visualizar a escala.</p>';
    const control=max<=10 ? line(Array.from({length:max+1},(_,i)=>'<span class="pill">'+i+'</span>').join('')) :
      '<div class="q-preview-writing">Nota de 0 a '+max+'</div>';
    const labels=[question.minLabel && '0 · '+esc(question.minLabel),question.maxLabel && max+' · '+esc(question.maxLabel)].filter(Boolean).join(' / ');
    return title+control+(labels?'<small>'+labels+'</small>':'');
  }
  if(question.type==='choice'){
    const items=(question.options||[]).map((label,index)=>'<span class="q-preview-choice"><span aria-hidden="true">'+(question.multiple?'☐':'○')+'</span> '+esc(label||'Alternativa '+(index+1))+'</span>');
    return title+'<small>'+(question.multiple?'Selecione uma ou mais opções':'Selecione uma opção')+'</small>'+line(items.join(''));
  }
  return title+'<div class="q-preview-writing">Escreva sua resposta…</div>';
}

export function openQuestionnaireBuilder({existing,uid,esc,today,modal,scope,listBank,saveBankQuestion,saveModel,toast,preset,bankOnly=false,bankQuestion,bankVersion=0,isCurrent=()=>true}) {
  function ensureCurrent() {
    if(!isCurrent()) throw Error('A conta ou o contexto mudou. Abra o editor novamente.');
  }
  const fresh=()=>({id:uid(),title:'',type:'text',required:true});
  const data=existing?.data||preset||{};
  const initial=bankOnly?[bankQuestion||fresh()]:(data.questions??[fresh()]);
  const draftId=bankOnly?'bank:'+(bankQuestion?.id||'new'):'model:'+(existing?.id||preset?.id||preset?.title||'new');
  const key='torque-nutri-questionnaire-draft:'+scope+':'+draftId+':'+(existing?.version||bankVersion||0);
  let saved;
  try {saved=JSON.parse(sessionStorage.getItem(key)||'null');} catch {}
  const questions=structuredClone(Array.isArray(saved?.questions)?saved.questions:initial);
  let active=Math.max(0,Math.min(questions.length-1,Number(saved?.active)||0));
  const button=(label,action,attrs='')=>'<button type="button" class="btn small" data-q-action="'+action+'" '+attrs+'>'+label+'</button>';
  const field=(label,attrs,value)=>'<label>'+label+'<input '+attrs+' value="'+esc(value??'')+'"></label>';
  const sourceTools='<details class="q-editor-tools"><summary>Usar uma pergunta pronta</summary><div class="actions">'+
    QUESTION_PRESETS.map((p,i)=>button(esc(p.name),'preset','data-index="'+i+'"')).join('')+'</div></details>'+
    (bankOnly?'':'<details class="q-editor-tools"><summary>Banco de perguntas do consultório</summary><label>Buscar pergunta<input type="search" id="question-bank-search"></label><div id="question-bank-list"></div></details>');
  const schedule='<details class="q-editor-tools"><summary>Data e repetição</summary><div class="form-grid">'+
    field('Disponível a partir de','id="x-availableOn" type="date" required',saved?.availableOn??data.availableOn??today())+
    field('Intervalo em dias (0 para envio único)','id="x-intervalDays" type="number" min="0" max="365" step="1" required',saved?.intervalDays??data.intervalDays??0)+'</div></details>';
  const body=(bankOnly?'':field('Nome do questionário','id="x-title" required maxlength="200" placeholder="Ex.: Check-in semanal"',saved?.title??existing?.title??preset?.title??''))+
    '<div class="q-editor-layout"><div class="q-editor-outline" id="question-outline"></div><div id="question-builder"></div></div>'+
    (!bankOnly?button('+ Adicionar pergunta','add','id="question-add"'):'')+sourceTools+
    (bankOnly?'':schedule+'<details id="questionnaire-preview"><summary>Prévia do questionário completo</summary><div id="question-preview-body"></div></details>');
  modal(bankOnly?'Pergunta do banco':existing?'Editar questionário':'Criar questionário',body,async()=>{
    ensureCurrent();
    if(bankOnly){
      await storeInBank(questions[0]);
    }else{
      if(!questions.length||questions.length>60)throw Error('Use entre 1 e 60 perguntas.');
      const prepared=questions.map((question,i)=>{
        try {return prepareQuestion(question);}
        catch(error){active=i;draw();throw Error('Pergunta '+(i+1)+' · '+error.message);}
      });
      if(new Set(prepared.map(q=>q.id)).size!==prepared.length)throw Error('Cada pergunta deve aparecer uma única vez no modelo.');
      const title=lookup('#x-title').value.trim(),availableOn=lookup('#x-availableOn').value,intervalDays=Number(lookup('#x-intervalDays').value);
      if(!title||title.length>200)throw Error('Informe um nome de até 200 caracteres.');
      if(!availableOn||!Number.isInteger(intervalDays)||intervalDays<0||intervalDays>365)throw Error('Confira a data e a repetição do questionário.');
      await saveModel(title,{...existing?.data,questions:prepared,availableOn,intervalDays},existing);
    }
    try {sessionStorage.removeItem(key);} catch {}
  });
  const form=document.getElementById('modal-form'), lookup=selector=>form.querySelector(selector);
  form.querySelector('button[type="submit"]').textContent=bankOnly?'Salvar no banco':'Salvar modelo';
  const bank=()=>listBank()||[];
  function remember() {
    const next={questions,active};
    if(!bankOnly) Object.assign(next,{title:lookup('#x-title').value,availableOn:lookup('#x-availableOn').value,intervalDays:lookup('#x-intervalDays').value});
    try {sessionStorage.setItem(key,JSON.stringify(next));} catch {}
  }
  function bankList(){
    if(bankOnly)return;
    const term=lookup('#question-bank-search').value.trim().toLocaleLowerCase('pt-BR');
    const entries=bank().filter(q=>[q.name,q.title,q.code].some(s=>String(s||'').toLocaleLowerCase('pt-BR').includes(term)));
    lookup('#question-bank-list').innerHTML=entries.map(q=>{
      const included=questions.some(item=>item.id===q.id);
      return '<div class="patient-row"><div class="grow"><b>'+esc(q.name||q.title)+'</b>'+(q.name?'<small>'+esc(q.title)+'</small>':'')+'</div>'+
        button(included?'Incluída':'Adicionar','from-bank','data-q-id="'+esc(q.id)+'" '+(included?'disabled':''))+'</div>';
    }).join('')||'<p class="sub">'+(term?'Nenhuma pergunta encontrada.':'Nenhuma pergunta salva no banco.')+'</p>';
  }
  function formatsMarkup(type) {
    return '<fieldset class="q-format-picker"><legend>Formato da resposta</legend><div class="q-format-grid">'+formats.map(f=>
      '<button type="button" class="q-format-button" data-q-action="format" data-format="'+f.id+'" aria-pressed="'+(type===f.id)+'">'+
      '<span class="q-format-symbol" aria-hidden="true">'+f.symbol+'</span><span>'+f.label+'</span></button>').join('')+'</div></fieldset>';
  }
  function choiceFields(q){
    return '<label>Quantas opções o paciente pode marcar?<select class="q-choice-mode" data-key="multiple"><option value="one" '+(!q.multiple?'selected':'')+'>Uma opção</option><option value="many" '+(q.multiple?'selected':'')+'>Uma ou mais opções</option></select></label>'+
      '<fieldset class="q-alternatives"><legend>Alternativas</legend>'+q.options.map((option,j)=>
        '<div class="q-option-row">'+field('Alternativa '+(j+1),'data-option-index="'+j+'" required maxlength="300" placeholder="Escreva uma opção"',option)+
        button('Remover','remove-option','data-index="'+j+'" aria-label="Remover alternativa '+(j+1)+'" '+(q.options.length<=1?'disabled':''))+'</div>').join('')+
      button('+ Alternativa','add-option',q.options.length>=30?'disabled':'')+'</fieldset>';
  }
  function faceFields(q) {
    return '<fieldset class="q-alternatives"><legend>Opções de emoji</legend>'+q.faces.map((f,j)=>
      '<div class="q-face-row" data-face="'+j+'">'+field('Emoji '+(j+1),'data-face-key="emoji" maxlength="16" required',f.emoji)+
      field('Significado','data-face-key="label" maxlength="80" required',f.label)+
      button('Remover','remove-face','data-index="'+j+'" aria-label="Remover emoji '+(j+1)+'" '+(q.faces.length<=2?'disabled':''))+'</div>').join('')+
      button('+ Emoji','add-face',q.faces.length>=30?'disabled':'')+'</fieldset>';
  }
  function scoreFields(q,type) {
    const direction='<label>Interpretação da pontuação<select data-key="direction"><option value="positive" '+(q.direction!=='inverse'?'selected':'')+'>Nota maior é melhor</option><option value="inverse" '+(q.direction==='inverse'?'selected':'')+'>Nota menor é melhor</option></select></label>';
    if(type==='scale')return '<div class="form-grid">'+field('Significado do zero (opcional)','data-key="minLabel" maxlength="80"',q.minLabel)+
      field('Significado da nota máxima (opcional)','data-key="maxLabel" maxlength="80"',q.maxLabel)+'</div>'+direction;
    if(type==='faces')return '<div class="q-face-scores">'+q.faces.map((f,j)=>'<div data-score-index="'+j+'">'+
      field('Pontos de <span data-score-caption="'+j+'">'+esc(f.emoji)+' '+esc(f.label)+'</span>','data-face-key="score" type="number" step="any" required',f.score)+'</div>').join('')+'</div>'+direction;
    return '';
  }
  function drawOutline(){
    const outline=lookup('#question-outline');
    outline.hidden=bankOnly||questions.length<2;
    if(outline.hidden){outline.innerHTML='';return;}
    const options=questions.map((item,i)=>'<option value="'+i+'" '+(i===active?'selected':'')+'>'+(i+1)+' · '+esc(item.title||'Nova pergunta')+'</option>').join('');
    outline.innerHTML='<label class="q-mobile-selector">Ir para a pergunta<select id="question-jump">'+options+'</select></label>'+'<div class="q-step-list" role="group" aria-label="Perguntas do modelo">'+questions.map((q,i)=>
      '<button type="button" class="q-step" data-q-action="select-question" data-index="'+i+'" aria-pressed="'+(i===active)+'">'+
      '<span>'+String(i+1)+'</span><span data-step-title="'+i+'">'+esc(q.title||'Nova pergunta')+'</span></button>').join('')+'</div>';
  }
  function preview(){
    const q=questions[active], current=lookup('#active-question-preview');
    if(q&&current)current.innerHTML=shortPreview(q,esc);
    const all=lookup('#questionnaire-preview');
    if(all?.open)lookup('#question-preview-body').innerHTML=questions.map(item=>'<section class="q-preview">'+shortPreview(item,esc)+'</section>').join('');
  }
  function draw(){
    const q=questions[active], builder=lookup('#question-builder');
    drawOutline();bankList();
    if(!bankOnly)lookup('#question-add').disabled=questions.length>=60;
    if(!q){builder.innerHTML='';preview();return;}
    const type=questionType(q);
    const reorder=bankOnly?'':'<div class="actions q-editor-footer">'+button('Subir','up',active===0?'disabled':'')+
      button('Descer','down',active===questions.length-1?'disabled':'')+button('Remover pergunta','remove','data-remove-question="'+active+'"')+'</div>';
    builder.innerHTML='<section class="q-active-editor" data-question="'+active+'"><h3>Pergunta '+(active+1)+(questions.length>1?' de '+questions.length:'')+'</h3>'+
      '<label>Pergunta para o paciente<textarea id="question-title-'+active+'" data-key="title" maxlength="300" rows="2" placeholder="O que deseja perguntar?" required>'+esc(q.title)+'</textarea></label>'+
      formatsMarkup(type)+(type==='choice'?choiceFields(q):type==='faces'?faceFields(q):type==='scale'?
        '<div class="q-scale-range">'+field('Início da escala','type="number" readonly',0)+field('Valor máximo','data-key="max" id="question-max-'+active+'" aria-label="Valor máximo" type="number" min="1" max="'+MAX_SCALE+'" step="1" inputmode="numeric" required',q.max??10)+'</div>':'')+
      '<label class="check-label"><input id="question-required-'+active+'" data-key="required" type="checkbox" '+(q.required?'checked':'')+'>Resposta obrigatória</label>'+
      '<div class="q-preview"><h4>Prévia do paciente</h4><div id="active-question-preview"></div></div>'+
      '<details class="q-editor-tools" data-q-advanced><summary>Configurações da pergunta</summary>'+scoreFields(q,type)+
      '<div class="form-grid">'+field('Nome curto','data-key="name" maxlength="80"',q.name)+field('Código','data-key="code" maxlength="5" placeholder="Automático no banco"',q.code)+'</div>'+
      (bankOnly?'':button('Salvar no banco','save-bank'))+'</details>'+reorder+'</section>';
    preview();
  }
  function chooseFormat(q,type){
    if(type===questionType(q))return;
    if(type==='faces'){
      q.type='choice';q.visual='faces';q.faces??=structuredClone(defaultFaces);
    }else{
      if(type==='choice'){
        q.options??=q.visual==='faces'?q.faces.map(f=>f.label):['',''];
      }
      delete q.visual;
      q.type=type;
    }
    if(type==='scale')q.max??=10;
  }
  function addQuestion(candidate) {
    const blank=questions.length===1&&!questions[0].title.trim()&&!questions[0].name&&!questions[0].code;
    if(bankOnly&&!blank&&!confirm('Substituir a pergunta deste rascunho?'))return;
    if(bankOnly){questions[0]={...structuredClone(candidate),id:questions[0].id};active=0;}
    else if(blank&&candidate.title){questions[0]=structuredClone(candidate);active=0;}
    else{
      if(questions.some(q=>q.id===candidate.id))return toast('Esta pergunta já está no modelo.');
      if(questions.length>=60)return toast('Use até 60 perguntas.');
      questions.push(structuredClone(candidate));active=questions.length-1;
    }
    remember();draw();lookup('[data-key="title"]')?.focus();
  }
  async function storeInBank(source) {
    ensureCurrent();
    const q=prepareQuestion(source),used=new Set(bank().filter(item=>item.id!==q.id).map(item=>normalCode(item.code)).filter(Boolean));
    if(source.code&&!q.code)throw Error('Use letras ou números no código da pergunta.');
    if(q.code&&used.has(q.code))throw Error('Este código já está em uso no banco.');
    q.code=q.code||availableCode(q.name||q.title,used);
    await saveBankQuestion(q);
    source.code=q.code;
  }
  function syncInput(event){
    const el=event.target;
    if(el.id==='question-bank-search'){bankList();return;}
    if(el.id==='question-jump'){
      active=Number(el.value);remember();draw();lookup('#question-jump').focus({preventScroll:true});return;
    }
    const q=questions[active];
    if(q&&el.closest('[data-question]')){
      if(el.dataset.optionIndex!==undefined)q.options[Number(el.dataset.optionIndex)]=el.value;
      else if(el.dataset.faceKey){
        const row=el.closest('[data-face],[data-score-index]'), index=Number(row.dataset.face??row.dataset.scoreIndex);
        q.faces[index][el.dataset.faceKey]=el.value;
        const caption=lookup('[data-score-caption="'+index+'"]');
        if(caption)caption.textContent=q.faces[index].emoji+' '+q.faces[index].label;
      }else if(el.dataset.key==='multiple')q.multiple=el.value==='many';
      else if(el.dataset.key==='required')q.required=el.checked;
      else if(el.dataset.key)q[el.dataset.key]=el.value;
      const label=lookup('[data-step-title="'+active+'"]');
      if(label&&el.dataset.key==='title'){
        label.textContent=q.title||'Nova pergunta';
        lookup('#question-jump').options[active].textContent=(active+1)+' · '+label.textContent;
      }
    }
    remember();preview();
  }
  form.addEventListener('input',e=>{if(e.target.tagName!=='SELECT')syncInput(e);});
  form.addEventListener('change',e=>{if(e.target.tagName==='SELECT')syncInput(e);});
  const fullPreview=lookup('#questionnaire-preview');
  if(fullPreview)fullPreview.ontoggle=preview;
  form.addEventListener('click',async event=>{
    const b=event.target.closest('[data-q-action]');
    if(!b||b.disabled)return;
    const action=b.dataset.qAction, index=Number(b.dataset.index),q=questions[active];
    if(action==='add')return addQuestion(fresh());
    if(action==='preset')return addQuestion(QUESTION_PRESETS[index]);
    if(action==='from-bank'){const item=bank().find(item=>item.id===b.dataset.qId);if(item)addQuestion(item);return;}
    if(!q)return;
    if(action==='save-bank'){
      b.disabled=true;
      try{await storeInBank(q);remember();draw();toast('Pergunta salva no banco.');}
      catch(error){toast(error.message);}
      finally{if(b.isConnected)b.disabled=false;}
      return;
    }
    if(action==='format')chooseFormat(q,b.dataset.format);
    else if(action==='select-question')active=index;
    else if(action==='remove'){questions.splice(active,1);active=Math.max(0,Math.min(active,questions.length-1));}
    else if(action==='up'||action==='down'){
      const destination=active+(action==='up'?-1:1);
      [questions[active],questions[destination]]=[questions[destination],q];active=destination;
    }else if(action==='add-face')q.faces.push({emoji:'🙂',label:'',score:0});
    else if(action==='remove-face')q.faces.splice(index,1);
    else if(action==='add-option')q.options.push('');
    else if(action==='remove-option')q.options.splice(index,1);
    remember();draw();
    if(action==='format')lookup('[data-format="'+b.dataset.format+'"]')?.focus({preventScroll:true});
    if(action==='add-face')lookup('[data-face="'+(q.faces.length-1)+'"] [data-face-key="emoji"]')?.focus();
    if(action==='add-option')lookup('[data-option-index="'+(q.options.length-1)+'"]')?.focus();
    if(action==='select-question')lookup('[data-key="title"]')?.focus();
  });
  draw();
}
