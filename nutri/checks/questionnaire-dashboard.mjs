import test from 'node:test';
import assert from 'node:assert/strict';
import {createQuestionnaireDashboard, questionnaireSeries, questionnaireWeek} from '../questionnaire-dashboard.js';

const monday = '2026-11-30';
const latest = '2026-12-02T19:00:00Z';
const scale = {id: 'energy', title: 'Como esteve sua disposição?', type: 'scale', direction: 'positive'};
const faces = {id: 'comfort', title: 'Como foi sua refeição?', type: 'choice', visual: 'faces', direction: 'inverse',
  options: ['Leve', 'Difícil'], faces: [{label: 'Leve', score: 0}, {label: 'Difícil', score: 5}]};
function response(id, questions = [scale, faces], answers = {energy: 4, comfort: 'Leve'}, extra = {}) {
  return {id, patient_id: 'a', kind: 'form_response', version: 1, title: 'Questionário A', created_at: latest,
    data: {assignmentId: 'assn1', assignmentVersion: 1, period: monday, questions, answers}, ...extra};
}
function assignment(id, availableOn, intervalDays = 0) {
  return {id, kind: 'questionnaire_assignment', patient_id: 'a', version: 1, title: 'Questionário A',
    data: {availableOn, intervalDays, questions: [scale]}, created_at: availableOn + 'T17:00:00Z'};
}

test('A semana usa segunda-feira no fuso do consultório e considera cada paciente, versão e período do envio', () => {
  const recurring = assignment('assn1', '2026-11-23', 7);
  const once = assignment('once', '2026-11-01');
  const later = assignment('later', '2026-12-05');
  const records = [
    response('from-sunday', [], {}, {created_at: '2026-11-30T01:30:00Z', data: {assignmentId: 'assn1', assignmentVersion: 1, period: '2026-11-23'}}),
    response('wrong-patient', [], {}, {patient_id: 'b'}),
    response('wrong-version', [], {}, {data: {assignmentId: 'assn1', assignmentVersion: 2, period: monday}}),
    response('old-one-off', [], {}, {created_at: '2026-11-02T03:20:00Z', data: {assignmentId: 'once', assignmentVersion: 1, period: 'once'}})
  ];
  const result = questionnaireWeek([recurring, once, later], records, '2026-12-02');
  assert.equal(result.start, monday);
  assert.deepEqual(result.pending.map(x => [x.row.id, x.available]), [['assn1', monday]]);
  assert.deepEqual(result.received.map(x => x.id).sort(), ['wrong-patient', 'wrong-version']);
  assert.equal(questionnaireWeek([recurring], [...records, response('done')], '2026-12-02').pending.length, 0);
  assert.equal(questionnaireWeek([{...once, created_at: '2026-11-11T20:00:00Z'}], [], '2026-12-02').pending[0].available, '2026-11-11');
});

test('A evolução usa a definição preservada, ordena valores e separa pacientes, identidades e sentidos', () => {
  const first = response('first', [scale, faces], {energy: 0, comfort: 'Difícil'}, {created_at: '2026-11-24T20:00:00Z'});
  const second = response('second');
  const reverse = response('opposite', [{...scale, direction: 'inverse'}], {energy: 1});
  const unrelated = response('different-id', [{...scale, id: 'other-id'}], {'other-id': 0});
  const newWeights = response('different-faces', [{...faces, faces: [{label:'Leve', score: 1}, {label:'Difícil', score: 5}]}], {comfort:'Leve'});
  const unrelatedTitle = response('different-question', [{...scale, title: 'Como esteve seu sono?'}], {energy: 2});
  const differentUnit = response('different-unit', [{...scale, unit:'kg'}], {energy: 2});
  const differentLabels = response('different-labels', [{...scale, minLabel:'Excelente',maxLabel:'Péssima'}], {energy: 2});
  const text = response('text', [{...scale, type: 'text'}], {energy:'3'});
  const blank = response('blank', [scale], {energy:null});
  const shorter = response('shorter', [{...scale, max:5}], {energy:4});
  const records = [first, second, reverse, unrelated, unrelatedTitle, differentUnit, differentLabels, shorter, newWeights, text, blank, {...second, patient_id: 'b'}];
  assert.deepEqual(questionnaireSeries(records, 'a').map(group => [group.question.id, group.samples.map(s => s.value)]),
    [['energy', [4, 0]], ['comfort', [0, 5]]]);
  assert.deepEqual(questionnaireSeries(records, 'b'), []);
  assert.deepEqual(questionnaireSeries(records, ''), []);
  assert.equal(records[0], first);
});

test('A escala legada preserva zero e compara somente observações legadas compatíveis', () => {
  const legacy = {...scale};
  delete legacy.direction;
  const records = [response('a', [legacy], {energy: 0}), response('b', [legacy], {energy: 8}), response('c', [scale], {energy: 7})];
  assert.deepEqual(questionnaireSeries(records, 'a')[0].samples.map(s => s.value), [8, 0]);
});

test('Painel limita os dados à carteira do consultório, protege o filtro entre contas e sinaliza leitura incompleta', () => {
  const state = {role:'nutri', clinic:{id:'clinic'}, user:{id:'one'}, patients:[
    {id:'a', clinic_id:'clinic', name:'Ana'}, {id:'b', clinic_id:'clinic', name:'Bruna'}, {id:'outside', clinic_id:'other', name:'Outro'}
  ], records:[response('a'), response('b', [], {}, {title:'Bruna respondeu', patient_id:'b'}),
    response('outside', [], {}, {title:'Outra clínica', patient_id:'outside'}),
    response('archived', [], {}, {title:'Resposta arquivada', data:{archived:true}})]};
  const join = (...parts) => parts.join(' ');
  const dashboard = createQuestionnaireDashboard({state:()=>state, esc:String, heading:join},
    {btn:join, card:join, row:join, empty:String, resources:()=>[]});
  dashboard.selectPatient('b');
  assert.match(dashboard.view(), /Bruna respondeu/);
  assert.doesNotMatch(dashboard.view(), /Questionário A|Outra clínica|Resposta arquivada/);
  state.user.id = 'two';
  assert.doesNotMatch(dashboard.view(), /Bruna respondeu|Questionário A/);
  dashboard.selectSection('history');
  assert.match(dashboard.view(), /Questionário A/);
  state.loadError = true;
  assert.match(dashboard.view(), /Atualize para carregar/);
  assert.doesNotMatch(dashboard.view(), /Bruna respondeu/);
  state.role = 'patient';
  assert.equal(dashboard.view(), '');
});

test('Abas alternam a tarefa ativa e escalas com máximos diferentes têm históricos separados', () => {
  const scaled = (value, max, day) => response('id-' + day, [{...scale, max}], {energy:value}, {created_at:'2026-12-0' + day + 'T12:00:00Z'});
  const records = [scaled(0,5,1), scaled(5,5,2), scaled(19,20,3), scaled(20,20,4)];
  assert.deepEqual(questionnaireSeries(records, 'a').map(group => group.samples.map(item=>item.value)), [[20,19],[5,0]]);
  const state = {role:'nutri', clinic:{id:'c'}, patients:[{id:'a',name:'Ana'}], records};
  const join = (...parts) => parts.join(' ');
  const dashboard = createQuestionnaireDashboard({state:()=>state, esc:String, heading:join},
    {btn:join, card:join, row:join, empty:String, resources:()=>[], templateView:()=>'Modelos sugeridos',
      bankView:()=>'Pergunta guardada no banco'});
  assert.match(dashboard.view(), /Modelos sugeridos/);
  assert.doesNotMatch(dashboard.view(), /Pergunta guardada no banco|4 de 5|Aguardando resposta/);
  dashboard.selectSection('bank');
  assert.match(dashboard.view(), /Pergunta guardada no banco/);
  assert.doesNotMatch(dashboard.view(), /Modelos sugeridos|Aguardando resposta/);
  dashboard.selectSection('sent');
  assert.match(dashboard.view(), /Aguardando resposta/);
  assert.doesNotMatch(dashboard.view(), /Pergunta guardada no banco/);
  dashboard.selectPatient('a');
  assert.match(dashboard.view(), /20\/20/);
  assert.match(dashboard.view(), /5\/5/);
});
