// Operações de dados da API. Cada uma valida a forma da entrada (zod) e executa SQL fixo,
// dentro da transação em nome da usuária (ver db.asUser). As regras financeiras continuam
// no banco: RLS, constraints, grants por coluna e triggers recusam o que for inválido.
import { z } from 'zod';
import type { Query, Row } from './db';

const id = z.guid();
const date = z.iso.date();
const cents = z.int();
const environment = z.enum(['PF', 'PJ']);
const name = z.string().max(200);
const longText = z.string().max(2000);
const enumValue = z.string().min(1).max(40); // validado pelo tipo enum do banco
const timestamp = z.string().max(40).nullable(); // archived_at

type Values = Record<string, unknown>;

function columns(data: Values): [string[], unknown[]] {
  const entries = Object.entries(data).filter(([, v]) => v !== undefined);
  return [entries.map(([k]) => k), entries.map(([, v]) => v)];
}

// Os nomes de coluna vêm das chaves de esquemas zod estritos (lista fixa), nunca do cliente.
const ident = (column: string) => `"${column.replace(/"/g, '')}"`;

/**
 * Inserção idempotente: o id é gerado no cliente; se um reenvio (rede instável, duplo clique)
 * encontrar o id já gravado, a operação anterior teve sucesso e nada é duplicado.
 */
async function insert(q: Query, table: string, data: Values): Promise<void> {
  const [cols, values] = columns(data);
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
  await q(
    `insert into public.${table} (${cols.map(ident).join(', ')}) values (${placeholders})
     on conflict (id) do nothing`,
    values,
  );
}

async function update(q: Query, table: string, rowId: string, patch: Values): Promise<void> {
  const [cols, values] = columns(patch);
  if (cols.length === 0) return;
  const sets = cols.map((c, i) => `${ident(c)} = $${i + 2}`).join(', ');
  await q(`update public.${table} set ${sets} where id = $1`, [rowId, ...values]);
}

async function softDelete(q: Query, table: string, rowId: string): Promise<void> {
  await q(`update public.${table} set deleted_at = now() where id = $1`, [rowId]);
}

async function one(q: Query, text: string, values: unknown[]): Promise<Row> {
  const rows = await q(text, values);
  if (!rows[0]) throw Object.assign(new Error('não encontrado'), { code: 'P0002' });
  return rows[0];
}

const byId = z.strictObject({ id });

interface Op<S extends z.ZodType> {
  input: S;
  run: (q: Query, input: z.infer<S>) => Promise<unknown>;
}
const op = <S extends z.ZodType>(
  input: S,
  run: (q: Query, input: z.infer<S>) => Promise<unknown>,
) => ({ input, run }) as Op<z.ZodType>;
const ok = () => null;

// ---------------------------------------------------------------------------
// Contas, categorias e lançamentos
// ---------------------------------------------------------------------------
const accountFields = {
  bank: name,
  name,
  color: enumValue,
  opening_balance: cents,
  opening_date: date,
};

const transactionPatch = z.strictObject({
  account_id: id.optional(),
  category_id: id.nullable().optional(),
  description: longText.optional(),
  payment_method: enumValue.nullable().optional(),
  actual_amount: cents.optional(),
  actual_date: date.optional(),
  invoice_tax_status: enumValue.optional(),
});

const plannedPatch = z.strictObject({
  account_id: id.optional(),
  category_id: id.nullable().optional(),
  description: longText.optional(),
  payment_method: enumValue.nullable().optional(),
  planned_amount: cents.optional(),
  planned_date: date.optional(),
  is_estimate: z.boolean().optional(),
  invoice_tax_status: enumValue.optional(),
});

const transferFields = {
  source_account_id: id,
  destination_account_id: id,
  amount: cents,
  transfer_date: date,
  description: longText.nullable(),
};

const purchaseFields = {
  card_id: id,
  category_id: id,
  description: longText,
  purchase_date: date,
  amount: cents,
  installments: z.int().min(1).max(99),
};

const cardFields = {
  name,
  bank: name,
  color: enumValue,
  closing_day: z.int(),
  due_day: z.int(),
};

const TRANSACTION_COLUMNS =
  'id, environment, account_id, kind, category_id, description, payment_method, status, planned_amount, planned_date, actual_amount, actual_date, invoice_tax_status, deleted_at, recurrence_id, occurrence_date, is_estimate';

const INVOICE_COLUMNS =
  'invoice_id, environment, card_id, reference_month, closing_date, due_date, total_amount, items, payment_id, paid_amount, payment_date, payment_account_id, status';

const period = z.strictObject({ environment, from: date, to: date });

async function generateOccurrences(q: Query, until: string): Promise<void> {
  await q('select public.generate_occurrences($1)', [until]);
}

export const OPS: Record<string, Op<z.ZodType>> = {
  listAccounts: op(z.strictObject({}), async (q) => {
    return q(
      `select a.id, a.environment, a.bank, a.name, a.color, a.opening_balance, a.opening_date,
              a.archived_at,
              coalesce(b.total_balance, 0) as total_balance,
              coalesce(b.reserved_balance, 0) as reserved_balance,
              coalesce(b.available_balance, 0) as available_balance
         from public.accounts a
         left join public.account_balances b on b.account_id = a.id
        order by a.name`,
    );
  }),
  createAccount: op(z.strictObject({ environment, ...accountFields }), async (q, input) => {
    await insert(q, 'accounts', input);
    return ok();
  }),
  updateAccount: op(
    z.strictObject({
      id,
      patch: z.strictObject({
        bank: name.optional(),
        name: name.optional(),
        color: enumValue.optional(),
        opening_balance: cents.optional(),
        opening_date: date.optional(),
        archived_at: timestamp.optional(),
      }),
    }),
    async (q, { id: rowId, patch }) => {
      await update(q, 'accounts', rowId, patch);
      return ok();
    },
  ),

  listCategories: op(z.strictObject({}), (q) =>
    q(
      'select id, environment, parent_id, name, color, archived_at from public.categories order by name',
    ),
  ),
  createCategory: op(
    z.strictObject({ environment, parent_id: id.nullable(), name, color: enumValue }),
    async (q, input) => {
      await insert(q, 'categories', input);
      return ok();
    },
  ),
  updateCategory: op(
    z.strictObject({
      id,
      patch: z.strictObject({
        name: name.optional(),
        color: enumValue.optional(),
        archived_at: timestamp.optional(),
      }),
    }),
    async (q, { id: rowId, patch }) => {
      await update(q, 'categories', rowId, patch);
      return ok();
    },
  ),

  listLedger: op(period, (q, p) =>
    q(
      `select account_id, environment, entry_date, source, source_id, amount, description,
              category_id, payment_method, counterpart_account_id
         from public.ledger_entries
        where environment = $1 and source <> 'saldo_inicial'
          and entry_date between $2 and $3
        order by entry_date desc`,
      [p.environment, p.from, p.to],
    ),
  ),
  getStatement: op(
    z.strictObject({ accountId: id, from: date, to: date }),
    async (q, { accountId, from, to }) => {
      const opening = await one(q, 'select public.account_balance_before($1, $2) as v', [
        accountId,
        from,
      ]);
      const entries = await q('select * from public.account_statement($1, $2, $3)', [
        accountId,
        from,
        to,
      ]);
      return { openingBalance: opening.v ?? 0, entries };
    },
  ),

  getTransaction: op(byId, (q, { id: rowId }) =>
    one(q, 'select * from public.transactions where id = $1', [rowId]),
  ),
  createRealizedTransaction: op(
    z.strictObject({
      id,
      account_id: id,
      kind: z.enum(['receita', 'despesa']),
      category_id: id.nullable(),
      description: longText,
      payment_method: enumValue.nullable(),
      actual_amount: cents,
      actual_date: date,
      invoice_tax_status: enumValue.optional(),
    }),
    async (q, input) => {
      await insert(q, 'transactions', { ...input, status: 'realizado' });
      return ok();
    },
  ),
  updateTransaction: op(z.strictObject({ id, patch: transactionPatch }), async (q, input) => {
    await update(q, 'transactions', input.id, input.patch);
    return ok();
  }),
  deleteTransaction: op(byId, async (q, { id: rowId }) => {
    await softDelete(q, 'transactions', rowId);
    return ok();
  }),

  getTransfer: op(byId, (q, { id: rowId }) =>
    one(q, 'select * from public.transfers where id = $1', [rowId]),
  ),
  createTransfer: op(z.strictObject({ id, ...transferFields }), async (q, input) => {
    await insert(q, 'transfers', input);
    return ok();
  }),
  updateTransfer: op(
    z.strictObject({ id, patch: z.strictObject(transferFields).partial() }),
    async (q, input) => {
      await update(q, 'transfers', input.id, input.patch);
      return ok();
    },
  ),
  deleteTransfer: op(byId, async (q, { id: rowId }) => {
    await softDelete(q, 'transfers', rowId);
    return ok();
  }),

  createAdjustment: op(
    z.strictObject({ id, account_id: id, amount: cents, adjustment_date: date, reason: longText }),
    async (q, input) => {
      await insert(q, 'balance_adjustments', input);
      return ok();
    },
  ),
  deleteAdjustment: op(byId, async (q, { id: rowId }) => {
    await softDelete(q, 'balance_adjustments', rowId);
    return ok();
  }),

  // -------------------------------------------------------------------------
  // Cartões
  // -------------------------------------------------------------------------
  listCards: op(z.strictObject({}), (q) =>
    q(
      'select id, environment, name, bank, color, closing_day, due_day, archived_at from public.cards order by name',
    ),
  ),
  createCard: op(z.strictObject({ environment, ...cardFields }), async (q, input) => {
    await insert(q, 'cards', input);
    return ok();
  }),
  updateCard: op(
    z.strictObject({
      id,
      patch: z.strictObject({ ...cardFields, archived_at: timestamp }).partial(),
    }),
    async (q, input) => {
      await update(q, 'cards', input.id, input.patch);
      return ok();
    },
  ),
  listInvoices: op(
    z.strictObject({
      environment: environment.optional(),
      cardId: id.optional(),
      fromMonth: date.optional(),
    }),
    (q, p) =>
      q(
        `select ${INVOICE_COLUMNS} from public.invoice_summaries
          where ($1::public.environment is null or environment = $1)
            and ($2::uuid is null or card_id = $2)
            and ($3::date is null or reference_month >= $3)
          order by reference_month desc`,
        [p.environment ?? null, p.cardId ?? null, p.fromMonth ?? null],
      ),
  ),
  listInstallments: op(z.strictObject({ invoiceId: id }), (q, { invoiceId }) =>
    q(
      `select purchase_id, invoice_id, number, installments, amount, description, category_id,
              purchase_date, purchase_amount
         from public.card_installments where invoice_id = $1 order by purchase_date`,
      [invoiceId],
    ),
  ),
  getPurchase: op(byId, (q, { id: rowId }) =>
    one(q, 'select * from public.card_purchases where id = $1', [rowId]),
  ),
  createPurchase: op(z.strictObject({ id, ...purchaseFields }), async (q, input) => {
    await insert(q, 'card_purchases', input);
    return ok();
  }),
  updatePurchase: op(
    z.strictObject({ id, patch: z.strictObject(purchaseFields).partial() }),
    async (q, input) => {
      await update(q, 'card_purchases', input.id, input.patch);
      return ok();
    },
  ),
  deletePurchase: op(byId, async (q, { id: rowId }) => {
    await softDelete(q, 'card_purchases', rowId);
    return ok();
  }),
  payInvoice: op(
    z.strictObject({ id, invoice_id: id, account_id: id, amount: cents, payment_date: date }),
    async (q, input) => {
      await insert(q, 'invoice_payments', input);
      return ok();
    },
  ),
  updatePayment: op(
    z.strictObject({
      id,
      patch: z.strictObject({ account_id: id, amount: cents, payment_date: date }),
    }),
    async (q, input) => {
      await update(q, 'invoice_payments', input.id, input.patch);
      return ok();
    },
  ),
  undoPayment: op(byId, async (q, { id: rowId }) => {
    await softDelete(q, 'invoice_payments', rowId);
    return ok();
  }),
  listExpenses: op(period, (q, p) =>
    q(
      `select environment, entry_date, source, source_id, amount, description, category_id,
              payment_method, account_id, card_id, installments
         from public.expense_entries
        where environment = $1 and entry_date between $2 and $3
        order by entry_date desc`,
      [p.environment, p.from, p.to],
    ),
  ),

  // -------------------------------------------------------------------------
  // Planejamento
  // -------------------------------------------------------------------------
  generateOccurrences: op(z.strictObject({ until: date }), async (q, { until }) => {
    await generateOccurrences(q, until);
    return ok();
  }),
  listPlanned: op(period, (q, p) =>
    q(
      `select ${TRANSACTION_COLUMNS} from public.transactions
        where environment = $1 and deleted_at is null and planned_date between $2 and $3
        order by planned_date`,
      [p.environment, p.from, p.to],
    ),
  ),
  listOverdue: op(z.strictObject({ environment, today: date }), (q, p) =>
    q(
      `select ${TRANSACTION_COLUMNS} from public.transactions
        where environment = $1 and status = 'previsto' and deleted_at is null
          and planned_date < $2
        order by planned_date`,
      [p.environment, p.today],
    ),
  ),
  listPendingTaxInvoices: op(z.strictObject({}), (q) =>
    q(
      `select ${TRANSACTION_COLUMNS} from public.transactions
        where environment = 'PJ' and kind = 'receita' and status = 'realizado'
          and invoice_tax_status = 'pendente' and deleted_at is null
        order by actual_date`,
    ),
  ),
  createPlanned: op(
    z.strictObject({
      id,
      account_id: id,
      kind: z.enum(['receita', 'despesa']),
      category_id: id.nullable(),
      description: longText,
      payment_method: enumValue.nullable(),
      planned_amount: cents,
      planned_date: date,
      is_estimate: z.boolean(),
      invoice_tax_status: enumValue.optional(),
    }),
    async (q, input) => {
      await insert(q, 'transactions', { ...input, status: 'previsto' });
      return ok();
    },
  ),
  updatePlanned: op(z.strictObject({ id, patch: plannedPatch }), async (q, input) => {
    await update(q, 'transactions', input.id, input.patch);
    return ok();
  }),
  confirmPlanned: op(
    z.strictObject({ id, account_id: id, actual_amount: cents, actual_date: date }),
    async (q, { id: rowId, ...data }) => {
      await update(q, 'transactions', rowId, { ...data, status: 'realizado' });
      return ok();
    },
  ),
  setPlannedStatus: op(
    z.strictObject({ id, status: z.enum(['previsto', 'cancelado']) }),
    async (q, { id: rowId, status }) => {
      const patch =
        status === 'previsto' ? { status, actual_amount: null, actual_date: null } : { status };
      await update(q, 'transactions', rowId, patch);
      return ok();
    },
  ),
  listRecurrences: op(z.strictObject({ environment }), (q, { environment: env }) =>
    q(
      `select id, environment, account_id, kind, category_id, description, payment_method, amount,
              is_estimate, frequency, start_date, end_date
         from public.recurrence_rules where environment = $1 order by description`,
      [env],
    ),
  ),
  createRecurrence: op(
    z.strictObject({
      rule: z.strictObject({
        id,
        account_id: id,
        kind: z.enum(['receita', 'despesa']),
        category_id: id.nullable(),
        description: longText,
        payment_method: enumValue.nullable(),
        amount: cents,
        is_estimate: z.boolean(),
        frequency: enumValue,
        start_date: date,
        end_date: date.nullable(),
      }),
      generateUntil: date,
    }),
    async (q, { rule, generateUntil }) => {
      await insert(q, 'recurrence_rules', rule);
      await generateOccurrences(q, generateUntil);
      return ok();
    },
  ),
  endRecurrence: op(z.strictObject({ ruleId: id, from: date }), async (q, p) => {
    await q('select public.end_recurrence($1, $2)', [p.ruleId, p.from]);
    return ok();
  }),
  updateRecurrenceFrom: op(
    z.strictObject({
      transactionId: id,
      account_id: id,
      category_id: id.nullable(),
      description: longText,
      payment_method: enumValue.nullable(),
      amount: cents,
      is_estimate: z.boolean(),
      start_date: date,
    }),
    async (q, p) => {
      await q('select public.update_recurrence_from($1, $2, $3, $4, $5, $6, $7, $8)', [
        p.transactionId,
        p.account_id,
        p.category_id,
        p.description,
        p.payment_method,
        p.amount,
        p.is_estimate,
        p.start_date,
      ]);
      return ok();
    },
  ),
  getMonthOverview: op(
    z.strictObject({ environment, month: date, monthEnd: date }),
    async (q, p) => {
      await generateOccurrences(q, p.monthEnd);
      return one(q, 'select * from public.month_overview($1, $2)', [p.environment, p.month]);
    },
  ),
  getCategoryStatus: op(z.strictObject({ environment, month: date }), (q, p) =>
    q('select * from public.category_month_status($1, $2)', [p.environment, p.month]),
  ),
  setCategoryBudget: op(
    z.strictObject({
      categoryId: id,
      month: date,
      amount: cents.nullable(),
      scope: z.enum(['mes', 'futuros']),
    }),
    async (q, p) => {
      await q('select public.set_category_budget($1, $2, $3, $4)', [
        p.categoryId,
        p.month,
        p.amount,
        p.scope,
      ]);
      return ok();
    },
  ),

  // -------------------------------------------------------------------------
  // Reservas, metas e desejos
  // -------------------------------------------------------------------------
  listReserveMovements: op(
    z.union([z.strictObject({ accountId: id }), z.strictObject({ goalId: id })]),
    (q, filter) => {
      const [column, value] =
        'accountId' in filter ? ['account_id', filter.accountId] : ['goal_id', filter.goalId];
      return q(
        `select id, environment, account_id, goal_id, kind, amount, movement_date, reason
           from public.reserve_movements
          where deleted_at is null and ${column} = $1
          order by movement_date desc, created_at desc`,
        [value],
      );
    },
  ),
  createReserveMovement: op(
    z.strictObject({
      id,
      account_id: id.nullable(),
      goal_id: id.nullable(),
      kind: enumValue,
      amount: cents,
      movement_date: date,
      reason: longText.nullable(),
    }),
    async (q, input) => {
      await insert(q, 'reserve_movements', input);
      return ok();
    },
  ),
  updateReserveMovement: op(
    z.strictObject({
      id,
      patch: z.strictObject({ amount: cents, movement_date: date, reason: longText.nullable() }),
    }),
    async (q, input) => {
      await update(q, 'reserve_movements', input.id, input.patch);
      return ok();
    },
  ),
  deleteReserveMovement: op(byId, async (q, { id: rowId }) => {
    await softDelete(q, 'reserve_movements', rowId);
    return ok();
  }),
  listGoals: op(z.strictObject({ environment }), (q, { environment: env }) =>
    q(
      `select goal_id, environment, title, target_amount, account_id, archived_at, saved_amount,
              remaining_amount
         from public.goal_progress where environment = $1 order by created_at`,
      [env],
    ),
  ),
  createGoal: op(
    z.strictObject({
      id,
      environment,
      title: name,
      target_amount: cents,
      account_id: id.nullable(),
    }),
    async (q, input) => {
      await insert(q, 'goals', input);
      return ok();
    },
  ),
  updateGoal: op(
    z.strictObject({
      id,
      patch: z.strictObject({
        title: name.optional(),
        target_amount: cents.optional(),
        archived_at: timestamp.optional(),
      }),
    }),
    async (q, input) => {
      await update(q, 'goals', input.id, input.patch);
      return ok();
    },
  ),
  deleteGoal: op(byId, async (q, { id: rowId }) => {
    await softDelete(q, 'goals', rowId);
    return ok();
  }),
  listWishes: op(z.strictObject({ environment }), (q, { environment: env }) =>
    q(
      `select id, environment, title, target_amount, notes, converted_goal_id
         from public.wishes where environment = $1 and deleted_at is null order by created_at`,
      [env],
    ),
  ),
  createWish: op(
    z.strictObject({
      id,
      environment,
      title: name,
      target_amount: cents.nullable(),
      notes: longText.nullable(),
    }),
    async (q, input) => {
      await insert(q, 'wishes', input);
      return ok();
    },
  ),
  updateWish: op(
    z.strictObject({
      id,
      patch: z.strictObject({
        title: name,
        target_amount: cents.nullable(),
        notes: longText.nullable(),
      }),
    }),
    async (q, input) => {
      await update(q, 'wishes', input.id, input.patch);
      return ok();
    },
  ),
  deleteWish: op(byId, async (q, { id: rowId }) => {
    await softDelete(q, 'wishes', rowId);
    return ok();
  }),
  convertWishToGoal: op(
    z.strictObject({
      wishId: id,
      goalId: id,
      title: name,
      target: cents,
      accountId: id.nullable(),
    }),
    async (q, p) => {
      await q('select public.convert_wish_to_goal($1, $2, $3, $4, $5)', [
        p.wishId,
        p.goalId,
        p.title,
        p.target,
        p.accountId,
      ]);
      return ok();
    },
  ),
};
