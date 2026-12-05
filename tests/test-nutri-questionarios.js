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
    const context = await browser.newContext({serviceWorkers:'block', timezoneId:'America/Sao_Paulo', viewport:{width:1240,height:860}});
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

    // The bank question is saved on its own, before a model or patient is selected.
    await page.locator('[data-x="questionnaire-bank-new"]').click();
    await page.locator('#question-title-0').fill(original);
    await page.locator('#question-type-0').selectOption('faces');
    await page.locator('[data-face="0"] [data-face-key="label"]').fill('Tranquilo');
    await page.locator('[data-face="0"] [data-face-key="score"]').fill('2.5');
    await submit(page);
    await page.locator('[data-x="questionnaire-bank-edit"]').first().waitFor();
    await page.locator('[data-x="resource-new"][data-id="questionnaire"]').click();
    await page.locator('#x-title').fill(modelTitle);
    await page.getByText('Banco de perguntas do consultório', {exact:true}).click();
    await page.locator('#question-bank-search').fill(original);
    await page.locator('[data-q-action="from-bank"]').click();
    assert.ok(await page.locator('[data-q-action="from-bank"]').isDisabled());
    await page.getByRole('button', {name:'Dor', exact:true}).click();
    await page.locator('[data-question="1"] [data-q-action="up"]').click();
    assert.equal(await page.locator('[data-question="0"] [data-key="direction"]').inputValue(), 'inverse');
    await page.locator('#questionnaire-preview summary').click();
    await page.locator('#question-preview-body').getByText(original, {exact:true}).waitFor();
    await page.locator('#close-modal').click();
    await page.locator('[data-x="resource-new"][data-id="questionnaire"]').click();
    assert.equal(await page.locator('#x-title').inputValue(), modelTitle);
    assert.equal(await page.locator('#question-title-1').inputValue(), original);
    await submit(page);
    console.log('PASS banco reutilizável, reordenação, prévia e recuperação do rascunho');

    const model = item(page, '#questionnaire-models', modelTitle);
    const assign = async () => {
      await model.locator('[data-x="assign-form"]').click();
      await page.locator('#x-patient').selectOption({label:'Marina Santos'});
      await submit(page);
    };
    await assign();
    await assign();
    assert.equal(await item(page, '#questionnaire-sent', modelTitle).count(), 1);
    await model.locator('[data-x="resource-edit"]').click();
    await page.locator('#question-title-1').fill('Pergunta revisada na versão dois');
    await page.locator('[data-question="1"] [data-face="0"] [data-face-key="score"]').fill('9');
    await submit(page);
    assert.match(await model.innerText(), /Versão 2/);
    console.log('PASS confirmação de destinatário, envio sem duplicata e edição versionada');

    await page.locator('[data-action="switch-role"]').click();
    await page.setViewportSize({width:375, height:820});
    await openArea(page, 'forms');
    const patientRow = item(page, 'main', modelTitle);
    await patientRow.locator('[data-x="answer-form"]').click();
    const form = page.locator('#modal-form');
    await page.getByRole('group', {name:original}).getByRole('radio', {name:'Tranquilo'}).check();
    await form.locator('button[type=submit]').click();
    assert.ok(await page.locator('#modal').isVisible());
    assert.equal(await form.evaluate(el => el.checkValidity()), false);
    await page.getByRole('group', {name:/intensidade da dor/}).getByRole('radio', {name:'0',exact:true}).check();
    assert.equal(await form.evaluate(el => el.checkValidity()), true);
    await checkMobile(page);
    await page.locator('#close-modal').click();
    await patientRow.locator('[data-x="answer-form"]').click();
    assert.ok(await page.getByRole('radio', {name:'0',exact:true}).isChecked());
    assert.ok(await page.getByRole('radio', {name:'Tranquilo'}).isChecked());
    await submit(page);
    assert.equal(await patientRow.locator('[data-x="answer-form"]').count(), 0);
    await page.locator('[data-action="theme"]').click();
    assert.ok(await page.locator('body').evaluate(el=>el.classList.contains('theme-light')));
    await checkMobile(page);

    await openArea(page, 'more');
    await page.locator('[data-action="switch-role"]:visible').click();
    await openArea(page, 'questionnaires');
    const response = item(page, '#questionnaire-history', modelTitle);
    await response.getByRole('button', {name:'Ver resposta'}).click();
    const summary = await page.locator('#modal-body').innerText();
    assert.match(summary, /2 de 2 perguntas respondidas/);
    assert.match(summary, /Pontuação do envio 2,5/);
    assert.match(summary, /Menor é melhor · 0 pontos/);
    assert.match(summary, /Tranquilo/);
    assert.ok(summary.includes(original));
    assert.doesNotMatch(summary, /Pergunta revisada/);
    await checkMobile(page);
    assert.deepEqual(unexpected, []);
    console.log('PASS resposta obrigatória, nota zero, carinhas e histórico original nos dois temas em 375px');
    await context.close();
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode=1; });
