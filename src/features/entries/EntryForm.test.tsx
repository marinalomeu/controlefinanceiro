import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, type Mock } from 'vitest';
import * as api from '../../lib/api';
import { todayInSaoPaulo } from '../../domain/dates';
import { accountsFixture, cardsFixture, categoriesFixture } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';
import { EntryForm } from './EntryForm';

vi.mock('../../lib/api', () => ({
  listAccounts: vi.fn(),
  listCategories: vi.fn(),
  createRealizedTransaction: vi.fn(),
  createTransfer: vi.fn(),
  updateTransaction: vi.fn(),
  getTransaction: vi.fn(),
  listCards: vi.fn(),
  createPurchase: vi.fn(),
  getPurchase: vi.fn(),
  updatePurchase: vi.fn(),
}));

const mocked = api as unknown as Record<string, Mock>;

beforeEach(() => {
  vi.clearAllMocks();
  mocked.listAccounts!.mockResolvedValue(accountsFixture);
  mocked.listCategories!.mockResolvedValue(categoriesFixture);
  mocked.listCards!.mockResolvedValue(cardsFixture);
  mocked.createPurchase!.mockResolvedValue(undefined);
  mocked.updatePurchase!.mockResolvedValue(undefined);
  mocked.createRealizedTransaction!.mockResolvedValue(undefined);
  mocked.createTransfer!.mockResolvedValue(undefined);
  mocked.updateTransaction!.mockResolvedValue(undefined);
});

describe('lançamento rápido', () => {
  it('registra despesa com data atual, valor em centavos e categoria', async () => {
    const onDone = vi.fn();
    renderWithProviders(<EntryForm request={{ environment: 'PF' }} onDone={onDone} />);
    await userEvent.type(await screen.findByLabelText('Valor (R$)'), '1.234,56');
    await userEvent.type(screen.getByLabelText('Descrição'), 'Mercado');
    await userEvent.selectOptions(screen.getByLabelText('Categoria'), 'cat-luz');
    await userEvent.click(screen.getByRole('button', { name: 'Débito' }));
    await userEvent.selectOptions(screen.getByLabelText('Conta'), 'acc-pf');
    await userEvent.click(screen.getByRole('button', { name: 'Lançar' }));

    expect(mocked.createRealizedTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'despesa',
        account_id: 'acc-pf',
        category_id: 'cat-luz',
        description: 'Mercado',
        payment_method: 'debito',
        actual_amount: 123456,
        actual_date: todayInSaoPaulo(),
        id: expect.any(String),
      }),
    );
    expect(onDone).toHaveBeenCalled();
  });

  it('não oferece categorias arquivadas nem de outro ambiente', async () => {
    renderWithProviders(<EntryForm request={{ environment: 'PF' }} onDone={vi.fn()} />);
    const select = await screen.findByLabelText('Categoria');
    const labels = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(labels).toEqual(['Selecione…', 'Casa', 'Casa › Luz']);
  });

  it('com uma única conta no ambiente, ela já vem escolhida', async () => {
    renderWithProviders(
      <EntryForm request={{ environment: 'PF', mode: 'receita' }} onDone={vi.fn()} />,
    );
    await userEvent.type(await screen.findByLabelText('Valor (R$)'), '10');
    await userEvent.type(screen.getByLabelText('Origem'), 'Reembolso');
    expect(screen.getByLabelText('Conta')).toHaveValue('acc-pf');
    await userEvent.click(screen.getByRole('button', { name: 'Lançar' }));
    expect(mocked.createRealizedTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ account_id: 'acc-pf', actual_amount: 1000 }),
    );
  });

  it('valida valor inválido sem chamar o banco', async () => {
    renderWithProviders(<EntryForm request={{ environment: 'PF' }} onDone={vi.fn()} />);
    await userEvent.type(await screen.findByLabelText('Valor (R$)'), '12.34');
    await userEvent.click(screen.getByRole('button', { name: 'Lançar' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Informe um valor válido');
    expect(mocked.createRealizedTransaction).not.toHaveBeenCalled();
  });

  it('receita PJ inclui status de nota fiscal', async () => {
    renderWithProviders(
      <EntryForm request={{ environment: 'PJ', mode: 'receita' }} onDone={vi.fn()} />,
    );
    await userEvent.type(await screen.findByLabelText('Valor (R$)'), '5000');
    await userEvent.type(screen.getByLabelText('Origem'), 'Cliente fictício');
    await userEvent.selectOptions(screen.getByLabelText('Conta'), 'acc-pj');
    await userEvent.selectOptions(screen.getByLabelText('Nota fiscal'), 'emitida');
    await userEvent.click(screen.getByRole('button', { name: 'Lançar' }));
    expect(mocked.createRealizedTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'receita',
        category_id: null,
        payment_method: null,
        actual_amount: 500000,
        invoice_tax_status: 'emitida',
      }),
    );
  });

  it('transferência entre PJ e PF', async () => {
    renderWithProviders(<EntryForm request={{ mode: 'transferencia' }} onDone={vi.fn()} />);
    await userEvent.type(await screen.findByLabelText('Valor (R$)'), '200');
    await userEvent.selectOptions(screen.getByLabelText('De'), 'acc-pj');
    await userEvent.selectOptions(screen.getByLabelText('Para'), 'acc-pf');
    await userEvent.click(screen.getByRole('button', { name: 'Lançar' }));
    expect(mocked.createTransfer).toHaveBeenCalledWith(
      expect.objectContaining({
        source_account_id: 'acc-pj',
        destination_account_id: 'acc-pf',
        amount: 20000,
      }),
    );
  });

  it('reenvio após falha usa o mesmo id (sem duplicar)', async () => {
    mocked.createRealizedTransaction!.mockRejectedValueOnce({ code: 'XX000' });
    renderWithProviders(
      <EntryForm request={{ environment: 'PF', mode: 'receita' }} onDone={vi.fn()} />,
    );
    await userEvent.type(await screen.findByLabelText('Valor (R$)'), '10');
    await userEvent.type(screen.getByLabelText('Origem'), 'Reembolso');
    await userEvent.selectOptions(screen.getByLabelText('Conta'), 'acc-pf');
    await userEvent.click(screen.getByRole('button', { name: 'Lançar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível concluir');
    await userEvent.click(screen.getByRole('button', { name: 'Lançar' }));
    const ids = mocked.createRealizedTransaction!.mock.calls.map(
      (c) => (c[0] as { id: string }).id,
    );
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it('edição preserva tipo e envia apenas atualização', async () => {
    mocked.getTransaction!.mockResolvedValue({
      id: 't1',
      environment: 'PF',
      account_id: 'acc-pf',
      kind: 'despesa',
      category_id: 'cat-casa',
      description: 'Aluguel',
      payment_method: 'pix',
      status: 'realizado',
      planned_amount: null,
      planned_date: null,
      actual_amount: 150000,
      actual_date: '2026-12-05',
      invoice_tax_status: null,
      deleted_at: null,
    });
    renderWithProviders(
      <EntryForm request={{ edit: { kind: 'transaction', id: 't1' } }} onDone={vi.fn()} />,
    );
    const amount = await screen.findByLabelText('Valor (R$)');
    expect(amount).toHaveValue('1.500,00');
    expect(
      screen.queryByRole('radiogroup', { name: 'Tipo de lançamento' }),
    ).not.toBeInTheDocument();
    await userEvent.clear(amount);
    await userEvent.type(amount, '1.450,00');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(mocked.updateTransaction).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ actual_amount: 145000, category_id: 'cat-casa' }),
    );
    expect(mocked.createRealizedTransaction).not.toHaveBeenCalled();
  });

  it('crédito cria compra parcelada no cartão, sem conta', async () => {
    renderWithProviders(<EntryForm request={{ environment: 'PF' }} onDone={vi.fn()} />);
    await userEvent.type(await screen.findByLabelText('Valor (R$)'), '100');
    await userEvent.type(screen.getByLabelText('Descrição'), 'Geladeira');
    await userEvent.selectOptions(screen.getByLabelText('Categoria'), 'cat-casa');
    await userEvent.click(screen.getByRole('button', { name: 'Crédito' }));
    expect(screen.queryByLabelText('Conta')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Cartão')).toHaveValue('card-pf');
    await userEvent.selectOptions(screen.getByLabelText('Parcelas'), '3');
    expect(screen.getByText(/1x de R\$\s33,34 \+ 2x de R\$\s33,33/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Lançar' }));
    expect(mocked.createPurchase).toHaveBeenCalledWith(
      expect.objectContaining({
        card_id: 'card-pf',
        category_id: 'cat-casa',
        amount: 10000,
        installments: 3,
        purchase_date: todayInSaoPaulo(),
      }),
    );
    expect(mocked.createRealizedTransaction).not.toHaveBeenCalled();
  });

  it('edição de compra no cartão não permite trocar para despesa de conta', async () => {
    mocked.getPurchase!.mockResolvedValue({
      id: 'p1',
      environment: 'PF',
      card_id: 'card-pf',
      category_id: 'cat-luz',
      description: 'Ventilador',
      purchase_date: '2026-12-01',
      amount: 30000,
      installments: 2,
      deleted_at: null,
    });
    renderWithProviders(
      <EntryForm request={{ edit: { kind: 'purchase', id: 'p1' } }} onDone={vi.fn()} />,
    );
    expect(await screen.findByLabelText('Valor (R$)')).toHaveValue('300,00');
    expect(screen.queryByRole('button', { name: 'Pix' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Parcelas')).toHaveValue('2');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(mocked.updatePurchase).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ amount: 30000, installments: 2, card_id: 'card-pf' }),
    );
  });
});
