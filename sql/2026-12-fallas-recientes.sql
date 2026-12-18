-- Fallas recientes (anillo azul en la app): permiso por usuario
alter table public.usuarios add column if not exists ver_recientes boolean not null default false;

insert into public.funciones (clave, grupo, orden, nombre, por_usuario)
select 'fallas_recientes', 'Mapa y consulta', 71, 'Fallas recientes (anillo azul, app)', true
where not exists (select 1 from public.funciones where clave = 'fallas_recientes');

insert into public.perfil_funciones (perfil, funcion, habilitado)
select clave, 'fallas_recientes', false from public.perfiles
on conflict do nothing;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.usuario_tiene_permiso(uuid,text)'::regprocedure);
  if d like '%fallas_recientes%' then return; end if;
  d := replace(d, E'    when ''modo_historial''         then u.ver_historial\n', E'    when ''modo_historial''         then u.ver_historial\n    when ''fallas_recientes''       then u.ver_recientes\n');
  if d not like '%fallas_recientes%' then raise exception 'no se pudo parchear usuario_tiene_permiso'; end if;
  execute d;
end $$;
