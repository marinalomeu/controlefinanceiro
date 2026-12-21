// Teste ponta a ponta do núcleo financeiro pela interface, contra PostgREST + Postgres reais.
// O Auth do Supabase é simulado: o login devolve um JWT assinado com o segredo do PostgREST.
// Pré-requisitos: e2e/stack.sh em execução e o app servido em APP_URL (build com
// VITE_SUPABASE_URL=http://supabase.test).
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const APP_URL = process.env.APP_URL ?? 'http://localhost:4173';
const API_URL = process.env.API_URL ?? 'http://localhost:3000';
const SECRET = process.env.E2E_JWT_SECRET ?? 'segredo-de-teste-local-com-32-caracteres-ou-mais';
const SHOTS = process.env.SCREENSHOT_DIR;
const USERS = {
  'marina@exemplo.test': '00000000-0000-0000-0000-0000000000e1',
  'intrusa@exemplo.test': '00000000-0000-0000-0000-0000000000e2',
};

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(sub, email) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 })}`;
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
}

async function wireBackend(page) {
  await page.route('http://supabase.test/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === '/auth/v1/token') {
      const { email, password } = JSON.parse(req.postData() ?? '{}');
      const id = USERS[email];
      if (!id || password !== 'senha-ficticia') {
        return route.fulfill({
          status: 400,
          json: { error: 'invalid_grant', error_description: 'Invalid login credentials' },
        });
      }
      const user = {
        id,
        email,
        aud: 'authenticated',
        role: 'authenticated',
        app_metadata: {},
        user_metadata: {},
        created_at: new Date().toISOString(),
      };
      return route.fulfill({
        json: {
          access_token: jwt(id, email),
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          refresh_token: 'r',
          user,
        },
      });
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, body: '' });
    if (url.pathname.startsWith('/rest/v1/')) {
      const target = API_URL + url.pathname.replace('/rest/v1', '') + url.search;
      const response = await route.fetch({ url: target });
      return route.fulfill({ response });
    }
    return route.fulfill({ status: 404, json: {} });
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`);
  console.log(`ok   ${msg}`);
}

async function login(page, email) {
  await page.goto(`${APP_URL}/login`);
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill('senha-ficticia');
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
    afterPay.includes('Despesas do mês R$ 150,00') && afterPay.includes('Faturas pagas R$ 150,00'),
    'pagamento não duplica a despesa',
  );

  // Regras valem no banco mesmo contornando a interface (chamada direta à API).
  const token = jwt(USERS['marina@exemplo.test'], 'marina@exemplo.test');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const accountsRes = await fetch(`${API_URL}/accounts?select=id,name`, { headers });
  const pfAccount = (await accountsRes.json()).find((a) => a.name === 'Inter PF');
  const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const future = await fetch(`${API_URL}/transactions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      account_id: pfAccount.id,
      kind: 'receita',
      description: 'Futuro',
      actual_amount: 1000,
      actual_date: tomorrow,
    }),
  });
  const futureBody = await future.json();
  assert(future.status === 400 && futureBody.message.includes('futura'), 'API recusa data futura');
  const invoicesRes = await fetch(`${API_URL}/invoice_summaries?select=invoice_id,payment_id`, {
    headers,
  });
  const paidInvoice = (await invoicesRes.json()).find((i) => i.payment_id);
  const repeat = await fetch(`${API_URL}/invoice_payments`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      invoice_id: paidInvoice.invoice_id,
      account_id: pfAccount.id,
      amount: 15000,
      payment_date: new Date().toISOString().slice(0, 10),
    }),
  });
  assert(repeat.status === 409, 'API recusa segundo pagamento da mesma fatura');
  const forged = await fetch(`${API_URL}/accounts`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      owner_id: USERS['intrusa@exemplo.test'],
      environment: 'PF',
      bank: 'X',
      name: 'Forjada',
      opening_date: '2026-01-01',
    }),
  });
  assert(forged.status === 401 || forged.status === 403, 'API recusa owner_id forjado');
  const anon = await fetch(`${API_URL}/accounts`);
  assert(anon.status === 401 || anon.status === 403, 'API recusa acesso anônimo');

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

  // Outra usuária não vê nada.
  const other = await browser.newPage();
  await wireBackend(other);
  await login(other, 'intrusa@exemplo.test');
  await other.getByText('Nenhuma conta cadastrada').waitFor();
  assert(true, 'outra usuária não vê contas da Marina');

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
