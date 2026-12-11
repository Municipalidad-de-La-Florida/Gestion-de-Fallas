-- Validar material solo con el requerimiento ejecutado (o posterior); "por retirar" = declaraciones pendientes de requerimientos vigentes.
do $$
declare src text;
begin
  src := pg_get_functiondef('public.stock_validar'::regproc);
  src := replace(src, E'  select * into a from public.stock_articulos where id = d.articulo_id;\n  if not coalesce(p_aceptar, false)',
    E'  select * into a from public.stock_articulos where id = d.articulo_id;\n  if coalesce(p_aceptar, false) then\n    if q.estado = ''anulado'' then raise exception ''El requerimiento está anulado''; end if;\n    if q.estado in (''derivado'',''asignado'',''devuelto'') then raise exception ''Se puede validar cuando el requerimiento esté ejecutado''; end if;\n  end if;\n  if not coalesce(p_aceptar, false)');
  if src not like '%esté ejecutado%' then raise exception 'no se aplicó el parche'; end if;
  execute src;
end $$;

create or replace function public.stock_resumen() returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
begin
  perform public._stock_ver();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'categoria', a.categoria, 'modelo', a.modelo, 'potencia', a.potencia, 'medida', a.medida, 'activo', a.activo,
      'contrato_id', a.contrato_id, 'contrato', case when a.categoria = 'gancho' then null else coalesce(c.nombre, 'Municipal') end,
      'bodega', coalesce(m.s, 0), 'reservado', coalesce(r.s, 0), 'disponible', coalesce(m.s, 0) - coalesce(r.s, 0), 'por_validar', coalesce(d.s, 0),
      'por_retirar', coalesce(p.s, 0)
    ) order by a.categoria, coalesce(c.nombre, 'Municipal'), a.modelo, a.potencia nulls first, a.medida)
    from public.stock_articulos a
    left join public.contratos c on c.id = a.contrato_id
    left join lateral (select sum(cantidad)::int s from public.stock_movimientos where articulo_id = a.id) m on true
    left join lateral (select sum(cantidad)::int s from public.stock_reservas where articulo_id = a.id and estado = 'reservado') r on true
    left join lateral (select sum(x.cantidad)::int s from public.stock_declaraciones x join public.requerimientos q on q.id = x.requerimiento_id where x.articulo_id = a.id and x.estado = 'pendiente' and x.tipo = 'retiro' and q.estado <> 'anulado') d on true
    left join lateral (select sum(x.cantidad)::int s from public.stock_declaraciones x join public.requerimientos q on q.id = x.requerimiento_id where x.articulo_id = a.id and x.estado = 'pendiente' and x.tipo = 'retiro' and q.estado in ('derivado','asignado','devuelto')) p on true
  ), '[]'::jsonb);
end $f$;

-- Corrección R-0021 (retiro validado antes de ejecutarse)
delete from public.stock_movimientos where id = '04c1aca5-72c0-41ee-b19b-eae60b43a961' and tipo = 'ingreso_retiro';
update public.stock_declaraciones set estado = 'pendiente', cantidad_validada = null, validado_por = null, validado_en = null where id = '486c294d-205a-4d07-b9a9-cd18e3b1c139';
