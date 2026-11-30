-- Aplicado en producción (30-11-2026): cada código de falla puede limitar con qué cierres se responde.
alter table public.codigos_falla add column if not exists solo_cierres text[];   -- null = cualquier cierre
update public.codigos_falla set solo_cierres = array['200'] where categoria = 'punto' and codigo = 'F50';

create or replace function public._reparacion_solo_cierres() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_tipo text; v_permitidos text[]; v_codigos text[];
begin
  select tipo_falla into v_tipo from public.fallas where id = new.falla_id;
  select solo_cierres into v_permitidos from public.codigos_falla where codigo = v_tipo and solo_cierres is not null limit 1;
  if v_permitidos is null then return new; end if;
  select coalesce(array_agg(m[1]), '{}'::text[]) into v_codigos from regexp_matches(new.descripcion, '(?:^|\n)(\d{3}) ', 'g') m;
  if cardinality(v_codigos) = 0 or exists (select 1 from unnest(v_codigos) c where c <> all (v_permitidos)) then
    raise exception 'La falla % solo se puede cerrar con: %', v_tipo, (select string_agg(c.codigo || ' ' || c.descripcion, ' · ') from public.codigos_cierre c where c.codigo = any (v_permitidos));
  end if;
  return new;
end $$;
drop trigger if exists trg_reparacion_solo_cierres on public.reparaciones;
create trigger trg_reparacion_solo_cierres before insert or update of descripcion on public.reparaciones for each row execute function public._reparacion_solo_cierres();
