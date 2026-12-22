-- «Armar inspección con fallas sueltas»: el administrador también puede elegirse (inspecciona como los ITO)
create or replace function public.listar_itos_inspeccion()
returns table(id uuid, nombre text)
language sql stable
set search_path to 'public'
as $$ select id, nombre from public.usuarios where rol in ('ito','ito2','admin') order by nombre; $$;
grant execute on function public.listar_itos_inspeccion() to authenticated;
-- asignar_fallas_a_inspeccion: acepta rol admin además de ito/ito2
do $$
declare d text;
begin
  d := pg_get_functiondef('public.asignar_fallas_a_inspeccion(uuid,date,uuid[])'::regprocedure);
  d := replace(d, 'rol in (''ito'', ''ito2'')', 'rol in (''ito'', ''ito2'', ''admin'')');
  if d not like '%''admin'')%' then raise exception 'no se pudo parchear'; end if;
  execute d;
end $$;
