-- Resultado financeiro observável; precisa ser idêntico antes do backup e depois da restauração.
\pset tuples_only on
\pset format unaligned
select 'saldo ' || account_id || ' ' || total_balance || ' ' || reserved_balance || ' ' || available_balance
  from public.account_balances order by account_id;
select 'fatura ' || reference_month || ' ' || total_amount || ' ' || status || ' ' || coalesce(paid_amount, 0)
  from public.invoice_summaries order by reference_month;
select 'meta ' || title || ' ' || saved_amount || ' ' || remaining_amount from public.goal_progress order by title;
select 'previstos ' || count(*) from public.transactions where status = 'previsto' and deleted_at is null;
select 'excluidos ' || count(*) from public.transactions where deleted_at is not null;
select 'limite ' || public.budget_for('c0000000-0000-0000-0000-0000000000b1', '2027-03-01');
select 'auditoria ' || count(*) from public.audit_events;
select 'extrato ' || string_agg(source || ':' || amount || ':' || running_balance, ',' order by entry_date, source)
  from public.account_statement('a0000000-0000-0000-0000-0000000000b1', '2026-01-01', '2026-12-31');
