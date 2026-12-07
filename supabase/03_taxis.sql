-- Marca de taxi entregado (para quitarlo de la lista de Taxis)
alter table coches add column if not exists entregado boolean not null default false;
