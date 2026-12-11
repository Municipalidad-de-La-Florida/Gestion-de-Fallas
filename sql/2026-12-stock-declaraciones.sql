-- Stock: consulta para todos los habilitados en requerimientos + declaración de material (retiro/instalación) por quien ejecuta o revisa,
-- que el administrador valida antes de que afecte la bodega.

create table if not exists public.stock_declaraciones (
  id uuid primary key default gen_random_uuid(),
  requerimiento_id uuid not null references public.requerimientos(id) on delete cascade,
  articulo_id uuid not null references public.stock_articulos(id),
  tipo text not null check (tipo in ('retiro', 'instalacion')),
  cantidad integer not null check (cantidad > 0),
  nota text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'validado', 'rechazado')),
  cantidad_validada integer,
  declarado_por uuid default auth.uid(),
  declarado_en timestamptz not null default now(),
  validado_por uuid,
  validado_en timestamptz
);
create unique index if not exists stock_decl_pend_uq on public.stock_declaraciones (requerimiento_id, articulo_id, tipo) where estado = 'pendiente';
alter table public.stock_declaraciones enable row level security;
revoke all on public.stock_declaraciones from public, anon, authenticated;

-- Habilitados: administrador, ITO (req_crear), contratista (req_gestionar) o cuadrilla (rol camion)
create or replace function public._stock_ver() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from public.usuarios where id = auth.uid() and (rol in ('admin', 'camion') or coalesce(req_crear, false) or coalesce(req_gestionar, false))) then
    raise exception 'Sin acceso al stock';
  end if;
end $$;

create or replace function public.stock_resumen() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._stock_ver();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'categoria', a.categoria, 'modelo', a.modelo, 'potencia', a.potencia, 'medida', a.medida, 'activo', a.activo,
      'contrato_id', a.contrato_id, 'contrato', case when a.categoria = 'gancho' then null else coalesce(c.nombre, 'Municipal') end,
      'bodega', coalesce(m.s, 0), 'reservado', coalesce(r.s, 0), 'disponible', coalesce(m.s, 0) - coalesce(r.s, 0), 'por_validar', coalesce(d.s, 0)
    ) order by a.categoria, coalesce(c.nombre, 'Municipal'), a.modelo, a.potencia nulls first, a.medida)
    from public.stock_articulos a
    left join public.contratos c on c.id = a.contrato_id
    left join lateral (select sum(cantidad)::int s from public.stock_movimientos where articulo_id = a.id) m on true
    left join lateral (select sum(cantidad)::int s from public.stock_reservas where articulo_id = a.id and estado = 'reservado') r on true
    left join lateral (select sum(cantidad)::int s from public.stock_declaraciones where articulo_id = a.id and estado = 'pendiente' and tipo = 'retiro') d on true
  ), '[]'::jsonb);
end $$;

create or replace function public.req_material_listar(p_req uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r public.requerimientos%rowtype;
begin
  select * into r from public.requerimientos where id = p_req;
  if not found or not public._req_ve(r, auth.uid()) then raise exception 'Requerimiento no encontrado'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('articulo_id', a.id, 'nombre', public._stock_nombre(a), 'categoria', a.categoria,
      'contrato', case when a.categoria = 'gancho' then null else coalesce(c.nombre, 'Municipal') end, 'cantidad', s.cantidad, 'estado', s.estado) order by a.categoria, public._stock_nombre(a))
    from public.stock_reservas s join public.stock_articulos a on a.id = s.articulo_id left join public.contratos c on c.id = a.contrato_id
    where s.requerimiento_id = p_req and s.estado <> 'liberado'), '[]'::jsonb);
end $$;

-- p_cantidad 0 quita la declaración pendiente
create or replace function public.req_declarar_material(p_req uuid, p_articulo uuid, p_tipo text, p_cantidad integer, p_nota text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.requerimientos%rowtype;
begin
  perform public._stock_ver();
  select * into r from public.requerimientos where id = p_req for update;
  if not found or not public._req_ve(r, auth.uid()) then raise exception 'Requerimiento no encontrado'; end if;
  if p_tipo not in ('retiro', 'instalacion') then raise exception 'Tipo no válido'; end if;
  if r.estado in ('cerrado', 'anulado') and not public._req_es_admin(auth.uid()) then raise exception 'El requerimiento ya está %', r.estado; end if;
  if not exists (select 1 from public.stock_articulos where id = p_articulo) then raise exception 'Artículo no encontrado'; end if;
  if coalesce(p_cantidad, 0) <= 0 then
    delete from public.stock_declaraciones where requerimiento_id = p_req and articulo_id = p_articulo and tipo = p_tipo and estado = 'pendiente'
      and (declarado_por = auth.uid() or public._req_es_admin(auth.uid()));
  else
    insert into public.stock_declaraciones (requerimiento_id, articulo_id, tipo, cantidad, nota)
      values (p_req, p_articulo, p_tipo, p_cantidad, nullif(btrim(coalesce(p_nota, '')), ''))
      on conflict (requerimiento_id, articulo_id, tipo) where estado = 'pendiente'
      do update set cantidad = excluded.cantidad, nota = excluded.nota, declarado_por = auth.uid(), declarado_en = now();
    perform public._req_avisar((select coalesce(array_agg(id), '{}'::uuid[]) from public.usuarios where rol = 'admin'),
      public._req_codigo(r.numero) || ' · material por validar', coalesce(public._req_nombre(auth.uid()), '') || ' declaró material (' || p_tipo || ')', r.id);
  end if;
  return public.req_declaraciones_listar(p_req);
end $$;

create or replace function public.req_declaraciones_listar(p_req uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r public.requerimientos%rowtype;
begin
  select * into r from public.requerimientos where id = p_req;
  if not found or not public._req_ve(r, auth.uid()) then raise exception 'Requerimiento no encontrado'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'articulo_id', d.articulo_id, 'nombre', public._stock_nombre(a), 'categoria', a.categoria,
      'contrato', case when a.categoria = 'gancho' then null else coalesce(c.nombre, 'Municipal') end, 'tipo', d.tipo, 'cantidad', d.cantidad, 'nota', d.nota,
      'estado', d.estado, 'cantidad_validada', d.cantidad_validada, 'por', public._req_nombre(d.declarado_por), 'fecha', d.declarado_en) order by d.declarado_en)
    from public.stock_declaraciones d join public.stock_articulos a on a.id = d.articulo_id left join public.contratos c on c.id = a.contrato_id
    where d.requerimiento_id = p_req), '[]'::jsonb);
end $$;

create or replace function public.stock_pendientes() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._stock_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'req_id', d.requerimiento_id, 'req', public._req_codigo(q.numero), 'req_estado', q.estado,
      'articulo_id', a.id, 'nombre', public._stock_nombre(a), 'categoria', a.categoria,
      'contrato', case when a.categoria = 'gancho' then null else coalesce(c.nombre, 'Municipal') end, 'tipo', d.tipo, 'cantidad', d.cantidad, 'nota', d.nota,
      'por', public._req_nombre(d.declarado_por), 'fecha', d.declarado_en) order by d.declarado_en)
    from public.stock_declaraciones d join public.requerimientos q on q.id = d.requerimiento_id
    join public.stock_articulos a on a.id = d.articulo_id left join public.contratos c on c.id = a.contrato_id
    where d.estado = 'pendiente'), '[]'::jsonb);
end $$;

-- Valida (con la cantidad real) o rechaza una declaración.
-- retiro: suma a bodega. instalación: fija lo realmente usado (reserva si el requerimiento sigue abierto; ajuste si ya se cerró).
create or replace function public.stock_validar(p_decl uuid, p_aceptar boolean, p_cantidad integer default null) returns void
language plpgsql security definer set search_path = public as $$
declare d public.stock_declaraciones%rowtype; q public.requerimientos%rowtype; v_qty integer; v_prev integer; v_est text;
begin
  perform public._stock_admin();
  select * into d from public.stock_declaraciones where id = p_decl for update;
  if not found or d.estado <> 'pendiente' then raise exception 'La declaración ya no está pendiente'; end if;
  select * into q from public.requerimientos where id = d.requerimiento_id for update;
  if not coalesce(p_aceptar, false) then
    update public.stock_declaraciones set estado = 'rechazado', validado_por = auth.uid(), validado_en = now() where id = d.id;
    return;
  end if;
  v_qty := coalesce(p_cantidad, d.cantidad);
  if v_qty < 0 then raise exception 'Cantidad no válida'; end if;
  if d.tipo = 'retiro' then
    if v_qty > 0 then
      insert into public.stock_movimientos (articulo_id, cantidad, tipo, requerimiento_id, nota)
        values (d.articulo_id, v_qty, 'ingreso_retiro', d.requerimiento_id, 'Retiro validado · ' || public._req_codigo(q.numero));
    end if;
  else
    select cantidad, estado into v_prev, v_est from public.stock_reservas where requerimiento_id = d.requerimiento_id and articulo_id = d.articulo_id and estado <> 'liberado';
    if q.estado = 'anulado' then raise exception 'El requerimiento está anulado'; end if;
    if q.estado <> 'cerrado' then
      if v_qty = 0 then delete from public.stock_reservas where requerimiento_id = d.requerimiento_id and articulo_id = d.articulo_id and estado = 'reservado';
      else insert into public.stock_reservas (requerimiento_id, articulo_id, cantidad) values (d.requerimiento_id, d.articulo_id, v_qty)
        on conflict (requerimiento_id, articulo_id) do update set cantidad = excluded.cantidad, estado = 'reservado'; end if;
    else
      if v_qty <> coalesce(v_prev, 0) then
        insert into public.stock_movimientos (articulo_id, cantidad, tipo, requerimiento_id, nota)
          values (d.articulo_id, coalesce(v_prev, 0) - v_qty, 'ajuste', d.requerimiento_id, 'Ajuste por material real · ' || public._req_codigo(q.numero));
        if v_qty > 0 then insert into public.stock_reservas (requerimiento_id, articulo_id, cantidad, estado) values (d.requerimiento_id, d.articulo_id, v_qty, 'consumido')
          on conflict (requerimiento_id, articulo_id) do update set cantidad = excluded.cantidad, estado = 'consumido'; end if;
      end if;
    end if;
  end if;
  update public.stock_declaraciones set estado = 'validado', cantidad_validada = v_qty, validado_por = auth.uid(), validado_en = now() where id = d.id;
end $$;

revoke all on function public._stock_ver(), public.req_declarar_material(uuid, uuid, text, integer, text), public.req_declaraciones_listar(uuid), public.stock_pendientes(), public.stock_validar(uuid, boolean, integer) from public, anon;
revoke all on function public.stock_resumen(), public.req_material_listar(uuid) from public, anon;
grant execute on function public.req_declarar_material(uuid, uuid, text, integer, text), public.req_declaraciones_listar(uuid), public.stock_pendientes(), public.stock_validar(uuid, boolean, integer), public.stock_resumen(), public.req_material_listar(uuid) to authenticated;
