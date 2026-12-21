-- Projeção de caixa (definição aprovada em PRD/BUSINESS_RULES, 21/12/2026):
--   Caixa atual             = saldo disponível real (sem reservas);
--   Após contas previstas   = caixa atual - saídas pendentes até o fim do mês selecionado
--                             (despesas previstas, inclusive atrasadas, e faturas não pagas);
--   Caixa projetado         = após contas + recebimentos previstos pendentes no mesmo horizonte.
-- Exemplo: 5000 disponíveis, 2300 a pagar, 1000 a receber -> 5000 / 2700 / 3700.
-- Somente leitura: consultar não altera saldo nem status. O tipo de retorno muda, então a
-- função é recriada (projected_balance mantém o mesmo cálculo).
drop function public.month_overview(public.environment, date);

create function public.month_overview(p_environment public.environment, p_month date)
returns table (
  current_balance bigint,
  income_received bigint,
  income_pending bigint,
  expenses_month bigint,
  expenses_pending bigint,
  invoices_pending bigint,
  overdue_count integer,
  projected_balance bigint,
  pending_outflows bigint,
  pending_inflows bigint,
  after_bills_balance bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with bounds as (
    select date_trunc('month', p_month)::date as m_start,
           (date_trunc('month', p_month) + interval '1 month - 1 day')::date as m_end,
           public.today_sp() as today
  ),
  bal as (
    select coalesce(sum(l.amount), 0)::bigint as now_total,
           coalesce(sum(l.amount) filter (where l.entry_date <= b.m_end), 0)::bigint as at_end
    from bounds b left join public.ledger_entries l on l.environment = p_environment
  ),
  res as (
    select coalesce(sum(r.amount), 0)::bigint as now_reserved,
           coalesce(sum(r.amount) filter (where r.movement_date <= b.m_end), 0)::bigint as at_end
    from bounds b left join public.reserve_entries r on r.environment = p_environment
  ),
  pend as (
    select
      coalesce(sum(t.planned_amount) filter (where t.kind = 'receita' and t.planned_date between b.m_start and b.m_end), 0)::bigint as inc_month,
      coalesce(sum(t.planned_amount) filter (where t.kind = 'despesa' and t.planned_date between b.m_start and b.m_end), 0)::bigint as exp_month,
      coalesce(sum(t.planned_amount) filter (where t.kind = 'receita' and t.planned_date <= b.m_end), 0)::bigint as inc_until_end,
      coalesce(sum(t.planned_amount) filter (where t.kind = 'despesa' and t.planned_date <= b.m_end), 0)::bigint as exp_until_end,
      count(*) filter (where t.planned_date < b.today)::int as overdue
    from bounds b
    left join public.transactions t
      on t.environment = p_environment and t.status = 'previsto' and t.deleted_at is null
  ),
  inv as (
    select
      coalesce(sum(i.total_amount) filter (where i.due_date between b.m_start and b.m_end), 0)::bigint as due_month,
      coalesce(sum(i.total_amount) filter (where i.due_date <= b.m_end), 0)::bigint as due_until_end
    from bounds b
    left join public.invoice_summaries i
      on i.environment = p_environment and i.payment_id is null and i.total_amount > 0
  ),
  realized as (
    select
      coalesce((select sum(t.actual_amount) from public.transactions t
                where t.environment = p_environment and t.kind = 'receita' and t.status = 'realizado'
                  and t.deleted_at is null and t.actual_date between b.m_start and b.m_end), 0)::bigint as inc,
      coalesce((select sum(e.amount) from public.expense_entries e
                where e.environment = p_environment and e.entry_date between b.m_start and b.m_end), 0)::bigint as exp
    from bounds b
  )
  select
    bal.now_total - res.now_reserved,
    realized.inc,
    pend.inc_month,
    realized.exp,
    pend.exp_month,
    inv.due_month,
    pend.overdue,
    case when b.m_end < b.today then bal.at_end - res.at_end
         else bal.now_total - res.now_reserved - pend.exp_until_end - inv.due_until_end
              + pend.inc_until_end end,
    pend.exp_until_end + inv.due_until_end,
    pend.inc_until_end,
    bal.now_total - res.now_reserved - pend.exp_until_end - inv.due_until_end
  from bounds b, bal, res, pend, inv, realized
$$;
revoke execute on function public.month_overview(public.environment, date) from public, anon;
grant execute on function public.month_overview(public.environment, date) to authenticated;
