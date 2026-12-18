-- Permiso por usuario «Histograma de fallas reparadas» (aplicado en producción el 2026-12-18)
alter table public.usuarios add column if not exists ver_histograma boolean not null default false;
insert into public.funciones (clave, grupo, orden, nombre, por_usuario)
select 'histograma_reparadas', 'Listados y estadísticas', 61, 'Histograma de fallas reparadas', true
where not exists (select 1 from public.funciones where clave = 'histograma_reparadas');
insert into public.perfil_funciones (perfil, funcion, habilitado)
select clave, 'histograma_reparadas', false from public.perfiles on conflict do nothing;
-- usuario_tiene_permiso: when 'histograma_reparadas' then u.ver_histograma
-- histograma_reparadas(): permite 'analisis' o 'histograma_reparadas'
