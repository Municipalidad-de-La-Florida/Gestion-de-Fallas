-- PAUSAR / REANUDAR FALLAS (etapa 1: base de datos)
-- El administrador puede pausar una falla activa: su contador se detiene, deja de verse para todos menos administradores
-- y queda fuera de estadísticas, informes, rendimiento, avisos y plazos. Al reanudar, el tiempo pausado no cuenta en el atraso.

-- 1) Columnas
alter table public.fallas
  add column if not exists pausada_en timestamptz,
  add column if not exists pausada_por uuid references public.usuarios(id),
  add column if not exists pausa_acumulada_seg bigint not null default 0;
create index if not exists fallas_pausadas_idx on public.fallas (pausada_en) where pausada_en is not null;

-- 2) Vistas (respetan los permisos de quien consulta): solo vigentes / solo pausadas
create or replace view public.fallas_vigentes with (security_invoker = true) as select * from public.fallas where pausada_en is null;
create or replace view public.fallas_pausadas with (security_invoker = true) as select * from public.fallas where pausada_en is not null;
grant select on public.fallas_vigentes, public.fallas_pausadas to authenticated, service_role;

-- 3) Las pausadas solo las ve el administrador
do $$
declare q text;
begin
  select qual into q from pg_policies where schemaname = 'public' and tablename = 'fallas' and policyname = 'fallas_select_autenticados';
  if q is null then raise exception 'no se encontró la política fallas_select_autenticados'; end if;
  if q not like '%pausada_en%' then
    execute format('alter policy fallas_select_autenticados on public.fallas using ((%s) and (pausada_en is null or (select public.mi_rol()) = ''admin''))', q);
  end if;
end $$;

-- 4) Pausar y reanudar (solo administrador; un circuito arrastra sus puntos en cascada)
create or replace function public.pausar_falla(p_id uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare v_n int;
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'Solo el administrador puede pausar fallas.'; end if;
  update public.fallas set pausada_en = now(), pausada_por = auth.uid()
   where (id = p_id or circuito_origen_id = p_id) and pausada_en is null and estado in ('reportada', 'reiterada', 'pendiente');
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'La falla no se puede pausar: debe estar activa y no pausada.'; end if;
  return jsonb_build_object('pausadas', v_n);
end $$;

create or replace function public.reanudar_falla(p_id uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare v_n int;
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'Solo el administrador puede reanudar fallas.'; end if;
  update public.fallas
     set pausa_acumulada_seg = pausa_acumulada_seg + greatest(0, floor(extract(epoch from (now() - pausada_en)))::bigint),
         pausada_en = null, pausada_por = null
   where (id = p_id or circuito_origen_id = p_id) and pausada_en is not null;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'La falla no está pausada.'; end if;
  return jsonb_build_object('reanudadas', v_n);
end $$;
grant execute on function public.pausar_falla(uuid), public.reanudar_falla(uuid) to authenticated;

-- 5) Las funciones de lectura (mapa, listados, estadísticas, informes, rendimiento, inspecciones, avisos) pasan a leer solo fallas vigentes
do $$
declare r record; d text; d2 text;
begin
  for r in select oid, proname from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f' and proname in (
    'analisis_cierres','analisis_fallas','analisis_puntos_afectados','autopista_pendientes_envio','avisar_atrasos','codigos_frecuentes',
    'cortes_activos','cortes_fallas','detectar_reiterada','estadisticas_fallas','fallas_geojson','fallas_geojson_periodo','fallas_geojson_reparadas',
    'fiscalizacion_fallas','inspeccion_detalle','inspeccion_existente','inspeccion_info','inspecciones_listado','inspecciones_recientes',
    'operativo_detalle','operativos_periodo','rendimiento_cuadrillas','rendimiento_cuadrillas_v2','resumen_fallas_exportar','resumen_todas_fallas',
    'validar_una_falla_activa_por_uso')
  loop
    d := pg_get_functiondef(r.oid);
    d2 := regexp_replace(d, '(\m(?:from|join)\s+)(?:public\.)?fallas\M', '\1public.fallas_vigentes', 'gi');
    if d2 = d then raise exception 'sin cambios en %', r.proname; end if;
    execute d2;
  end loop;
end $$;

-- 6) El atraso no cuenta el tiempo que estuvo pausada
do $$
declare d text;
begin
  d := pg_get_functiondef('public.avisar_atrasos(boolean)'::regprocedure);
  if d not like '%end as base,%' then raise exception 'avisar_atrasos: no se encontró la base del atraso'; end if;
  d := replace(d, 'end as base,', 'end + make_interval(secs => fa.pausa_acumulada_seg) as base,');
  execute d;
end $$;

-- 7) El mapa recibe el tiempo pausado acumulado (para el contador de la web y la app) y el administrador puede pedir las pausadas aparte
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fallas_geojson(uuid)'::regprocedure);
  if d not like '%''fecha_asignacion'', f.fecha_asignacion,%' then raise exception 'fallas_geojson: no se encontró el campo de referencia'; end if;
  d := replace(d, '''fecha_asignacion'', f.fecha_asignacion,', '''pausa_acumulada_seg'', f.pausa_acumulada_seg, ''pausada_en'', f.pausada_en, ''fecha_asignacion'', f.fecha_asignacion,');
  execute d;
  d := replace(d, 'public.fallas_vigentes', 'public.fallas_pausadas');
  d := replace(d, 'FUNCTION public.fallas_geojson(', 'FUNCTION public.fallas_geojson_pausadas(');
  execute d;
end $$;
