-- Registro de cambios: quién cambió qué y cuándo en cada coche.
-- Lo rellena la propia base de datos (no hace falta tocar nada más). Solo Miguel (admin) lo puede ver.
create table if not exists public.cambios (
  id        bigint generated always as identity primary key,
  coche_id  bigint,
  coche     text,                                  -- modelo · cliente, para entenderlo aunque el coche se borre
  por       uuid default auth.uid(),
  at        timestamptz not null default now(),
  accion    text not null,                         -- alta / cambio / borrado
  campo     text,
  antes     text,
  despues   text
);
create index if not exists cambios_coche on public.cambios(coche_id, at desc);
create index if not exists cambios_at on public.cambios(at desc);
alter table public.cambios enable row level security;
drop policy if exists cambios_ver on public.cambios;
create policy cambios_ver on public.cambios for select to authenticated using (public.mi_rol() = 'admin');
grant select on public.cambios to authenticated;

create or replace function public.anotar_cambio() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text; a jsonb; d jsonb;
begin
  if tg_op = 'INSERT' then
    insert into cambios(coche_id, coche, accion) values (new.id, coalesce(new.modelo,'') || ' · ' || coalesce(new.cliente,''), 'alta');
    return new;
  elsif tg_op = 'DELETE' then
    insert into cambios(coche_id, coche, accion, antes) values (old.id, coalesce(old.modelo,'') || ' · ' || coalesce(old.cliente,''), 'borrado', coalesce(old.bastidor, old.matricula, ''));
    return old;
  end if;
  a := to_jsonb(old); d := to_jsonb(new);
  for k in select jsonb_object_keys(d) loop
    if k not in ('chasis6') and (a -> k) is distinct from (d -> k) then
      insert into cambios(coche_id, coche, accion, campo, antes, despues)
      values (new.id, coalesce(new.modelo,'') || ' · ' || coalesce(new.cliente,''), 'cambio', k, a ->> k, d ->> k);
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists coches_cambios on public.coches;
create trigger coches_cambios after insert or update or delete on public.coches
  for each row execute function public.anotar_cambio();
