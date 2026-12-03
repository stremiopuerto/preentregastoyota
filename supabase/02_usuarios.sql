-- =========================================================
-- PREENTREGAS · 02 · Asignar nombre y rol a cada usuario
-- Ejecutar DESPUÉS de crear los 6 usuarios en Authentication > Users
-- =========================================================
insert into public.perfiles (id, nombre, iniciales, rol)
select u.id, v.nombre, v.iniciales, v.rol
from auth.users u
join (values
  ('miguel@preentregas.app',   'Miguel Martínez',  'MM', 'admin'),
  ('edu@preentregas.app',      'Edu Sandino',      'ES', 'seguros'),
  ('manuel@preentregas.app',   'Manuel',           'M',  'prep'),
  ('afranco@preentregas.app',  'Antonio Franco',   'AF', 'prep'),
  ('david@preentregas.app',    'David Rete',       'DR', 'prep'),
  ('agarrido@preentregas.app', 'Antonio Garrido',  'AG', 'prep')
) as v(email, nombre, iniciales, rol) on lower(u.email) = v.email
on conflict (id) do update set nombre = excluded.nombre, iniciales = excluded.iniciales, rol = excluded.rol;

-- Comprobación: deben salir 6 filas
select p.nombre, p.rol, u.email from public.perfiles p join auth.users u on u.id = p.id order by p.rol, p.nombre;
