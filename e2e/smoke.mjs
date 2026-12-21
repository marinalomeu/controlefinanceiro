// Teste ponta a ponta pela interface, contra o Worker real (wrangler dev / workerd) e Postgres.
// Nada é simulado: login próprio, API, cabeçalhos e CSP de produção (public/_headers).
// Pré-requisitos: e2e/run.sh (banco descartável + build + wrangler dev em APP_URL).
import { createRequire } from 'node:module';
import pg from 'pg';
import { hashPassword } from '../worker/security.ts';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const APP_URL = process.env.APP_URL ?? 'http://localhost:8787';
const DATABASE_URL = process.env.E2E_DATABASE_URL;
const SETUP_CODE = process.env.E2E_BOOTSTRAP_SECRET ?? 'codigo-de-configuracao-ficticio';
const SHOTS = process.env.SCREENSHOT_DIR;
const PASSWORD = 'senha-ficticia-longa';
const cspViolations = [];

async function wireBackend(page) {
  page.on('console', (msg) => {
    if (msg.text().includes('Content Security Policy')) cspViolations.push(msg.text());
  });
}

/** Segunda usuária, criada direto no banco (o primeiro acesso cria só uma). */
async function createSecondUser(email) {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await client.query('insert into auth.users (email, password_hash) values ($1, $2)', [
      email,
      await hashPassword(PASSWORD),
    ]);
  } finally {
    await client.end();
  }
}

/** Sessão para chamadas diretas à API (sem passar pela interface). */
async function apiSession(email) {
  const res = await fetch(`${APP_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
  return async (op, input = {}) => {
    const r = await fetch(`${APP_URL}/api/op/${op}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(input),
    });
    return { status: r.status, body: await r.json() };
  };
}

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`);
  console.log(`ok   ${msg}`);
}

async function login(page, email) {
  await page.goto(`${APP_URL}/login`);
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('heading', { name: 'Pessoa Física' }).waitFor();
}

async function createAccount(page, env, bank, name, opening) {
  await page.goto(`${APP_URL}/configuracoes`);
  await page.getByRole('radio', { name: env }).click();
  await page.getByRole('button', { name: 'Nova conta' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Banco', { exact: true }).selectOption(bank);
  await dialog.getByLabel('Nome da conta', { exact: true }).fill(name);
  await dialog.getByLabel('Saldo inicial (R$)', { exact: true }).fill(opening);
  await dialog.getByLabel('Data do saldo inicial', { exact: true }).fill('2026-10-01');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByText(name).waitFor();
}

async function quickEntry(page, fill) {
  await page.getByRole('button', { name: 'Lançamento rápido' }).click();
  const dialog = page.getByRole('dialog');
  await fill(dialog);
  await dialog.getByRole('button', { name: 'Lançar' }).click();
  await dialog.waitFor({ state: 'detached' });
}

async function cardText(page, env, name) {
  await page.goto(`${APP_URL}/${env}`);
  const card = page.getByRole('link', { name: new RegExp(name) });
  await card.waitFor();
  await page.waitForTimeout(300);
  return (await card.innerText()).replace(/\s+/g, ' ');
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await wireBackend(page);

  // Primeiro acesso: código errado é recusado; o certo cria a usuária e entra.
  const doc = await page.goto(`${APP_URL}/primeiro-acesso`);
  const headers = doc.headers();
  assert(
    headers['content-security-policy']?.includes("connect-src 'self'") &&
      headers['x-frame-options'] === 'DENY',
    'páginas servidas com a CSP e os cabeçalhos de produção',
  );
  await page.getByLabel('Código de configuração', { exact: true }).fill('codigo-errado');
  await page.getByLabel('E-mail', { exact: true }).fill('marina@exemplo.test');
  await page.getByLabel('Senha (mínimo 12 caracteres)', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirme a senha', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Criar acesso' }).click();
  await page.getByRole('alert').waitFor();
  assert(
    (await page.getByRole('alert').innerText()).includes('Código de configuração inválido'),
    'primeiro acesso recusa código errado',
  );
  await page.getByLabel('Código de configuração', { exact: true }).fill(SETUP_CODE);
  await page.getByRole('button', { name: 'Criar acesso' }).click();
  await page.getByRole('heading', { name: 'Pessoa Física' }).waitFor();
  assert(true, 'primeiro acesso cria a usuária e entra');
  await page.getByRole('button', { name: 'Sair' }).click();
  await page.getByRole('button', { name: 'Entrar' }).waitFor();
  assert(true, 'sair volta para o login');
  await createSecondUser('intrusa@exemplo.test');

  // Login inválido.
  await page.goto(`${APP_URL}/login`);
  await page.getByLabel('E-mail', { exact: true }).fill('marina@exemplo.test');
  await page.getByLabel('Senha', { exact: true }).fill('errada');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('alert').waitFor();
  assert(
    (await page.getByRole('alert').innerText()).includes('E-mail ou senha inválidos'),
    'login inválido mostra erro genérico',
  );

  await login(page, 'marina@exemplo.test');
  await createAccount(page, 'PJ', 'Nubank', 'Nubank PJ', '2.500,00');
  await createAccount(page, 'PF', 'Inter', 'Inter PF', '0,00');

  // Categoria PF.
  await page.getByRole('radio', { name: 'PF' }).click();
  await page.getByRole('button', { name: 'Nova categoria' }).click();
  await page.getByRole('dialog').getByLabel('Nome', { exact: true }).fill('Mercado');
  await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
  await page.getByText('Mercado').waitFor();

  // Transferências PJ → PF de 200 e 300.
  await page.goto(`${APP_URL}/pf`);
  for (const value of ['200', '300']) {
    await quickEntry(page, async (d) => {
      await d.getByRole('radio', { name: 'Transferência' }).click();
      await d.getByLabel('Valor (R$)', { exact: true }).fill(value);
      await d.getByLabel('De', { exact: true }).selectOption({ label: 'PJ · Nubank PJ' });
      await d.getByLabel('Para', { exact: true }).selectOption({ label: 'PF · Inter PF' });
    });
  }
  assert(
    (await cardText(page, 'pj', 'Nubank PJ')).includes('R$ 2.000,00'),
    'PJ fica com R$ 2.000,00',
  );
  assert((await cardText(page, 'pf', 'Inter PF')).includes('R$ 500,00'), 'PF recebe R$ 500,00');
  const pfPage = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert(
    pfPage.includes('Receitas recebidas R$ 0,00') && pfPage.includes('Despesas do mês R$ 0,00'),
    'transferências não contam como receita/despesa',
  );

  // Despesa PF de 45,50.
  await quickEntry(page, async (d) => {
    await d.getByLabel('Valor (R$)', { exact: true }).fill('45,50');
    await d.getByLabel('Descrição', { exact: true }).fill('Feira');
    await d.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Mercado' });
    await d.getByLabel('Conta', { exact: true }).selectOption({ label: 'Inter PF' });
  });
  assert(
    (await cardText(page, 'pf', 'Inter PF')).includes('R$ 454,50'),
    'despesa reduz saldo para R$ 454,50',
  );
  assert((await page.locator('main').innerText()).includes('Feira'), 'despesa listada no mês');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pf-desktop.png`, fullPage: true });

  // Extrato e exclusão com confirmação.
  await page.getByRole('link', { name: /Inter PF/ }).click();
  await page.getByRole('heading', { name: 'Extrato' }).waitFor();
  await page.getByText('Feira').waitFor();
  const statement = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert(
    statement.includes('Total R$ 454,50'),
    `detalhe mostra total (${statement.slice(0, 200)})`,
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/conta-desktop.png`, fullPage: true });
  await page.locator('li', { hasText: 'Feira' }).getByRole('button', { name: 'Excluir' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await page.getByText('Feira').waitFor({ state: 'detached' });
  assert(
    (await page.locator('dl.balance-cards').innerText()).replace(/\s+/g, ' ').includes('R$ 500,00'),
    'exclusão recalcula saldo',
  );

  // Ajuste de saldo.
  await page.getByRole('button', { name: 'Ajustar saldo' }).click();
  const adj = page.getByRole('dialog');
  await adj.getByLabel('Valor (R$)', { exact: true }).fill('10');
  await adj.getByLabel('Motivo', { exact: true }).fill('Tarifa bancária');
  await adj.getByRole('button', { name: 'Registrar ajuste' }).click();
  await adj.waitFor({ state: 'detached' });
  await page.getByText('Tarifa bancária').waitFor();
  assert(
    (await page.locator('dl.balance-cards').innerText()).replace(/\s+/g, ' ').includes('R$ 490,00'),
    'ajuste reduz saldo',
  );

  // Cartão PF: compras de 50 e 100 na mesma fatura, caixa intacto até o pagamento único.
  await page.goto(`${APP_URL}/configuracoes`);
  await page.getByRole('button', { name: 'Novo cartão' }).click();
  const cardDialog = page.getByRole('dialog');
  await cardDialog.getByLabel('Nome do cartão', { exact: true }).fill('Inter Black');
  await cardDialog.getByLabel('Banco', { exact: true }).fill('Inter');
  await cardDialog.getByLabel('Dia do fechamento', { exact: true }).selectOption('1');
  await cardDialog.getByLabel('Dia do vencimento', { exact: true }).selectOption('10');
  await cardDialog.getByRole('button', { name: 'Salvar' }).click();
  await cardDialog.waitFor({ state: 'detached' });
  await page.goto(`${APP_URL}/pf`);
  for (const [value, description] of [
    ['50', 'Feira no cartão'],
    ['100', 'Supermercado no cartão'],
  ]) {
    await quickEntry(page, async (d) => {
      await d.getByLabel('Valor (R$)', { exact: true }).fill(value);
      await d.getByLabel('Descrição', { exact: true }).fill(description);
      await d.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Mercado' });
      await d.getByRole('button', { name: 'Crédito' }).click();
    });
  }
  assert(
    (await cardText(page, 'pf', 'Inter PF')).includes('R$ 490,00'),
    'compras no cartão não alteram o caixa',
  );
  const pfSummary = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert(
    pfSummary.includes('Despesas do mês R$ 150,00'),
    'compras contam como despesa no mês da compra',
  );
  await page.getByRole('link', { name: /Inter Black/ }).click();
  await page.getByText('Supermercado no cartão').waitFor();
  const invoiceText = (await page.locator('details.invoice').first().innerText()).replace(
    /\s+/g,
    ' ',
  );
  assert(invoiceText.includes('R$ 150,00'), 'fatura soma R$ 150,00 e expande as compras');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cartao-desktop.png`, fullPage: true });
  await page.getByRole('button', { name: 'Pagar fatura' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar pagamento' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await page.getByText(/Paga em/).waitFor();
  assert(
    (await page.getByRole('button', { name: 'Pagar fatura' }).count()) === 0,
    'fatura paga não oferece novo pagamento',
  );
  assert(
    (await cardText(page, 'pf', 'Inter PF')).includes('R$ 340,00'),
    'pagamento debita a conta uma única vez',
  );
  const afterPay = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert(
    afterPay.includes('Despesas do mês R$ 150,00') &&
      afterPay.includes('Caixa projetado R$ 340,00'),
    'pagamento não duplica a despesa',
  );

  // Planejamento: previsão mensal, projeção, confirmação com valor diferente e limite.
  await page.goto(`${APP_URL}/planejamento`);
  await page.getByRole('button', { name: 'Nova previsão' }).click();
  const plan = page.getByRole('dialog');
  await plan.getByLabel('Valor previsto (R$)', { exact: true }).fill('120');
  await plan.getByLabel('Descrição', { exact: true }).fill('Internet fictícia');
  await plan.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Mercado' });
  await plan.getByLabel('Repetir', { exact: true }).selectOption('mensal');
  await plan.getByRole('button', { name: 'Salvar' }).click();
  await plan.waitFor({ state: 'detached' });
  const planRow = page.locator('li', { hasText: 'Internet fictícia' }).first();
  await planRow.getByText('Previsto').waitFor();
  await page.getByText('Recorrências ativas').waitFor();
  await page.locator('li', { hasText: 'Todo mês' }).waitFor();
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await page.locator('li', { hasText: 'Internet fictícia' }).getByText('Previsto').waitFor();
  await page.getByRole('button', { name: 'Mês anterior' }).click();
  await page.goto(`${APP_URL}/pf`);
  await page.getByText('Caixa projetado').waitFor();
  await page.waitForTimeout(300);
  const projected = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert(
    projected.includes('A pagar R$ 120,00') &&
      projected.includes('Caixa atual R$ 340,00') &&
      projected.includes('Após contas previstas R$ 220,00') &&
      projected.includes('Caixa projetado R$ 220,00'),
    'previsão entra na projeção sem alterar o saldo',
  );
  assert((await cardText(page, 'pf', 'Inter PF')).includes('R$ 340,00'), 'saldo real intacto');
  await page.goto(`${APP_URL}/planejamento`);
  await page
    .locator('li', { hasText: 'Internet fictícia' })
    .getByRole('button', { name: 'Confirmar' })
    .click();
  const conf = page.getByRole('dialog');
  await conf.getByLabel('Valor real (R$)', { exact: true }).fill('99,90');
  await conf.getByRole('button', { name: 'Confirmar' }).click();
  await conf.waitFor({ state: 'detached' });
  const doneRow = page.locator('li', { hasText: 'Internet fictícia' }).first();
  await doneRow.getByText('Realizado').waitFor();
  assert(
    (await doneRow.innerText()).replace(/\s+/g, ' ').includes('previsto R$ 120,00'),
    'confirmação preserva o valor previsto',
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/planejamento-desktop.png`, fullPage: true });
  assert(
    (await cardText(page, 'pf', 'Inter PF')).includes('R$ 240,10'),
    'confirmação debita o valor real',
  );
  await page.getByRole('button', { name: 'Definir limite de Mercado' }).click();
  const lim = page.getByRole('dialog');
  await lim.getByLabel('Limite mensal (vazio = sem limite)', { exact: true }).fill('200');
  await lim.getByRole('button', { name: 'Salvar limite' }).click();
  await lim.waitFor({ state: 'detached' });
  await page.getByText(/Excedido/).waitFor();
  const month = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert(
    month.includes('Caixa projetado R$ 240,10') && month.includes('A pagar R$ 0,00'),
    'projeção após confirmar sem dupla contagem',
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pf-planejamento.png`, fullPage: true });

  // Reservas: guardar 100 e rendimento 0,50 na Inter PF; total só muda com o rendimento.
  await page.getByRole('link', { name: /Inter PF/ }).click();
  const reserves = page.getByRole('region', { name: 'Reservas' });
  await reserves.waitFor();
  async function reserve(kind, value) {
    await reserves.getByRole('button', { name: kind, exact: true }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Valor (R$)', { exact: true }).fill(value);
    await d.getByRole('button', { name: 'Salvar' }).click();
    return d;
  }
  await (await reserve('Guardar', '100')).waitFor({ state: 'detached' });
  await (await reserve('Rendimento', '0,50')).waitFor({ state: 'detached' });
  await page.getByText('Rendimento da reserva (gerencie em Reservas)').waitFor();
  const balances = (await page.locator('dl.balance-cards').innerText()).replace(/\s+/g, ' ');
  assert(
    balances.includes('Disponível R$ 140,10') &&
      balances.includes('Reservado R$ 100,50') &&
      balances.includes('Total R$ 240,60'),
    'guardar não muda o total; rendimento aumenta reservado e total',
  );
  const tooMuch = await reserve('Guardar', '1000');
  await tooMuch.getByText('Valor maior que o saldo disponível da conta').waitFor();
  await tooMuch.getByRole('button', { name: 'Cancelar' }).click();
  assert(
    (await cardText(page, 'pf', 'Inter PF')).includes('R$ 140,10'),
    'card mostra só o disponível',
  );
  const withReserve = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert(
    withReserve.includes('Caixa projetado R$ 140,10') &&
      withReserve.includes('Receitas recebidas R$ 0,00'),
    'projeção parte do disponível; rendimento não é receita',
  );

  // Meta virtual 7500 com aporte 500 → faltam 7000, sem mexer no banco; desejo vira meta.
  await page.goto(`${APP_URL}/metas`);
  await page.getByRole('button', { name: 'Nova meta' }).click();
  const goalDialog = page.getByRole('dialog');
  await goalDialog.getByLabel('Nome da meta', { exact: true }).fill('Viagem fictícia');
  await goalDialog.getByLabel('Valor-alvo (R$)', { exact: true }).fill('7.500,00');
  await goalDialog.getByRole('button', { name: 'Salvar meta' }).click();
  await goalDialog.waitFor({ state: 'detached' });
  const goalCard = page.locator('li.goal-card', { hasText: 'Viagem fictícia' });
  await goalCard.getByRole('button', { name: 'Aportar' }).click();
  const aporte = page.getByRole('dialog');
  await aporte.getByLabel('Valor (R$)', { exact: true }).fill('500');
  await aporte.getByRole('button', { name: 'Salvar' }).click();
  await aporte.waitFor({ state: 'detached' });
  await goalCard.getByText('Faltam R$ 7.000,00').waitFor();
  await page.getByRole('button', { name: 'Novo desejo' }).click();
  const wish = page.getByRole('dialog');
  await wish.getByLabel('Desejo', { exact: true }).fill('Bicicleta fictícia');
  await wish.getByLabel('Valor aproximado (opcional)', { exact: true }).fill('3000');
  await wish.getByRole('button', { name: 'Salvar desejo' }).click();
  await wish.waitFor({ state: 'detached' });
  await page
    .locator('li', { hasText: 'Bicicleta fictícia' })
    .getByRole('button', { name: 'Virar meta' })
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'Salvar meta' }).click();
  await page.getByRole('heading', { name: 'Bicicleta fictícia' }).waitFor();
  await page.getByText('Virou meta').waitFor();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/metas-desktop.png`, fullPage: true });
  assert(
    (await cardText(page, 'pf', 'Inter PF')).includes('R$ 140,10'),
    'meta virtual e desejo não alteram o banco',
  );

  // Consolidado: PF + PJ, somente leitura.
  await page.goto(`${APP_URL}/consolidado`);
  const table = page.getByRole('table');
  await table.waitFor();
  const consolidated = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert(
    consolidated.includes('Caixa atual R$ 2.140,10') &&
      consolidated.includes('Reservado hoje R$ 100,50') &&
      consolidated.includes('Total hoje R$ 2.240,60'),
    'consolidado soma PF (140,10) e PJ (2.000,00)',
  );
  assert(
    (await table.getByRole('row', { name: /Receitas recebidas/ }).innerText())
      .replace(/\s+/g, ' ')
      .endsWith('R$ 0,00 R$ 0,00 R$ 0,00'),
    'transferências PJ→PF não viram receita no consolidado',
  );
  assert(
    (await page.getByRole('button', { name: 'Lançamento rápido' }).count()) === 0,
    'consolidado não oferece lançamento',
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/consolidado-desktop.png`, fullPage: true });

  // Ocultar valores vale em todas as telas e é lembrado ao recarregar.
  await page.getByRole('button', { name: 'Ocultar valores' }).click();
  for (const path of ['consolidado', 'pf', 'metas', 'planejamento']) {
    await page.goto(`${APP_URL}/${path}`);
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.waitForTimeout(400);
    const text = await page.locator('main').innerText();
    assert(!/R\$\s?\d/.test(text) && text.includes('R$ ••••'), `valores ocultos em /${path}`);
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/oculto-desktop.png`, fullPage: true });
  await page.getByRole('button', { name: 'Mostrar valores' }).click();

  // Regras valem no banco mesmo contornando a interface (chamada direta à API).
  const api = await apiSession('marina@exemplo.test');
  const pfAccount = (await api('listAccounts')).body.data.find((a) => a.name === 'Inter PF');
  const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const future = await api('createRealizedTransaction', {
    id: crypto.randomUUID(),
    account_id: pfAccount.id,
    kind: 'receita',
    category_id: null,
    description: 'Futuro',
    payment_method: null,
    actual_amount: 1000,
    actual_date: tomorrow,
  });
  assert(
    future.status === 400 && future.body.error.message.includes('futura'),
    'API recusa data futura',
  );
  const paidInvoice = (await api('listInvoices', {})).body.data.find((i) => i.payment_id);
  const repeat = await api('payInvoice', {
    id: crypto.randomUUID(),
    invoice_id: paidInvoice.invoice_id,
    account_id: pfAccount.id,
    amount: 15000,
    payment_date: new Date().toISOString().slice(0, 10),
  });
  assert(
    repeat.status === 400 && ['23505', 'P0001'].includes(repeat.body.error.code),
    'API recusa segundo pagamento da mesma fatura',
  );
  const forged = await api('createAccount', {
    owner_id: crypto.randomUUID(),
    environment: 'PF',
    bank: 'X',
    name: 'Forjada',
    color: '#123456',
    opening_balance: 0,
    opening_date: '2026-01-01',
  });
  assert(forged.status === 400, 'API recusa owner_id forjado');
  const anon = await fetch(`${APP_URL}/api/op/listAccounts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert(anon.status === 401, 'API recusa acesso anônimo');

  // Mobile: lançamento rápido acessível.
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  await wireBackend(mobile);
  await login(mobile, 'marina@exemplo.test');
  await mobile.getByRole('link', { name: /Inter PF/ }).waitFor();
  if (SHOTS) await mobile.screenshot({ path: `${SHOTS}/pf-mobile.png`, fullPage: true });
  await mobile.getByRole('button', { name: 'Lançamento rápido' }).click();
  await mobile.getByLabel('Valor (R$)', { exact: true }).waitFor();
  if (SHOTS) await mobile.screenshot({ path: `${SHOTS}/lancamento-mobile.png` });
  assert(true, 'lançamento rápido abre no celular');
  await mobile.keyboard.press('Escape');
  // Navegação inferior no celular, com uma captura por tela.
  for (const [name, heading] of [
    ['Consolidado', 'Consolidado'],
    ['Planejamento', 'Planejamento'],
    ['Metas', 'Metas e desejos'],
    ['PJ', 'Pessoa Jurídica'],
  ]) {
    await mobile.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name }).click();
    await mobile.getByRole('heading', { name: heading, level: 1 }).waitFor();
    await mobile.waitForTimeout(300);
    if (SHOTS)
      await mobile.screenshot({
        path: `${SHOTS}/${name.toLowerCase()}-mobile.png`,
        fullPage: true,
      });
    const overflow = await mobile.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    assert(!overflow, `sem rolagem horizontal no celular: ${heading}`);
  }

  // Outra usuária não vê nada.
  const other = await browser.newPage();
  await wireBackend(other);
  await login(other, 'intrusa@exemplo.test');
  await other.getByText('Nenhuma conta cadastrada').waitFor();
  assert(true, 'outra usuária não vê contas da Marina');

  assert(
    cspViolations.length === 0,
    `app roda sob a CSP de produção sem violações${cspViolations.length ? `: ${cspViolations[0]}` : ''}`,
  );
  console.log('E2E concluído com sucesso');
} catch (error) {
  if (SHOTS) {
    for (const [i, p] of browser
      .contexts()
      .flatMap((c) => c.pages())
      .entries()) {
      await p.screenshot({ path: `${SHOTS}/falha-${i}.png`, fullPage: true }).catch(() => {});
    }
  }
  throw error;
} finally {
  await browser.close();
}
