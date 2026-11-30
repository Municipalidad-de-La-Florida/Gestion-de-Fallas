-- Aplicado en producción (30-11-2026): los códigos de falla válidos salen de codigos_falla (activo),
-- no de listas fijas. Punto: categoría punto o monoposte. Circuito/línea/cascada: categoría circuito. OTRO siempre vale.
-- Reemplaza las listas fijas de crear_falla_punto, registrar_aporte, editar_falla y editar_reparacion
-- (con regexp_replace sobre pg_get_functiondef) y el CHECK fallas_tipo_falla_valido (ahora trigger).
create or replace function public._codigos_validos(p_circuito boolean) returns text[] language sql stable security definer set search_path to 'public' as $$
  select array['OTRO']::text[] || coalesce(array_agg(distinct codigo), '{}'::text[])
  from public.codigos_falla
  where activo and case when p_circuito then categoria = 'circuito' else categoria in ('punto', 'monoposte') end
$$;
-- En las 4 funciones: array['F01',...,'OTRO'] -> public._codigos_validos(false)
--                     array['F02','F03','F30',...,'OTRO'] -> public._codigos_validos(true)
alter table public.fallas drop constraint if exists fallas_tipo_falla_valido;
create or replace function public._fallas_valida_tipo_falla() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' and new.tipo_falla is not distinct from old.tipo_falla and new.tipo is not distinct from old.tipo and new.cascada is not distinct from old.cascada then return new; end if;
  if new.tipo_falla is null or not (new.tipo_falla = any (public._codigos_validos(new.tipo = 'linea' or new.cascada is true))) then
    raise exception 'Código de falla no válido';
  end if;
  return new;
end $$;
create trigger trg_fallas_valida_tipo_falla before insert or update of tipo_falla, tipo, cascada on public.fallas for each row execute function public._fallas_valida_tipo_falla();
