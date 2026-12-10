-- Puntos y circuitos que tienen historial de fallas (para el aura morada del modo historial).
-- Solo lectura; respeta los permisos de la tabla fallas (se ejecuta como quien llama). Se puede ejecutar más de una vez.
create or replace function public.historial_gids()
returns jsonb
language sql stable security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'puntos',    coalesce((select jsonb_agg(distinct ref_punto_gid)    from public.fallas where tipo = 'punto' and ref_punto_gid is not null), '[]'::jsonb),
    'circuitos', coalesce((select jsonb_agg(distinct ref_circuito_gid) from public.fallas where tipo = 'linea' and ref_circuito_gid is not null), '[]'::jsonb)
  );
$$;
revoke all on function public.historial_gids() from public, anon;
grant execute on function public.historial_gids() to authenticated;
