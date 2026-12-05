import {openQuestionnaireBuilder} from './questionnaire-builder.js';
import {createQuestionnaireDashboard} from './questionnaire-dashboard.js';
import {NUTRI_QUESTIONNAIRE_TEMPLATES} from './questionnaire-templates.js';

export function createQuestionnaireWorkspace(H,P) {
  const {state,esc,modal,toast,uid,today}=H;
  const resources=()=>P.resources('questionnaire');
  const models=()=>resources().filter(r=>!r.data.bankQuestion);
  const bank=()=>resources().filter(r=>r.data.bankQuestion&&r.data.questions?.length===1);
  const scope=()=>[state().demo?'demo':state().user?.id,state().clinic?.id].join(':');
  function editor(existing,options={}) {
    const owner=scope(), epoch=H.sessionEpoch?.();
    const isCurrent=()=>state().role==='nutri'&&owner===scope()&&epoch===H.sessionEpoch?.();
    const check=()=>{if(!isCurrent())throw Error('O consultório mudou. Reabra o editor.');};
    check();
    const versions=new Map(bank().map(r=>[r.data.questions[0].id,r.version]));
    return openQuestionnaireBuilder({
      ...options,existing:existing&&structuredClone(existing),scope:owner,isCurrent,esc,modal,uid,today,toast,
      listBank:()=>bank().map(r=>r.data.questions[0]),
      async saveModel(title,data,original) {
        check();
        if(original&&models().find(r=>r.id===original.id)?.version!==original.version)throw Error('O modelo foi alterado. Reabra a versão atual.');
        await P.saveResource('questionnaire',title,data,false,original);
      },
      async saveBankQuestion(question) {
        check();
        const row=bank().find(r=>r.data.questions[0].id===question.id);
        if(row?.version!==versions.get(question.id))throw Error('A pergunta mudou. Reabra o editor antes de salvar.');
        const title=(question.name||question.title).slice(0,200);
        await P.saveResource('questionnaire',title,{bankQuestion:true,questions:[question]},false,row);
        versions.set(question.id,bank().find(r=>r.data.questions[0].id===question.id)?.version);
      }
    });
  }
  function templateView() {
    const suggestions=NUTRI_QUESTIONNAIRE_TEMPLATES.map(t=>P.row(t.title,t.questions.length+' perguntas',P.btn('Usar modelo','questionnaire-preset',t.id,'small'))).join('');
    return P.card('Começar com um modelo',suggestions);
  }
  function bankView() {
    const items=bank().map(r=>{
      const q=r.data.questions[0];
      return P.row(q.name||q.title,[q.code,q.name?q.title:''].filter(Boolean).join(' · '),
        P.btn('Editar','questionnaire-bank-edit',r.id,'small')+P.btn('Arquivar','questionnaire-archive',r.id,'small ghost'));
    }).join('');
    return P.card('Banco de perguntas',items||P.empty('Salve uma pergunta para reutilizá-la em outros questionários.'),P.btn('+ Criar pergunta','questionnaire-bank-new','','small'));
  }
  const dashboard=createQuestionnaireDashboard(H,{...P,resources:models,bankView,templateView});
  function share(assignment) {
    if(!assignment||assignment.kind!=='questionnaire_assignment')throw Error('Selecione um envio do consultório.');
    if(state().demo)return modal('Acesso do paciente','<p>No consultório, este botão gera o link deste envio para o paciente abrir com a própria conta.</p>');
    const url=new URL('./',location.href);
    url.search=new URLSearchParams({entrar:'1',perfil:'patient',reminder:'forms'}).toString();
    url.hash='form-'+assignment.id;
    modal('Compartilhar questionário','<p>O paciente entra na própria conta e vê este envio.</p><label>Link do questionário<input id="questionnaire-access" readonly value="'+esc(url.href)+'"></label><div class="actions"><button class="btn" id="questionnaire-copy">Copiar link</button><a class="btn" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text='+encodeURIComponent('Abra seu questionário no Torque Nutri com sua conta. '+url.href)+'">Compartilhar pelo WhatsApp</a></div>');
    const link=document.getElementById('questionnaire-access');
    document.getElementById('questionnaire-copy').onclick=async()=>{
      try{await navigator.clipboard.writeText(link.value);toast('Link copiado.');}
      catch{link.focus();link.select();toast('Selecione e copie o link.');}
    };
  }
  function act(action,id) {
    if(state().role!=='nutri')throw Error('Entre pela área da nutricionista.');
    const resource=resources().find(r=>r.id===id);
    if(action==='questionnaire-bank-new')return editor(null,{bankOnly:true});
    if(action==='questionnaire-bank-edit'&&resource?.data.bankQuestion)return editor(null,{bankOnly:true,bankQuestion:resource.data.questions[0],bankVersion:resource.version});
    if(action==='questionnaire-preset') {
      const preset=NUTRI_QUESTIONNAIRE_TEMPLATES.find(t=>t.id===id);
      if(preset)return editor(null,{preset});
    }
    if(action==='questionnaire-duplicate'&&resource&&!resource.data.bankQuestion)return editor(null,{preset:{...structuredClone(resource.data),id:'copy-'+id+'-v'+resource.version,title:('Cópia de '+resource.title).slice(0,200)}});
    if(action==='questionnaire-share')return share(state().records.find(r=>r.id===id));
    if(action==='questionnaire-archive'&&resource) {
      const ref=structuredClone(resource),owner=scope();
      const linked=()=>ref.data.bankQuestion&&models().some(m=>m.data.questions?.some(q=>q.id===ref.data.questions[0].id));
      if(linked())throw Error('Esta pergunta está em um modelo ativo. Remova-a do modelo antes de arquivar.');
      return modal('Arquivar '+(ref.data.bankQuestion?'pergunta':'modelo'),'<p>Arquivar <b>'+esc(ref.title)+'</b>? Os envios e as respostas anteriores continuam disponíveis no histórico.</p>',async()=>{
        if(state().role!=='nutri'||owner!==scope()||resources().find(r=>r.id===id)?.version!==ref.version||linked())throw Error('O item mudou. Confira a versão atual.');
        await P.saveResource('questionnaire',ref.title,{...ref.data,archived:true},false,ref);
      });
    }
    throw Error('Este item não está disponível no consultório.');
  }
  return {editor,act,view:dashboard.view,bind:dashboard.bind,selectPatient:dashboard.selectPatient};
}
