-- Tareas automáticas de Geo.
-- Antes de que funcionen hay que guardar dos datos en el Vault (ver GUIA-SERVIDOR.md):
--   select vault.create_secret('https://TU-PROYECTO.supabase.co', 'project_url');
--   select vault.create_secret('UNA-CLAVE-LARGA-AL-AZAR', 'cron_secret');

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.llamar_funcion(nombre text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/' || nombre,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000);
end $$;
revoke execute on function public.llamar_funcion(text) from public, anon, authenticated;

-- Publica lo que ya está en hora, cada 5 minutos
select cron.schedule('geo-publicar', '*/5 * * * *', $$ select public.llamar_funcion('publicar') $$);
-- Completa el calendario de la semana con el piloto automático, una vez por día
select cron.schedule('geo-planificar', '17 11 * * *', $$ select public.llamar_funcion('planificar') $$);
