-- =========================================================
-- PREENTREGAS · 01 · Tablas y reglas de acceso
-- Pegar entero en Supabase > SQL Editor > New query > Run
-- =========================================================

-- ---------- Personas y roles ----------
create table if not exists public.perfiles (
  id        uuid primary key references auth.users(id) on delete cascade,
  nombre    text not null,
  iniciales text not null,
  rol       text not null check (rol in ('admin','prep','seguros','invitado')),
  activo    boolean not null default true
);

create or replace function public.mi_rol() returns text
language sql stable security definer set search_path = public as $$
  select rol from public.perfiles where id = auth.uid() and activo
$$;

-- ---------- Coches (entregas, EXPO, DEMO, repasos, taxis…) ----------
create table if not exists public.coches (
  id             bigint generated always as identity primary key,
  tipo           text not null default 'entrega'
                 check (tipo in ('entrega','expo','demo','repaso','taxi','sustitutivo','renting')),
  cliente        text,
  modelo         text,
  bastidor       text,
  chasis6        text generated always as (right(bastidor, 6)) stored,
  matricula      text,
  or_num         text unique,
  comercial      text,
  motor          text not null default 'normal' check (motor in ('normal','enchufable','electrico')),
  renting        text,                         -- KINTO, ARVAL, CAIXA…
  paquete_postal boolean not null default false, -- renting: permiso + placas recibidos
  accesorios     jsonb not null default '[]',
  marcacar       boolean not null default false,
  notas          text,                          -- observaciones en rojo para los chicos
  prep_dia       date,                          -- día de preparación en el lavadero
  entrega_fecha  date,
  entrega_hora   text,
  manual         boolean not null default false,
  telefono       text,                          -- se borra al enviar la encuesta
  repaso_de      date,                          -- si es SOLO REPASAR, fecha en que se preparó
  bola_homologar boolean,                       -- null = preguntar a Miguel
  taxi_cierre    boolean not null default false,
  taxi_or        boolean not null default false,
  taxi_docu      boolean not null default false,
  taxi_toma      date,
  doc_or         text,                          -- ruta del PDF en Storage
  doc_permiso    text,
  fin_por        uuid references public.perfiles(id),
  fin_at         timestamptz,
  wa_recordatorio timestamptz,
  wa_encuesta     timestamptz,
  creado_por     uuid default auth.uid(),
  creado_at      timestamptz not null default now()
);
create index if not exists coches_prep_dia on public.coches(prep_dia);
create index if not exists coches_entrega on public.coches(entrega_fecha);
create index if not exists coches_chasis6 on public.coches(chasis6);

-- Seguro: columna exclusiva de Edu
create table if not exists public.seguros (
  coche_id bigint primary key references public.coches(id) on delete cascade,
  valor    text not null default 'ACTIVAR',
  por      uuid default auth.uid(),
  at       timestamptz not null default now()
);

-- Tareas del checklist marcadas
create table if not exists public.tareas (
  coche_id bigint not null references public.coches(id) on delete cascade,
  tarea    text not null,
  estado   text not null default 'hecho' check (estado in ('hecho','falta','no_trae')),
  por      uuid not null default auth.uid() references public.perfiles(id),
  at       timestamptz not null default now(),
  primary key (coche_id, tarea)
);

-- Pendientes: accesorios que faltan y desperfectos
create table if not exists public.pendientes (
  id          bigint generated always as identity primary key,
  coche_id    bigint not null references public.coches(id) on delete cascade,
  tipo        text not null check (tipo in ('acc','def')),
  texto       text not null,
  foto        text,
  cerrado     text,           -- Montado / Entregado en mano / Reparado
  cerrado_por uuid references public.perfiles(id),
  cerrado_at  timestamptz,
  creado_por  uuid default auth.uid(),
  creado_at   timestamptz not null default now()
);
create table if not exists public.pendiente_notas (
  id           bigint generated always as identity primary key,
  pendiente_id bigint not null references public.pendientes(id) on delete cascade,
  texto        text not null,
  por          uuid default auth.uid(),
  at           timestamptz not null default now()
);

-- Inicio de jornada de cada uno
create table if not exists public.jornadas (
  user_id uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  dia     date not null default (now() at time zone 'Europe/Madrid')::date,
  inicio  timestamptz not null default now(),
  primary key (user_id, dia)
);

-- Ajustes: textos de WhatsApp, enlaces de vídeo y guías…
create table if not exists public.ajustes (
  clave text primary key,
  valor jsonb not null
);

-- ---------- Funciones que pueden usar los chicos ----------
create or replace function public.terminar_coche(p_coche bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.mi_rol() not in ('admin','prep') then raise exception 'Sin permiso'; end if;
  update public.coches set fin_por = auth.uid(), fin_at = now() where id = p_coche and fin_at is null;
end $$;

-- ---------- Seguridad: activar RLS ----------
alter table public.perfiles        enable row level security;
alter table public.coches          enable row level security;
alter table public.seguros         enable row level security;
alter table public.tareas          enable row level security;
alter table public.pendientes      enable row level security;
alter table public.pendiente_notas enable row level security;
alter table public.jornadas        enable row level security;
alter table public.ajustes         enable row level security;

-- perfiles: todos los usuarios activos ven nombres/iniciales; solo admin modifica
create policy perfiles_ver on public.perfiles for select to authenticated using (public.mi_rol() is not null);
create policy perfiles_admin on public.perfiles for all to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');

-- coches: admin/seguros/invitado ven todo; los chicos, solo hasta 10 días después de la entrega
create policy coches_ver on public.coches for select to authenticated using (
  public.mi_rol() in ('admin','seguros','invitado')
  or (public.mi_rol() = 'prep' and prep_dia is not null
      and (entrega_fecha is null or entrega_fecha >= (now() at time zone 'Europe/Madrid')::date - 10))
);
create policy coches_admin on public.coches for all to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');

-- seguros: todos ven; solo Edu (rol seguros) escribe
create policy seguros_ver on public.seguros for select to authenticated using (public.mi_rol() is not null);
create policy seguros_edu_ins on public.seguros for insert to authenticated with check (public.mi_rol() = 'seguros');
create policy seguros_edu_upd on public.seguros for update to authenticated
  using (public.mi_rol() = 'seguros') with check (public.mi_rol() = 'seguros');

-- tareas: todos ven; marcan chicos y Miguel a su nombre; solo quien marcó puede desmarcar
create policy tareas_ver on public.tareas for select to authenticated using (public.mi_rol() is not null);
create policy tareas_marcar on public.tareas for insert to authenticated
  with check (public.mi_rol() in ('admin','prep') and por = auth.uid());
create policy tareas_desmarcar on public.tareas for delete to authenticated using (por = auth.uid());

-- pendientes y notas: todos ven; chicos y Miguel crean y cierran
create policy pend_ver on public.pendientes for select to authenticated using (public.mi_rol() is not null);
create policy pend_crear on public.pendientes for insert to authenticated with check (public.mi_rol() in ('admin','prep'));
create policy pend_cerrar on public.pendientes for update to authenticated
  using (public.mi_rol() in ('admin','prep')) with check (public.mi_rol() in ('admin','prep'));
create policy notas_ver on public.pendiente_notas for select to authenticated using (public.mi_rol() is not null);
create policy notas_crear on public.pendiente_notas for insert to authenticated
  with check (public.mi_rol() in ('admin','prep') and por = auth.uid());

-- jornadas: cada uno apunta la suya; Miguel ve todas
create policy jor_ver on public.jornadas for select to authenticated using (user_id = auth.uid() or public.mi_rol() = 'admin');
create policy jor_crear on public.jornadas for insert to authenticated with check (user_id = auth.uid());

-- ajustes: todos leen; solo admin escribe
create policy aj_ver on public.ajustes for select to authenticated using (public.mi_rol() is not null);
create policy aj_admin on public.ajustes for all to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');

-- ---------- Archivos: documentos (OR, permisos) y fotos de desperfectos ----------
insert into storage.buckets (id, name, public) values ('documentos','documentos', false) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('fotos','fotos', false) on conflict (id) do nothing;

-- documentos: Miguel sube y borra; los chicos solo ven los de coches que todavía pueden ver
create policy docs_admin on storage.objects for all to authenticated
  using (bucket_id = 'documentos' and public.mi_rol() = 'admin')
  with check (bucket_id = 'documentos' and public.mi_rol() = 'admin');
create policy docs_ver on storage.objects for select to authenticated using (
  bucket_id = 'documentos' and public.mi_rol() in ('prep','invitado','seguros')
  and exists (select 1 from public.coches c where c.doc_or = name or c.doc_permiso = name)
);
-- fotos: chicos y Miguel suben; todos ven
create policy fotos_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and public.mi_rol() in ('admin','prep'));
create policy fotos_ver on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and public.mi_rol() is not null);

-- ---------- Avisos en tiempo real para el panel "En vivo" ----------
alter publication supabase_realtime add table public.tareas, public.coches, public.pendientes;
