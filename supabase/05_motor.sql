-- Motor confirmado (permiso recibido, OR clara o confirmado a mano por Miguel)
alter table coches add column if not exists motor_ok boolean not null default false;
