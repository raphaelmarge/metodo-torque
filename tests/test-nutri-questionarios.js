'use strict';
const assert = require('node:assert/strict');
let chromium;
try { ({chromium} = require(process.env.TORQUE_PLAYWRIGHT || 'playwright')); }
catch { ({chromium} = require('/opt/node22/lib/node_modules/playwright')); }
const base = (process.env.BASE_URL || 'http://127.0.0.1:8765').replace(/\/$/, '');
const modelTitle = 'Acompanhamento de teste';
const original = 'Como foi organizar as refeições?';

async function openArea(page, name) {
  const shortcut = page.locator('[data-page="' + name + '"]:visible').first();
  if (!await shortcut.isVisible()) await page.locator('[data-page="more"]:visible').first().click();
  await shortcut.click();
}

async function submit(page) {
  await page.locator('#modal-form button[type=submit]').click();
  try { await page.locator('#modal').waitFor({state:'hidden'}); }
  catch (error) { throw Error((await page.locator('#modal-feedback').textContent()) || error.message); }
}

function item(page, section, title) {
  return page.locator(section + ' .patient-row').filter({has: page.getByText(title, {exact:true})});
}

async function checkMobile(page) {
  const fits = await page.evaluate(() => {
    const view = document.documentElement, modal = document.querySelector('#modal');
    return view.scrollWidth <= view.clientWidth + 1 && (!modal.open || modal.scrollWidth <= modal.clientWidth + 1);
  });
  assert.ok(fits, 'A área de questionários deve caber na largura da tela');
}

async function main() {
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || undefined});
  try {
    const context = await browser.newContext({serviceWorkers:'block', timezoneId:'America/Sao_Paulo', viewport:{width:375,height:820}});
    const unexpected = [];
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== new URL(base).origin || request.method() !== 'GET') {
        unexpected.push(request.method() + ' ' + url.origin + url.pathname);
        return route.abort();
      }
      // The combined demo retains one fictional workspace across the UI's role switch.
      if (url.pathname.endsWith('/nutri/config.js'))
        return route.fulfill({contentType:'text/javascript', body:'window.TORQUE_NUTRI_CONFIG={};'});
      return route.continue();
    });
    await context.routeWebSocket('**/*', socket => { unexpected.push('websocket'); socket.close(); });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => unexpected.push(error.message));
    await page.goto(base + '/nutri/');
    await page.locator('.demo-notice').waitFor();
    await openArea(page, 'questionnaires');

    const form = page.locator('#modal-form');
    const dialog = page.locator('#modal');
    const section = async (name, id) => {
      const tab = page.getByRole('tab', {name,exact:true});
      await tab.click();
      assert.equal(await tab.getAttribute('aria-selected'), 'true');
      await page.locator('[role=tabpanel] #questionnaire-' + id).waitFor();
      assert.equal(await page.locator('[role=tabpanel]').count(), 1);
    };
    const setFormat = type => form.locator('[data-q-action="format"][data-format="'+type+'"]').click();
    const selectQuestion = index => form.getByLabel('Ir para a pergunta').selectOption(String(index));
    async function append(title, type) {
      await form.locator('#question-add').click();
      await form.locator('[data-key="title"]').fill(title);
      await setFormat(type);
    }
    async function editPoints(value) {
      await form.locator('[data-q-advanced] > summary').click();
      await form.locator('[data-score-index="0"] input').fill(value);
    }

    await section('Banco de perguntas','bank');
    await page.locator('[data-x="questionnaire-bank-new"]').click();
    await page.locator('#question-title-0').fill(original);
    await setFormat('faces');
    await form.locator('[data-face="0"] [data-face-key="label"]').fill('Tranquilo');
    await editPoints('2.5');
    await submit(page);
    await page.locator('[data-x="questionnaire-bank-edit"]').first().waitFor();

    await section('Meus questionários','models');
    const newModel=page.locator('[data-x="resource-new"][data-id="questionnaire"]');
    await newModel.click();
    await form.locator('#x-title').fill(modelTitle);
    await form.getByText('Banco de perguntas do consultório', {exact:true}).click();
    await form.locator('#question-bank-search').fill(original);
    await form.locator('[data-q-action="from-bank"]').click();
    assert.ok(await form.locator('[data-q-action="from-bank"]').isDisabled());
    await form.getByText('Usar uma pergunta pronta', {exact:true}).click();
    await form.getByRole('button', {name:'Dor',exact:true}).click();
    await form.locator('[data-q-action="up"]').click();
    assert.equal(await form.locator('[data-key="direction"]').inputValue(), 'inverse');
    await form.getByRole('spinbutton', {name:'Valor máximo'}).fill('5');
    assert.equal(await form.locator('#active-question-preview .pill').count(),6);

    await append('Quais refeições fez?', 'choice');
    await form.locator('[data-key="multiple"]').selectOption('many');
    await form.locator('[data-option-index="0"]').fill('Café');
    await form.locator('[data-option-index="1"]').fill('Almoço');
    await form.locator('[data-q-action="add-option"]').click();
    await form.locator('[data-option-index="2"]').fill('Jantar');
    const largeScale='Qual nota você dá à sua disposição?';
    await append(largeScale,'scale');
    await form.getByRole('spinbutton', {name:'Valor máximo'}).fill('20');
    assert.match(await form.locator('#active-question-preview').textContent(),/0 a 20/);
    await append('O que gostaria de ajustar?', 'text');
    await form.locator('#questionnaire-preview summary').click();
    await form.locator('#question-preview-body').getByText(original, {exact:true}).waitFor();
    await checkMobile(page);
    await page.locator('#close-modal').click();
    await newModel.click();
    assert.equal(await form.locator('#x-title').inputValue(),modelTitle);
    await selectQuestion(1);
    assert.equal(await form.locator('#question-title-1').inputValue(),original);
    await submit(page);
    console.log('PASS banco, prévia ao vivo, quatro formatos, reordenação e rascunho do modelo em 375px');

    const model=item(page,'#questionnaire-models',modelTitle);
    const assign=async()=>{
      await model.locator('[data-x="assign-form"]').click();
      await form.locator('#x-patient').selectOption({label:'Marina Santos'});
      await submit(page);
    };
    await assign(); await assign();
    await section('Envios','sent');
    const sent=item(page,'#questionnaire-sent',modelTitle);
    assert.equal(await sent.locator('[data-x="record-detail"]').count(),1);
    await section('Meus questionários','models');
    await model.locator('[data-x="resource-edit"]').click();
    await selectQuestion(1);
    await form.locator('#question-title-1').fill('Pergunta revisada na versão dois');
    await editPoints('9');
    await selectQuestion(3);
    await form.getByRole('spinbutton', {name:'Valor máximo'}).fill('100');
    await submit(page);
    assert.match(await model.innerText(),/Versão 2/);
    console.log('PASS envio único por paciente e versão, abas do consultório e alteração posterior da escala');

    await page.locator('[data-action="switch-role"]:visible').first().click();
    await openArea(page,'forms');
    const patientRow=item(page,'main',modelTitle);
    await patientRow.locator('[data-x="answer-form"]').click();
    const pain=form.getByRole('group',{name:/intensidade da dor/i});
    assert.equal(await pain.getByRole('radio').count(),6);
    await form.getByRole('group',{name:original}).getByRole('radio',{name:'Tranquilo'}).check();
    const score=form.getByRole('spinbutton',{name:new RegExp(largeScale.slice(0,-1))});
    assert.equal(await score.getAttribute('max'),'20');
    const slider=form.getByRole('slider');
    assert.equal(await score.inputValue(),'');
    await slider.focus();
    await slider.press('Home');
    assert.equal(await score.inputValue(),'0');
    await slider.press('End');
    assert.equal(await score.inputValue(),'20');
    for(const [value,reason] of [['21','rangeOverflow'],['-1','rangeUnderflow'],['2.5','stepMismatch']]){
      await score.fill(value);
      assert.equal(await score.evaluate((el,key)=>el.validity[key],reason),true,'Escala deve recusar '+value);
    }
    await score.fill('20');
    await pain.getByRole('radio',{name:'0',exact:true}).check();
    await form.getByRole('textbox',{name:/O que gostaria de ajustar/}).fill('Quero planejar o lanche da tarde.');
    const multi=form.getByRole('group',{name:/Quais refeições fez/});
    await form.locator('button[type=submit]').click();
    assert.equal(await dialog.isVisible(),true);
    assert.equal(await multi.getByRole('checkbox').first().evaluate(el=>el.validity.customError),true);
    await multi.getByRole('checkbox',{name:'Café',exact:true}).check();
    await multi.getByRole('checkbox',{name:'Jantar',exact:true}).check();
    assert.equal(await form.evaluate(el=>el.checkValidity()),true);
    await checkMobile(page);
    await page.locator('#close-modal').click();
    await patientRow.locator('[data-x="answer-form"]').click();
    assert.ok(await pain.getByRole('radio',{name:'0',exact:true}).isChecked());
    assert.ok(await form.getByRole('radio',{name:'Tranquilo'}).isChecked());
    assert.ok(await multi.getByRole('checkbox',{name:'Café',exact:true}).isChecked());
    assert.ok(await multi.getByRole('checkbox',{name:'Jantar',exact:true}).isChecked());
    assert.equal(await score.inputValue(),'20');
    assert.equal(await form.getByRole('textbox',{name:/O que gostaria de ajustar/}).inputValue(),'Quero planejar o lanche da tarde.');
    await submit(page);
    assert.equal(await patientRow.locator('[data-x="answer-form"]').count(),0);
    await page.locator('[data-action="theme"]').click();
    assert.ok(await page.locator('body').evaluate(el=>el.classList.contains('theme-light')));
    await checkMobile(page);

    await openArea(page,'more');
    await page.locator('[data-action="switch-role"]:visible').click();
    await openArea(page,'questionnaires');
    await section('Respostas','history');
    const response=item(page,'#questionnaire-history',modelTitle);
    await response.getByRole('button',{name:'Ver resposta'}).click();
    const summary=await page.locator('#modal-body').innerText();
    for(const value of ['5 de 5 perguntas respondidas','Pontuação do envio 22,5','Menor é melhor · 0 pontos','0 de 5',
        '20 de 20','Tranquilo','Café · Jantar','Quero planejar o lanche da tarde.',original])assert.ok(summary.includes(value),value);
    assert.doesNotMatch(summary,/Pergunta revisada|de 100/);
    await checkMobile(page);
    assert.deepEqual(unexpected,[]);
    console.log('PASS duas escolhas, discursiva, emoji, escalas 0–5 e 0–20, validação, rascunho e histórico em ambos os temas');
    await context.close();
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode=1; });
