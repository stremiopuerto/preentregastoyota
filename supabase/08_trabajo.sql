-- Qué hay que hacerle al coche en el lavadero: null = preparación completa · 'accesorios' = solo montar accesorios (sin limpiar) · 'repaso' = solo repasar
alter table public.coches add column if not exists trabajo text;
