-- Geo · community manager con IA: esquema, seguridad y almacenamiento

create extension if not exists pgcrypto;

-- Negocios (cada cuenta puede tener uno propio o unirse a otro con un código)
create table public.negocios (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  marca jsonb not null default '{}'::jsonb,
  ajustes jsonb not null default '{"autopiloto":false,"aprobar":false,"promo_whatsapp":false,"link_whatsapp":true,"zona":"America/Argentina/Buenos_Aires"}'::jsonb,
  codigo text not null unique default encode(gen_random_bytes(5), 'hex'),
  creado_por uuid references auth.users on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.miembros (
  negocio_id uuid not null references public.negocios on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  rol text not null default 'editor' check (rol in ('duenio', 'editor')),
  email text,
  created_at timestamptz not null default now(),
  primary key (negocio_id, user_id)
);

create or replace function public.es_miembro(n uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from miembros where negocio_id = n and user_id = auth.uid())
$$;

create or replace function public.es_duenio(n uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from miembros where negocio_id = n and user_id = auth.uid() and rol = 'duenio')
$$;

create or replace function public.crear_negocio(p_nombre text) returns uuid
language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  insert into negocios (nombre, marca, creado_por)
    values (p_nombre, jsonb_build_object('nombre', p_nombre), auth.uid())
    returning id into nid;
  insert into miembros (negocio_id, user_id, rol, email)
    values (nid, auth.uid(), 'duenio', auth.jwt() ->> 'email');
  insert into conexiones (negocio_id) values (nid);
  return nid;
end $$;

create or replace function public.unirse(p_codigo text) returns uuid
language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  select id into nid from negocios where codigo = lower(trim(p_codigo));
  if nid is null then raise exception 'Código inválido'; end if;
  insert into miembros (negocio_id, user_id, rol, email)
    values (nid, auth.uid(), 'editor', auth.jwt() ->> 'email')
    on conflict do nothing;
  return nid;
end $$;

create or replace function public.nuevo_codigo(n uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text := encode(gen_random_bytes(5), 'hex');
begin
  if not es_duenio(n) then raise exception 'Solo el dueño puede cambiar el código'; end if;
  update negocios set codigo = c where id = n;
  return c;
end $$;

-- Biblioteca de fotos y videos
create table public.media (
  negocio_id uuid not null references public.negocios on delete cascade,
  id text not null,
  path text,
  data jsonb not null,
  creado_por uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (negocio_id, id)
);

-- Publicaciones (el calendario)
create table public.posts (
  negocio_id uuid not null references public.negocios on delete cascade,
  id text not null,
  data jsonb not null,
  estado text,
  red text,
  publicar_en timestamptz,
  updated_at timestamptz not null default now(),
  primary key (negocio_id, id)
);
create index posts_pendientes on public.posts (estado, publicar_en);

create or replace function public.posts_sync() returns trigger language plpgsql as $$
begin
  new.estado := new.data ->> 'estado';
  new.red := new.data ->> 'red';
  new.publicar_en := nullif(new.data ->> 'publicar_en', '')::timestamptz;
  new.updated_at := now();
  return new;
end $$;
create trigger posts_sync before insert or update on public.posts
  for each row execute function public.posts_sync();

-- Conexiones con Meta (datos visibles) y sus claves (solo el servidor las lee)
create table public.conexiones (
  negocio_id uuid primary key references public.negocios on delete cascade,
  meta_ok boolean not null default false,
  meta_page_id text, meta_page_nombre text,
  ig_user_id text, ig_usuario text,
  wa_ok boolean not null default false,
  wa_phone_id text, wa_numero text,
  wa_plantilla text default 'promo_semanal', wa_idioma text default 'es_AR',
  updated_at timestamptz not null default now()
);

create table public.secretos (
  negocio_id uuid primary key references public.negocios on delete cascade,
  meta_page_token text,
  wa_token text
);

-- Clientes de WhatsApp y conversaciones
create table public.contactos (
  negocio_id uuid not null references public.negocios on delete cascade,
  telefono text not null,
  nombre text,
  acepta_promos boolean not null default false,
  pausado boolean not null default false,
  ultimo_mensaje timestamptz,
  primary key (negocio_id, telefono)
);

create table public.mensajes (
  id bigint generated always as identity primary key,
  negocio_id uuid not null references public.negocios on delete cascade,
  telefono text not null,
  rol text not null check (rol in ('cliente', 'geo', 'persona')),
  texto text not null,
  wa_id text unique,
  created_at timestamptz not null default now()
);
create index mensajes_chat on public.mensajes (negocio_id, telefono, created_at);

-- Seguridad: cada persona ve solo los negocios de los que es miembro
alter table public.negocios enable row level security;
alter table public.miembros enable row level security;
alter table public.media enable row level security;
alter table public.posts enable row level security;
alter table public.conexiones enable row level security;
alter table public.secretos enable row level security; -- sin políticas: solo el servidor
alter table public.contactos enable row level security;
alter table public.mensajes enable row level security;

create policy negocios_ver on public.negocios for select using (es_miembro(id));
create policy negocios_editar on public.negocios for update using (es_miembro(id)) with check (es_miembro(id));
create policy negocios_borrar on public.negocios for delete using (es_duenio(id));

create policy miembros_ver on public.miembros for select using (es_miembro(negocio_id));
create policy miembros_quitar on public.miembros for delete using (es_duenio(negocio_id) or user_id = auth.uid());

create policy media_todo on public.media for all using (es_miembro(negocio_id)) with check (es_miembro(negocio_id));
create policy posts_todo on public.posts for all using (es_miembro(negocio_id)) with check (es_miembro(negocio_id));
create policy contactos_todo on public.contactos for all using (es_miembro(negocio_id)) with check (es_miembro(negocio_id));
create policy mensajes_ver on public.mensajes for select using (es_miembro(negocio_id));

create policy conexiones_ver on public.conexiones for select using (es_miembro(negocio_id));
create policy conexiones_editar on public.conexiones for update using (es_miembro(negocio_id)) with check (es_miembro(negocio_id));

-- Los miembros no pueden cambiar a mano los datos que confirma el servidor
create or replace function public.conexiones_proteger() returns trigger language plpgsql as $$
begin
  if auth.role() = 'authenticated' then
    new.meta_ok := old.meta_ok; new.meta_page_id := old.meta_page_id; new.meta_page_nombre := old.meta_page_nombre;
    new.ig_user_id := old.ig_user_id; new.ig_usuario := old.ig_usuario;
    new.wa_ok := old.wa_ok; new.wa_phone_id := old.wa_phone_id; new.wa_numero := old.wa_numero;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger conexiones_proteger before update on public.conexiones
  for each row execute function public.conexiones_proteger();

-- Almacenamiento de fotos y videos: carpeta por negocio
insert into storage.buckets (id, name, public) values ('media', 'media', false)
  on conflict (id) do nothing;

create policy media_archivos_ver on storage.objects for select
  using (bucket_id = 'media' and public.es_miembro(((storage.foldername(name))[1])::uuid));
create policy media_archivos_subir on storage.objects for insert
  with check (bucket_id = 'media' and public.es_miembro(((storage.foldername(name))[1])::uuid));
create policy media_archivos_cambiar on storage.objects for update
  using (bucket_id = 'media' and public.es_miembro(((storage.foldername(name))[1])::uuid));
create policy media_archivos_borrar on storage.objects for delete
  using (bucket_id = 'media' and public.es_miembro(((storage.foldername(name))[1])::uuid));

-- Cambios en vivo para la app
alter publication supabase_realtime add table public.media, public.posts, public.contactos, public.mensajes, public.conexiones;
