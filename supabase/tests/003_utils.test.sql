begin;
select tests.login_as(gen_random_uuid());
select tests.assert(public.today_sp() = (now() at time zone 'America/Sao_Paulo')::date, 'today_sp usa fuso de São Paulo');
reset role;
select tests.login_anon();
select tests.assert_fails($$select public.today_sp()$$, 'anon não executa today_sp', '42501');
rollback;
