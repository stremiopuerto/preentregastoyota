-- Simulación: coches de prueba que solo se ven en modo simulación (y nunca en el trabajo real).
-- Copia todo esto en Supabase → SQL Editor → Run. Se puede ejecutar más de una vez sin problema.
alter table public.coches add column if not exists sim boolean not null default false;
create index if not exists coches_sim on public.coches(sim);

-- Los cambios de los coches de prueba no se apuntan en el registro de cambios
create or replace function public.anotar_cambio() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text; a jsonb; d jsonb;
begin
  if tg_op = 'DELETE' then
    if old.sim then return old; end if;
    insert into cambios(coche_id, coche, accion, antes) values (old.id, coalesce(old.modelo,'') || ' · ' || coalesce(old.cliente,''), 'borrado', coalesce(old.bastidor, old.matricula, ''));
    return old;
  end if;
  if new.sim then return new; end if;
  if tg_op = 'INSERT' then
    insert into cambios(coche_id, coche, accion) values (new.id, coalesce(new.modelo,'') || ' · ' || coalesce(new.cliente,''), 'alta');
    return new;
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
