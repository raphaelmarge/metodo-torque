// Wire values stay text, scale or choice. Presentation and scoring come from
// the questions frozen into each assignment/response by submit_questionnaire.
function hasAnswer(value) {
  return typeof value === 'number' ? Number.isFinite(value) : typeof value === 'string' && value.trim() !== '';
}

function faceFor(question, value) {
  if (question.type !== 'choice' || question.visual !== 'faces' || !Array.isArray(question.faces)) return null;
  return question.faces.find(face => face.label === value) || null;
}

export function questionnaireAnswerScore(question, value) {
  if (!hasAnswer(value) || !['positive', 'inverse'].includes(question.direction)) return null;
  let raw, min = 0, max = 10;
  if (question.type === 'scale') {
    raw = Number(value);
    if (!Number.isInteger(raw) || raw < 0 || raw > 10) return null;
  } else {
    const face = faceFor(question, value);
    if (!face || !Number.isFinite(face.score)) return null;
    raw = face.score;
    const scores = question.faces.filter(f => question.options?.includes(f.label)).map(f => f.score).filter(Number.isFinite);
    if (!scores.length || !question.options.includes(face.label)) return null;
    min = Math.min(...scores);
    max = Math.max(...scores);
  }
  const inverse = question.direction === 'inverse';
  const fraction = max === min ? null : (raw - min) / (max - min);
  return {
    raw, points: inverse && raw !== 0 ? -raw : raw,
    normalized: fraction === null ? null : (inverse ? 1 - fraction : fraction) * 10,
    attention: fraction !== null && (inverse ? fraction >= 0.6 : fraction <= 0.35)
  };
}

export function questionnaireResponseSummary(data = {}) {
  const questions = Array.isArray(data.questions) ? data.questions : [];
  let answered = 0, points = 0, scored = 0, attentionCount = 0, normalized = 0, normalizedCount = 0;
  for (const question of questions) {
    const value = data.answers?.[question.id];
    if (!hasAnswer(value)) continue;
    answered++;
    const score = questionnaireAnswerScore(question, value);
    if (!score) continue;
    points += score.points;
    scored++;
    if (score.attention) attentionCount++;
    if (score.normalized !== null) {
      normalized += score.normalized;
      normalizedCount++;
    }
  }
  return {answered, total: questions.length, scored, points: scored ? points : null,
    average: normalizedCount ? normalized / normalizedCount : null, needsAttention: attentionCount > 0, attentionCount};
}

function describeQuestion(question) {
  if (question.type === 'scale') return [question.minLabel || '0', question.maxLabel || '10'].join(' — ');
  if (question.type === 'choice') return (question.options || []).map(option => {
    const face = faceFor(question, option);
    return face ? [face.emoji, option].filter(Boolean).join(' ') : option;
  }).join(' · ');
  return 'Resposta escrita';
}

export function questionnaireSnapshotMarkup(data, esc, {professional = false} = {}) {
  const questions = Array.isArray(data.questions) ? data.questions : [];
  const hasResponses = data.answers != null;
  const summary = hasResponses ? questionnaireResponseSummary(data) : null;
  let header = '';
  if (summary) {
    const points = professional && summary.scored ? ' · Pontuação do envio ' + summary.points.toLocaleString('pt-BR') : '';
    header = '<p class="sub">' + summary.answered + ' de ' + summary.total + ' perguntas respondidas' + points + '</p>';
  }
  return header + questions.map(question => {
    const answer = data.answers?.[question.id];
    const face = faceFor(question, answer);
    let caption = describeQuestion(question), annotation = '';
    if (hasResponses) {
      caption = hasAnswer(answer) ? (face ? [face.emoji, answer].filter(Boolean).join(' ') : answer) : 'Sem resposta';
      const score = professional ? questionnaireAnswerScore(question, answer) : null;
      if (score) {
        const direction = question.direction === 'inverse' ? 'Menor é melhor' : 'Maior é melhor';
        annotation = '<small class="sub">' + direction + ' · ' + score.points.toLocaleString('pt-BR') +
          (Math.abs(score.points) === 1 ? ' ponto' : ' pontos') + (score.attention ? ' · Pede atenção' : '') + '</small>';
      }
    }
    return '<div class="summary-line"><span>' + esc(question.title) + '</span><span class="question-answer-value">' +
      esc(caption) + (annotation ? '<br>' + annotation : '') + '</span></div>';
  }).join('');
}

function answerControls(question, index, value, esc) {
  const name = 'question-response-' + index, id = 'answer-' + esc(question.id);
  const required = question.required ? ' required' : '';
  const title = esc(question.title) + (question.required ? '' : ' <small class="sub">(opcional)</small>');
  if (question.type === 'scale' || (question.type === 'choice' && question.visual === 'faces')) {
    const isScale = question.type === 'scale';
    const options = isScale ? Array.from({length: 11}, (_, i) => String(i)) : question.options || [];
    const labels = options.map(option => {
      const face = faceFor(question, option);
      const icon = face?.emoji ? '<span aria-hidden="true" class="question-answer-emoji">' + esc(face.emoji) + '</span> ' : '';
      const selected = String(value ?? '') === option ? ' checked' : '';
      return '<label class="question-answer-option"><input type="radio" name="' + name + '" value="' + esc(option) + '"' +
        required + selected + '>' + icon + '<span>' + esc(option) + '</span></label>';
    });
    if (!question.required) labels.push('<label class="question-answer-option"><input type="radio" name="' + name +
      '" value=""' + (!hasAnswer(value) ? ' checked' : '') + '><span>Sem resposta</span></label>');
    const endpoints = isScale && (question.minLabel || question.maxLabel) ? '<small class="sub">' + esc(describeQuestion(question)) + '</small>' : '';
    return '<fieldset id="' + id + '" class="question-answer-group"><legend>' + title + '</legend><div class="question-answer-options' +
      (isScale ? ' question-answer-scale' : '') + '">' + labels.join('') + '</div>' + endpoints + '</fieldset>';
  }
  if (question.type === 'choice') {
    const options = (question.options || []).map(option => '<option value="' + esc(option) + '"' +
      (value === option ? ' selected' : '') + '>' + esc(option) + '</option>').join('');
    return '<label>' + title + '<select id="' + id + '" name="' + name + '"' + required +
      '><option value="">Escolher</option>' + options + '</select></label>';
  }
  return '<label>' + title + '<textarea id="' + id + '" name="' + name + '" maxlength="4000"' +
    required + '>' + esc(value ?? '') + '</textarea></label>';
}

function readAnswers(form, questions) {
  // run() locks controls while saving. Their values remain in form.elements.
  return Object.fromEntries(questions.map((question, index) => {
    const control = form.elements.namedItem('question-response-' + index);
    const value = control?.type === 'radio' && !control.checked ? '' : control?.value ?? '';
    return [question.id, question.type === 'scale' ? (value === '' ? null : Number(value)) : value];
  }));
}

function loadDraft(key) {
  try { return JSON.parse(sessionStorage.getItem(key)) || {}; }
  catch { return {}; }
}

export function openQuestionnaireResponse(record, H, {period, saveRecord, load}) {
  const state = H.state(), patientId = state.selected, userId = state.user?.id, demo = state.demo;
  if (!record || state.role !== 'patient' || record.kind !== 'questionnaire_assignment' ||
      record.patient_id !== patientId || record.data.archived || record.visibility !== 'patient') {
    throw Error('Questionário indisponível para este paciente.');
  }
  const currentPeriod = period(record), version = record.version, id = record.id;
  if (currentPeriod === null) throw Error('Este questionário ainda não está disponível.');
  const questions = structuredClone(record.data.questions);
  const key = `torque-nutri-form:${userId || 'demo'}:${id}:${version}:${currentPeriod}`;
  const draft = loadDraft(key);
  const body = questions.map((question, index) => answerControls(question, index, draft[question.id], H.esc)).join('');
  H.modal(H.esc(record.title), body, async () => {
    const currentState = H.state();
    const current = currentState.records.find(x => x.id === id && x.patient_id === patientId);
    if (currentState.selected !== patientId || currentState.user?.id !== userId || currentState.role !== 'patient' ||
        currentState.demo !== demo || !current || current.data.archived || current.version !== version || period(current) !== currentPeriod) {
      throw Error('O questionário mudou. Abra o período atual antes de responder.');
    }
    const answers = readAnswers(form, questions);
    for (const question of questions) {
      if (question.required && !hasAnswer(answers[question.id])) throw Error('Preencha a pergunta “' + question.title + '”.');
    }
    if (demo) {
      const existing = currentState.records.find(x => x.kind === 'form_response' && x.patient_id === patientId &&
        x.data.assignmentId === id && x.data.assignmentVersion === version && x.data.period === currentPeriod);
      if (existing && questions.some(q => existing.data.answers[q.id] !== answers[q.id])) throw Error('Este período já foi respondido.');
      if (!existing) await saveRecord('form_response', record.title, {assignmentId: id, assignmentVersion: version,
        questions, answers, period: currentPeriod}, 'patient', null, patientId);
    } else {
      H.errorCheck(await H.database().rpc('submit_questionnaire', {p_record_id: id, p_expected_version: version, p_answers: answers}));
      await load();
      H.render();
    }
    try { sessionStorage.removeItem(key); } catch {}
    H.toast('Respostas recebidas pela sua nutri.');
  });
  const form = document.getElementById('modal-form');
  form.querySelector('button[type=submit]').textContent = 'Enviar respostas';
  form.addEventListener('input', () => {
    try { sessionStorage.setItem(key, JSON.stringify(readAnswers(form, questions))); } catch {}
  });
}
