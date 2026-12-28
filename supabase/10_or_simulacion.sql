-- Que una misma OR pueda estar a la vez en el trabajo real y en la simulación.
-- (Antes el número de OR tenía que ser único en toda la tabla, así que una OR real no se podía subir en modo simulación.)
-- Copia todo esto en Supabase → SQL Editor → Run. Se puede ejecutar más de una vez.
alter table public.coches drop constraint if exists coches_or_num_key;
create unique index if not exists coches_or_num_sim on public.coches(or_num, sim);
