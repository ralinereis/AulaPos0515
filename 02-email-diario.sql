-- =====================================================================
--  Agendamento do e-mail diário (rode DEPOIS de publicar a função "enviar-resumo")
--  Antes de rodar, troque as DUAS linhas marcadas com  <<< TROQUE
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Guarda o endereço do projeto e uma frase secreta no cofre (Vault) do Supabase.
-- A mesma frase deve ser cadastrada como segredo CRON_SECRET da função.
select vault.create_secret('https://SEU-PROJETO.supabase.co', 'clinica_project_url');   -- <<< TROQUE pelo Project URL
select vault.create_secret('troque-por-uma-frase-longa-e-secreta', 'clinica_cron_secret'); -- <<< TROQUE pela sua frase

-- Remove um agendamento antigo com o mesmo nome (se existir) e cria de novo.
select cron.unschedule(jobid) from cron.job where jobname = 'clinica-resumo-email';

-- Roda no minuto 0 de toda hora. A função só envia nas horas marcadas na tela
-- "Configuração de e-mail" e nunca duas vezes na mesma hora.
select cron.schedule(
  'clinica-resumo-email',
  '0 * * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'clinica_project_url')
               || '/functions/v1/enviar-resumo',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'clinica_cron_secret')),
    body    := '{"origem":"agendado"}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);

-- Para conferir:      select * from cron.job;
-- Últimas execuções:  select * from cron.job_run_details order by start_time desc limit 10;
-- Respostas da função: select * from net._http_response order by created desc limit 10;
-- Para corrigir a frase: select vault.update_secret((select id from vault.secrets where name='clinica_cron_secret'), 'nova frase');
