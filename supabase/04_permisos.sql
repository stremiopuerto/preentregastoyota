-- Permisos para los usuarios que han iniciado sesión.
-- Qué filas ve o cambia cada uno lo siguen decidiendo las reglas (RLS) de 01_tablas.sql.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function public.mi_rol() to authenticated;
grant execute on function public.terminar_coche(bigint) to authenticated;
-- Los que no han entrado (anon) no ven nada
revoke all on all tables in schema public from anon;
