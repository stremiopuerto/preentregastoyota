-- Taxis: cuándo se lleva a Malaver a rotular y cuándo vuelve a la tienda (si lo entrega Miguel)
alter table public.coches add column if not exists taxi_malaver date;
alter table public.coches add column if not exists taxi_vuelta date;
