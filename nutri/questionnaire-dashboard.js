import {followDay, questionnairePeriod} from './follow-up.js';
import {questionnaireAnswerScore, questionnaireResponseSummary, questionnaireScaleMaximum} from './questionnaire-response.js';

const daysInClinic = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
});

function clinicDay(value) {
  if (!value) return '';
  if (typeof value === 'string' && value.length === 10) return followDay(value);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = Object.fromEntries(daysInClinic.formatToParts(date).map(part => [part.type, part.value]));
  return [parts.year, parts.month, parts.day].join('-');
}

function normalized(value) {
  return String(value ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
}

function newestFirst(first, second) {
  return (Date.parse(second.created_at) || 0) - (Date.parse(first.created_at) || 0)
    || String(second.id).localeCompare(String(first.id));
}

function responseKey(patientId, assignmentId, version, period) {
  return JSON.stringify([patientId, assignmentId, version, period]);
}

export function questionnaireWeek(assignments, responses, today) {
  const monday = new Date(today + 'T12:00:00Z');
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const start = monday.toISOString().slice(0, 10);
  const answered = new Set(responses.map(row => responseKey(
    row.patient_id, row.data.assignmentId, row.data.assignmentVersion, row.data.period
  )));
  const pending = [];
  for (const row of assignments) {
    const period = questionnairePeriod(row, today);
    if (period !== null && !answered.has(responseKey(row.patient_id, row.id, row.version, period))) {
      const release = period === 'once' ? row.data.availableOn || clinicDay(row.created_at) : period;
      const sent = clinicDay(row.created_at);
      pending.push({row, available: sent > release ? sent : release});
    }
  }
  pending.sort((a, b) => String(a.available).localeCompare(String(b.available)) || newestFirst(a.row, b.row));
  const received = responses.filter(row => {
    const day = clinicDay(row.created_at);
    return day >= start && day <= today;
  }).sort(newestFirst);
  return {start, received, pending};
}

// Compare the original question and its measurement definition from each response.
// A reused title, a reversed scale or newly weighted faces must not join two series.
export function questionnaireSeries(responses, patientId) {
  if (!patientId) return [];
  const groups = new Map();
  for (const row of responses.filter(record => record.patient_id === patientId).sort(newestFirst)) {
    for (const question of row.data.questions || []) {
      if (!question.id) continue;
      const answer = row.data.answers?.[question.id];
      const score = questionnaireAnswerScore(question, answer);
      const maximum = question.type === 'scale' ? questionnaireScaleMaximum(question) : null;
      const legacyScale = maximum !== null && !question.direction
        && Number.isInteger(answer) && answer >= 0 && answer <= maximum;
      if (!score && !legacyScale) continue;
      const faces = question.visual === 'faces' ? (question.faces || [])
        .filter(face => question.options?.includes(face.label))
        .map(face => [face.label, face.score]).sort(([a], [b]) => a.localeCompare(b)) : [];
      const key = JSON.stringify([question.bankId || question.id, normalized(question.title), question.type,
        question.visual || '', question.direction || '', question.unit || '', maximum, question.minLabel || '', question.maxLabel || '', faces]);
      if (!groups.has(key)) groups.set(key, {question, samples: []});
      groups.get(key).samples.push({row, value: score ? score.raw : answer});
    }
  }
  return [...groups.values()].filter(group => group.samples.length > 1);
}

export function createQuestionnaireDashboard(H, P) {
  const {state, esc, heading, render} = H;
  const {btn, card, row, empty} = P;
  const tabs = [['models', 'Meus questionários'], ['bank', 'Banco de perguntas'], ['sent', 'Envios'], ['history', 'Respostas']];
  let owner = '', selected = '', query = '', active = 'models';

  function prepare() {
    const current = JSON.stringify([state().demo, state().user?.id, state().clinic?.id, state().role]);
    if (current !== owner) {
      owner = current;
      active = 'models';
      selected = '';
      query = '';
    }
  }

  function selectPatient(id) {
    prepare();
    selected = id || '';
    query = '';
    active = id ? 'history' : 'models';
  }

  function selectSection(id) {
    prepare();
    if (!tabs.some(([key]) => key === id) || active === id) return;
    active = id;
    query = '';
  }

  function view() {
    prepare();
    const s = state();
    if (s.role !== 'nutri') return '';
    const patients = (s.patients || []).filter(p => !p.clinic_id || p.clinic_id === s.clinic?.id);
    const names = new Map(patients.map(p => [p.id, p.name]));
    if (!names.has(selected)) selected = '';
    const activity = active === 'history' || active === 'sent';
    const term = normalized(query);
    const matches = record => normalized([record.title, names.get(record.patient_id)].join(' ')).includes(term);
    const records = (activity ? (s.records || []) : []).filter(record => record.data && !record.data.archived && names.has(record.patient_id)
      && (!selected || record.patient_id === selected));
    const assignments = records.filter(record => record.kind === 'questionnaire_assignment').sort(newestFirst);
    const responses = records.filter(record => record.kind === 'form_response').sort(newestFirst);
    const today = clinicDay(new Date());
    const week = questionnaireWeek(assignments, responses, today);
    const received = week.received.filter(matches);
    const summaries = new Map(received.map(record => [record.id, questionnaireResponseSummary(record.data)]));
    received.sort((a, b) => Number(summaries.get(b.id).needsAttention) - Number(summaries.get(a.id).needsAttention));
    const matchedResponses = responses.filter(matches);
    const date = value => {
      const day = clinicDay(value);
      return day ? day.split('-').reverse().join('/') : 'Data não informada';
    };

    function responseRow(record) {
      const score = summaries.get(record.id) || questionnaireResponseSummary(record.data);
      const detail = [names.get(record.patient_id), date(record.created_at)];
      if (score.scored) detail.push(score.points.toLocaleString('pt-BR') + ' pts');
      if (score.needsAttention) detail.push('Pede atenção');
      return row(record.title, detail.join(' · '), btn('Ver resposta', 'record-detail', record.id, 'small'));
    }

    function modelRow(model) {
      const count = model.data.questions?.length || 0;
      const frequency = model.data.intervalDays ? 'A cada ' + model.data.intervalDays + ' dias' : 'Envio único';
      const actions = btn('Enviar', 'assign-form', model.id, 'small primary')
        + btn('Editar', 'resource-edit', model.id, 'small')
        + '<details class="questionnaire-more-actions"><summary class="btn small ghost" aria-label="Mais ações para ' + esc(model.title) +
          '">Mais ações</summary><div class="actions">' + btn('Duplicar', 'questionnaire-duplicate', model.id, 'small') +
          btn('Arquivar', 'questionnaire-archive', model.id, 'small ghost') + '</div></details>';
      return row(model.title, [count + (count === 1 ? ' pergunta' : ' perguntas'), frequency, 'Versão ' + model.version].join(' · '), actions);
    }

    function assignmentRow(record) {
      return row(record.title, names.get(record.patient_id) + ' · Enviado em ' + date(record.created_at),
        btn('Ver perguntas', 'record-detail', record.id, 'small') + btn('Compartilhar acesso', 'questionnaire-share', record.id, 'small ghost'));
    }

    function seriesMarkup(group) {
      const {question, samples} = group;
      const format = value => value.toLocaleString('pt-BR', {maximumFractionDigits: 2});
      const change = samples[0].value - samples[1].value;
      const unit = question.type === 'scale' ? '/' + questionnaireScaleMaximum(question) : ' pts';
      const latest = format(samples[0].value) + unit;
      const comparison = change === 0 ? 'Mesmo valor da resposta anterior'
        : (change > 0 ? 'Subiu ' : 'Caiu ') + format(Math.abs(change)) + (Math.abs(change) === 1 ? ' ponto' : ' pontos');
      const direction = {positive: 'Maior é melhor', inverse: 'Menor é melhor'}[question.direction];
      const rows = samples.map(({row: record, value}) => row(format(value) + unit, date(record.created_at) + ' · ' + record.title,
        btn('Ver resposta', 'record-detail', record.id, 'small ghost'))).join('');
      return '<details class="meal-editor"><summary><b>' + esc(question.title) + '</b> · ' + latest +
        '</summary><p class="sub">' + esc(comparison + (direction ? ' · ' + direction : '')) + '</p>' + rows + '</details>';
    }

    const searchLabel = activity ? 'Buscar por paciente ou questionário' : 'Buscar questionário';
    const filter = '<form id="questionnaire-search" class="form-grid">' + (activity
      ? '<label>Paciente<select id="questionnaire-patient"><option value="">Todos os pacientes</option>' +
        patients.map(p => '<option value="' + esc(p.id) + '"' + (selected === p.id ? ' selected' : '') +
          '>' + esc(p.name) + '</option>').join('') + '</select></label>' : '') +
      '<label>' + searchLabel + '<input id="questionnaire-query" type="search" value="' + esc(query) + '"></label>' +
      '<button class="btn small" type="submit">Buscar</button></form>';

    const loading = s.loading || s.loadError || !Array.isArray(s.records) || !Array.isArray(s.patients);
    const status = loading ? '<p class="notice" role="status">' + (s.loadError ? 'Atualize para carregar os questionários do consultório.' : 'Carregando questionários…') + '</p>'
      : s.offline ? '<p class="notice" role="status">Última leitura salva. Conecte-se para atualizar as respostas.</p>' : '';

    function tabContent() {
      if (active === 'models') {
        const allModels = P.resources('questionnaire');
        const models = allModels.filter(model => !term || normalized(model.title).includes(term));
        const search = query || allModels.length > 4 ? filter : '';
        return search + card('Modelos do consultório', models.map(modelRow).join('') ||
          empty(query ? 'Nenhum questionário encontrado.' : 'Crie um questionário ou personalize um dos modelos sugeridos.')) +
          (P.templateView?.() || '');
      }
      if (active === 'bank') return P.bankView?.() || '';
      if (loading) return '';
      if (active === 'sent') {
        const pending = week.pending.filter(item => matches(item.row));
        return filter + card('Aguardando resposta', pending.map(({row: record, available}) =>
          row(record.title, names.get(record.patient_id) + ' · Disponível desde ' + date(available),
            btn('Compartilhar acesso', 'questionnaire-share', record.id, 'small'))).join('') ||
          empty('Nenhum envio aguarda resposta neste filtro.')) +
          card('Todos os envios', assignments.filter(matches).map(assignmentRow).join('') || empty('Nenhum envio neste filtro.'));
      }
      const series = selected ? questionnaireSeries(matchedResponses, selected) : [];
      const history = matchedResponses.map(responseRow).join('');
      const thisWeek = new Set(received.map(item => item.id));
      const recent = received.map(responseRow).join('');
      const previous = matchedResponses.filter(item => !thisWeek.has(item.id)).map(responseRow).join('');
      return filter + (recent
        ? card('Recebidas nesta semana', recent) + (previous ? card('Respostas anteriores', previous) : '')
        : card('Respostas recebidas', history || empty('Nenhuma resposta neste filtro.'))) +
        card('Evolução por pergunta', selected
          ? series.map(seriesMarkup).join('') || empty('A evolução aparece após duas respostas comparáveis à mesma pergunta.')
          : empty('Selecione um paciente para comparar as respostas ao longo do tempo.'));
    }

    const nav = '<div class="questionnaire-tabs" role="tablist" aria-label="Questionários">' + tabs.map(([id, title]) =>
      '<button type="button" role="tab" class="btn small ' + (active === id ? 'primary' : 'ghost') +
      '" id="questionnaire-tab-' + id + '" data-questionnaire-section="' + id + '" aria-controls="questionnaire-panel" aria-selected="' +
      (id === active) + '" tabindex="' + (id === active ? '0' : '-1') + '">' + title + '</button>').join('') + '</div>';
    return heading('Acompanhamento', 'Questionários', '', active === 'models'
      ? btn('+ Criar questionário', 'resource-new', 'questionnaire', 'primary') : '') +
      nav + status + '<div id="questionnaire-panel" role="tabpanel" tabindex="0" aria-labelledby="questionnaire-tab-' + active +
      '"><div id="questionnaire-' + active + '">' + tabContent() + '</div></div>';
  }

  function bind() {
    if (state().role !== 'nutri') return;
    const buttons = Array.from(document.querySelectorAll('[data-questionnaire-section]'));
    function activate(button) {
      if (state().busy) return;
      const key = button.dataset.questionnaireSection;
      selectSection(key);
      render();
      document.getElementById('questionnaire-tab-' + key)?.focus({preventScroll:true});
    }
    buttons.forEach((button, index) => {
      button.onclick = () => activate(button);
      button.onkeydown = event => {
        const next = {ArrowRight:(index + 1) % buttons.length, ArrowLeft:(index + buttons.length - 1) % buttons.length,
          Home:0, End:buttons.length - 1}[event.key];
        if (next === undefined) return;
        event.preventDefault();
        activate(buttons[next]);
      };
    });
    const form = document.querySelector('#questionnaire-search');
    if (!form) return;
    const patient = document.querySelector('#questionnaire-patient'), input = document.querySelector('#questionnaire-query');
    function apply() {
      if (state().busy) return;
      if (patient) selected = patient.value;
      query = input.value.trim();
      render();
    }
    if (patient) patient.onchange = apply;
    form.onsubmit = event => { event.preventDefault(); apply(); };
    input.onsearch = () => { if (!input.value) apply(); };
  }

  return {view, bind, selectPatient, selectSection};
}
