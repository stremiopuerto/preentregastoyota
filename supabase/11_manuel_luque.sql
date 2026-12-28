-- Nombre completo de Manuel (Manuel Luque) en la web y en la app.
-- Copia esto en Supabase → SQL Editor → Run.
update public.perfiles p set nombre = 'Manuel Luque', iniciales = 'ML'
from auth.users u where u.id = p.id and lower(u.email) = 'manuel@preentregas.app';
