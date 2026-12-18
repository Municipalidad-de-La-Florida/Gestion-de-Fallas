-- Histograma de fallas reparadas: cuántas se repararon en 0–1, 1–2, … 6–7 días y 7 o más (desde que se informaron)
create or replace function public.histograma_reparadas(
  p_inicio timestamptz, p_fin timestamptz,
  p_contratos uuid[] default null, p_tipos text[] default null, p_geom text[] default null)
returns jsonb
language plpgsql stable
set search_path to 'public'
as $$
declare r jsonb;
begin
  if not public.tiene_permiso('analisis') then return null; end if;
  with base as (
    select f.id, f.fecha_falla,
           (select max(x.fecha_reparacion) from public.reparaciones x where x.falla_id = f.id) as fr
    from public.fallas f
    left join public.fallas pa on pa.id = f.circuito_origen_id
    where f.estado = 'reparada' and not coalesce(f.cascada, false)
      and f.fecha_falla >= p_inicio and f.fecha_falla < p_fin
      and (p_contratos is null or coalesce(pa.contrato_id, f.contrato_id) = any(p_contratos))
      and (p_tipos is null or f.tipo_falla = any(p_tipos))
      and (p_geom is null or f.tipo = any(p_geom))
  ), d as (
    select least(floor(extract(epoch from (fr - fecha_falla)) / 86400), 7)::int as b
    from base where fr is not null and fr >= fecha_falla
  )
  select jsonb_build_object(
    'total', (select count(*) from d),
    'sin_fecha', (select count(*) from base where fr is null or fr < fecha_falla),
    'bins', (select jsonb_agg(coalesce(c.n, 0) order by g.g) from generate_series(0, 7) g(g) left join (select b, count(*) n from d group by b) c on c.b = g.g)
  ) into r;
  return r;
end;
$$;
grant execute on function public.histograma_reparadas(timestamptz, timestamptz, uuid[], text[], text[]) to authenticated;
