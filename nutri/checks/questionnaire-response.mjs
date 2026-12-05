import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../questionnaire-response.js', import.meta.url));
const {questionnaireAnswerScore, questionnaireResponseSummary, questionnaireSnapshotMarkup, openQuestionnaireResponse} =
  await import('data:text/javascript;base64,' + source.toString('base64'));
const esc = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const scale = {id: 'dose', title: 'Intensidade?', type: 'scale', required: true, direction: 'inverse', minLabel: 'Nenhuma', maxLabel: 'Alta'};
const faces = {id: 'disposicao', title: 'Como se sentiu?', type: 'choice', visual: 'faces', direction: 'positive', required: true,
  options: ['Baixa', 'Neutra', 'Boa'], faces: [{label: 'Baixa', emoji: '😞', score: -2}, {label: 'Neutra', emoji: '😐', score: 0}, {label: 'Boa', emoji: '🙂', score: 2}]};
const free = {id: 'rotina', type: 'text', title: 'Sua rotina'};
const choice = {id: 'local', type: 'choice', title: 'Onde comeu?', options: ['Casa', 'Rua']};
const questions = [scale, faces, free, choice];

test('Soma pontos do envio com sinal e lê o sentido de cada escala na versão respondida', () => {
  const answers = {dose: 8, disposicao: 'Boa', rotina: '8', local: 'Casa'};
  const snapshot = {questions: structuredClone(questions), answers};
  assert.deepEqual(questionnaireResponseSummary(snapshot), {answered: 4, total: 4, scored: 2, points: -6, average: 6, attentionCount: 1, needsAttention: true});
  const edited = structuredClone(questions);
  edited[1].faces[2].score = 20;
  assert.equal(questionnaireResponseSummary(snapshot).points, -6);
  assert.equal(questionnaireResponseSummary({questions: edited, answers}).points, 12);
  assert.equal(questionnaireAnswerScore(faces, 'Neutra').points, 0);
  assert.equal(questionnaireAnswerScore(scale, 0).points, 0);
  assert.equal(questionnaireAnswerScore({...faces, direction: 'inverse'}, 'Baixa').points, 2);
});

test('Zero, omissão e respostas antigas continuam distintos', () => {
  const legacy = {type: 'scale', id: 'sono', title: 'Sono'};
  const data = {questions: [legacy, free, choice, scale], answers: {sono: 0, rotina: '  ', local: '', dose: null}};
  assert.deepEqual(questionnaireResponseSummary(data), {answered: 1, total: 4, scored: 0, points: null, average: null, attentionCount: 0, needsAttention: false});
  assert.equal(questionnaireAnswerScore(faces, 'Opção desconhecida'), null);
  assert.equal(questionnaireAnswerScore({...scale, direction: undefined}, 0), null);
  assert.equal(questionnaireAnswerScore(scale, 1.5), null);
  assert.equal(questionnaireAnswerScore(scale, 11), null);
  assert.equal(questionnaireAnswerScore({...scale, direction: 'positive'}, 3).attention, true);
  assert.equal(questionnaireAnswerScore(scale, 6).attention, true);
  assert.equal(questionnaireAnswerScore(scale, 5).attention, false);
  assert.equal(questionnaireAnswerScore({...scale,max:5}, 0).normalized, 10);
  assert.equal(questionnaireAnswerScore({...scale,max:5}, 4).points,-4);
  assert.equal(questionnaireAnswerScore({...scale,max:5}, 6),null);
  assert.equal(questionnaireAnswerScore({...scale,max:50}, 25).normalized, 5);
  assert.equal(questionnaireResponseSummary({questions:[choice],answers:{local:[]}}).answered,0);
  assert.equal(questionnaireAnswerScore({...faces, faces: faces.faces.map(f => ({...f, score: 2}))}, 'Boa').normalized, null);
  assert.equal(questionnaireResponseSummary({questions: [free], answers: {rotina: '0'}}).points, null);
});

test('Histórico e revisão diferenciam pergunta disponível de resposta, sem expor pontuação ao paciente', () => {
  const data = {questions, answers: {dose: 0, disposicao: 'Boa', rotina: '<texto>', local: ''}};
  const patient = questionnaireSnapshotMarkup(data, esc);
  assert.match(patient, /3 de 4/);
  assert.match(patient, /🙂 Boa/);
  assert.match(patient, /question-answer-value">0</);
  assert.match(patient, /&lt;texto&gt;/);
  assert.match(patient, /Sem resposta/);
  assert.doesNotMatch(patient, /Pontuação|Maior é melhor|Menor é melhor/);
  const review = questionnaireSnapshotMarkup(data, esc, {professional: true});
  assert.match(review, /Pontuação do envio 2/);
  assert.match(review, /Menor é melhor · 0 pontos/);
  const assignment = questionnaireSnapshotMarkup({questions}, esc);
  assert.match(assignment, /Nenhuma — Alta/);
  assert.match(assignment, /Casa · Rua/);
  assert.doesNotMatch(assignment, /respondidas|Sem resposta/);
});

test('Envio usa RPC existente, preserva rascunho em erro e respeita versão, período e destinatário', async t => {
  const selectedPlaces = {...choice, id:'varios', multiple:true, required:true};
  const extended = [...questions, {...scale, id:'longo', max:25}, selectedPlaces];
  const assignment = {id: 'daily', version: 3, patient_id: 'patient-1', visibility: 'patient',
    kind: 'questionnaire_assignment', title: 'Check-in', data: {questions: extended}};
  const state = {role: 'patient', selected: 'patient-1', user: {id: 'user-1'}, records: [assignment], demo: false};
  const values = new Map([['question-response-0', '0'], ['question-response-1', 'Baixa'], ['question-response-2', 'Olá'], ['question-response-3', ''], ['question-response-4', '25']]);
  const boxes = selectedPlaces.options.map(value => ({type:'checkbox', disabled:true, checked:true, value,
    setCustomValidity(message) {this.message = message;}}));
  const form = {button: {}, elements: {namedItem: key => key==='question-response-5' ? boxes : {disabled: true, value: values.get(key)}},
    querySelector() {return this.button;}, querySelectorAll(selector) {return selector.includes('question-response-5') ? boxes : [];}, addEventListener(_, fn) {this.oninput = fn;}};
  const storage = new Map(), key = 'torque-nutri-form:user-1:daily:3:once';
  globalThis.sessionStorage = {getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v), removeItem: k => storage.delete(k)};
  globalThis.document = {getElementById: () => form};
  t.after(() => {delete globalThis.sessionStorage; delete globalThis.document;});
  let submit, body, rpcError = true, requests = [], loads = 0, currentPeriod = 'once';
  const H = {state: () => state, esc, modal(_title, content, s) {body = content; submit = s;},
    database: () => ({rpc: async (fn, payload) => {requests.push([fn, payload]); return {error: rpcError};}}),
    errorCheck: result => {if (result.error) throw Error('Falha de rede');}, render() {}, toast() {}};
  const api = {period: () => currentPeriod, load: async () => {loads++;},
    saveRecord: async (kind, title, data, visibility, _existing, patientId) => state.records.push({kind,title,data,visibility,patient_id:patientId})};
  openQuestionnaireResponse(assignment, H, api);
  assert.match(body, /name="question-response-0" value="0" required/);
  assert.match(body, /Baixa/); assert.match(body, /Nenhuma — Alta/);
  assert.equal(form.button.textContent, 'Enviar respostas');
  assert.match(body, /type="number"[^>]*min="0" max="25"/);
  assert.match(body, /type="checkbox" name="question-response-5"/);
  boxes.forEach(box => box.checked=false); form.oninput();
  assert.match(boxes[0].message, /alternativa/);
  await assert.rejects(submit, /Preencha/);
  boxes.forEach(box => box.checked=true);
  values.set('question-response-4','26');
  await assert.rejects(submit, /de 0 a 25/);
  values.set('question-response-4','25');
  form.oninput();
  const expected = {dose: 0, disposicao: 'Baixa', rotina: 'Olá', local: '', longo:25, varios:['Casa','Rua']};
  assert.deepEqual(JSON.parse(storage.get(key)), expected);
  openQuestionnaireResponse(assignment, H, api);
  assert.match(body, /value="0" required checked/);
  assert.match(body, /value="Baixa" required checked/);
  assert.match(body, /name="question-response-5" value="Rua" checked/);
  await assert.rejects(submit, /rede/);
  assert(storage.has(key));
  rpcError = false;
  currentPeriod = 'outra-semana';
  await assert.rejects(submit, /mudou/);
  currentPeriod = 'once';
  state.selected = 'foreign';
  await assert.rejects(submit, /mudou/);
  state.selected = 'patient-1';
  assignment.version++;
  await assert.rejects(submit, /mudou/);
  assignment.version--;
  assert.equal(requests.length, 1);
  await submit();
  assert.equal(loads, 1);
  assert(!storage.has(key));
  assert.deepEqual(requests[1], ['submit_questionnaire', {p_record_id: 'daily', p_expected_version: 3, p_answers: expected}]);
  state.demo = true;
  openQuestionnaireResponse(assignment, H, api);
  await submit(); await submit();
  assert.equal(state.records.length, 2);
  assert.deepEqual(state.records[1].data, {assignmentId: 'daily', assignmentVersion: 3, questions: extended, answers: expected, period: 'once'});
  assert.notEqual(state.records[1].data.questions, extended);
  const history = questionnaireSnapshotMarkup(state.records[1].data, esc);
  assert.match(history, /25 de 25/);
  assert.match(history, /Casa · Rua/);
  values.set('question-response-2', 'Outra resposta');
  await assert.rejects(submit, /já foi respondido/);
  assert.equal(requests.length, 2);
  state.role = 'nutri';
  assert.throws(() => openQuestionnaireResponse(assignment, H, api), /indisponível/);
});

test('Migração amplia o RPC, preserva respostas antigas, permissões, isolamento e reenvio idempotente', async t => {
  const {createSnapshotDb} = await import('../../supabase/releases/nutri-consolidation/replay-snapshot.cjs');
  const db = await createSnapshotDb();
  t.after(() => db.close());
  const uid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const [clinician, patientUser, otherUser, clinic, patient] = [1, 2, 3, 11, 21].map(uid);
  const asUser = async user => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
    await db.exec('set role authenticated');
  };
  const submit = async (answers, version = 1) => (await db.query('select id,data from public.submit_questionnaire($1,$2,$3)',
    [assignment, version, answers])).rows[0];
  await db.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'n@example.test',now()),($2,'p@example.test',now()),($3,'o@example.test',now())", [clinician, patientUser, otherUser]);
  await db.query("insert into public.clinics(id,owner_id,name,professional_name) values ($1,$2,'Clínica fictícia','Nutri')", [clinic, clinician]);
  await db.query("insert into public.patients(id,clinic_id,clinician_id,user_id,name,email,invite_code,invite_expires_at) values ($1,$2,$3,$4,'Paciente fictício','p@example.test',null,null)", [patient, clinic, clinician, patientUser]);
  await asUser(clinician);
  let assignment = (await db.query("insert into public.patient_records(patient_id,clinician_id,created_by,kind,title,visibility,data) values ($1,$2,$2,'questionnaire_assignment','Acompanhamento','patient',$3) returning id", [patient, clinician, {questions, intervalDays: 0}])).rows[0].id;
  const answers = {dose: 0, disposicao: 'Neutra', rotina: '', local: 'Casa'};
  await asUser(patientUser);
  await assert.rejects(() => submit({...answers, disposicao: 'Fora das opções'}), {code: '22023'});
  await assert.rejects(() => submit({...answers, dose: null}), {code: '22023'});
  await assert.rejects(() => submit(answers, 2), {code: '40001'});
  const first = await submit(answers);
  assert.deepEqual(first.data, {assignmentId: assignment, assignmentVersion: 1, period: 'once', questions, answers});
  assert.equal(questionnaireResponseSummary(first.data).points, 0);
  assert.equal((await submit(answers)).id, first.id);
  await assert.rejects(() => submit({...answers, dose: 1}), {code: '22023'});
  // Keep one submitted legacy response and one pending assignment across the upgrade.
  await asUser(clinician);
  const assign = async definition => (await db.query(
    "insert into public.patient_records(patient_id,clinician_id,created_by,kind,title,visibility,data) values ($1,$2,$2,'questionnaire_assignment','Modelo de teste','patient',$3) returning id",
    [patient, clinician, {questions: definition, intervalDays: 0}]
  )).rows[0].id;
  const oldPending = await assign(questions);
  await db.exec('reset role');
  const validatorAccess = async () => (await db.query(
    "select proowner, proacl::text, prosecdef, provolatile, proconfig from pg_proc where oid='private.validate_questionnaire(jsonb,jsonb)'::regprocedure"
  )).rows[0];
  const accessBefore = await validatorAccess();
  const migration = await readFile(new URL('../../supabase/releases/nutri-questionnaires/supabase/migrations/20261205000100_nutri_questionnaire_formats.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  assert.deepEqual(await validatorAccess(), accessBefore);

  await asUser(patientUser);
  assert.deepEqual(await submit(answers), first);
  assignment = oldPending;
  await assert.rejects(() => submit({...answers, dose: 11}), {code: '22023'});
  assert.equal((await submit({...answers, dose: 10})).data.answers.dose, 10);

  const many = {...choice, multiple: true, required: true};
  const extended = [{...scale, max: 120}, faces, free, many, {...many, id: 'opcional', required: false}];
  const selection = {dose: 120, disposicao: 'Neutra', rotina: 'Lanche', local: ['Casa', 'Rua'], opcional: []};
  await asUser(clinician);
  assignment = await assign(extended);
  await asUser(patientUser);
  for (const dose of [121, -1, 1.5, '110']) {
    await assert.rejects(() => submit({...selection, dose}), {code: '22023'});
  }
  for (const local of [null, '', 'Casa', [], ['Casa','Casa'], ['Casa','Outra'], [1], [['Casa']], [{x:'Casa'}]]) {
    await assert.rejects(() => submit({...selection, local}), {code: '22023'});
  }
  await assert.rejects(() => submit({...selection, opcional: ''}), {code: '22023'});
  await assert.rejects(() => submit({...selection, disposicao: ['Neutra']}), {code: '22023'});
  await assert.rejects(() => submit({...selection, rotina: ['Lanche']}), {code: '22023'});
  await assert.rejects(() => submit({...selection, desconhecida: 1}), {code: '22023'});
  await assert.rejects(() => submit(selection, 2), {code: '40001'});
  const result = await submit(selection);
  assert.deepEqual(result.data, {assignmentId:assignment, assignmentVersion:1, period:'once', questions:extended, answers:selection});
  assert.equal((await submit(selection)).id, result.id);
  await assert.rejects(() => submit({...selection, local:['Casa']}), {code: '22023'});
  await asUser(otherUser);
  await assert.rejects(() => submit(selection), {code: '42501'});

  // Reject malformed question metadata at submission even for an unanswered optional question.
  await db.exec('reset role');
  const validate = (question, answer) => db.query('select private.validate_questionnaire($1,$2)', [
    {questions:[{...question, required:false}]}, answer === undefined ? {} : {[question.id]:answer}
  ]);
  for (const max of [null, '5', false, 0, -8, 3.1, 2147483648]) {
    await assert.rejects(() => validate({...scale,max}), {code:'22023'});
  }
  await validate({...scale,max:1},0);
  await validate({...scale,max:2147483647},2147483647);
  await assert.rejects(() => validate({...scale,max:2147483647},2147483648), {code:'22023'});
  await assert.rejects(() => validate({...faces,multiple:true}), {code:'22023'});
  await assert.rejects(() => validate({...free,multiple:true}), {code:'22023'});
  await assert.rejects(() => validate({...choice,multiple:'true'}), {code:'22023'});
  await validate(many,null);
  await validate(many,[]);
});
