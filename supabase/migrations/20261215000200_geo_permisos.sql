-- Los proyectos nuevos de Supabase no dan permisos automáticos sobre las tablas:
-- se otorgan acá. Las políticas RLS siguen decidiendo qué filas ve cada usuario.
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on
  public.negocios, public.miembros, public.media, public.posts,
  public.conexiones, public.contactos, public.mensajes
  to authenticated;
-- "secretos" (tokens de Meta y WhatsApp) solo para el servidor.
revoke all on public.secretos from anon, authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on all functions in schema public to service_role;
