-- "Debo entregar": equipo que el administrador debe suministrar al contratista en un requerimiento (no es stock hasta que exista en bodega).
-- Se lleva la cuenta de lo pendiente y lo entregado; solo toca la bodega si la entrega "salió de bodega".
alter table public.stock_movimientos drop constraint if exists stock_movimientos_tipo_check;
alter table public.stock_movimientos add constraint stock_movimientos_tipo_check check (tipo in ('ingreso_ito', 'ingreso_retiro', 'ajuste', 'consumo_instalacion', 'entrega_contratista'));

create table if not exists public.stock_deudas (
  id uuid primary key default gen_random_uuid(),
  requerimiento_id uuid not null references public.requerimientos(id) on delete cascade,
  articulo_id uuid not null references public.stock_articulos(id),
  cantidad integer not null check (cantidad > 0),
  cancelada boolean not null default false,
  nota text,
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now(),
  unique (requerimiento_id, articulo_id)
);
create table if not exists public.stock_entregas (
  id uuid primary key default gen_random_uuid(),
  deuda_id uuid not null references public.stock_deudas(id) on delete cascade,
  cantidad integer not null check (cantidad > 0),
  desde_bodega boolean not null default false,
  nota text,
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now()
);
alter table public.stock_deudas enable row level security;
alter table public.stock_entregas enable row level security;
revoke all on public.stock_deudas, public.stock_entregas from public, anon, authenticated;

-- Fija cuánto se debe entregar de un modelo en el requerimiento (0 = quitar/cancelar)
create or replace function public.req_deuda_set(p_req uuid, p_articulo uuid, p_cantidad integer, p_nota text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.requerimientos%rowtype; v_ent integer;
begin
  perform public._stock_admin();
  select * into r from public.requerimientos where id = p_req for update;
  if not found then raise exception 'Requerimiento no encontrado'; end if;
  if r.estado = 'anulado' then raise exception 'El requerimiento está anulado'; end if;
  select coalesce(sum(e.cantidad), 0) into v_ent from public.stock_entregas e join public.stock_deudas d on d.id = e.deuda_id where d.requerimiento_id = p_req and d.articulo_id = p_articulo;
  if coalesce(p_cantidad, 0) <= 0 then
    if v_ent = 0 then delete from public.stock_deudas where requerimiento_id = p_req and articulo_id = p_articulo;
    else update public.stock_deudas set cancelada = true where requerimiento_id = p_req and articulo_id = p_articulo; end if;
  else
    if p_cantidad < v_ent then raise exception 'Ya entregaste % de este modelo; no puedes dejar menos', v_ent; end if;
    insert into public.stock_deudas (requerimiento_id, articulo_id, cantidad, nota) values (p_req, p_articulo, p_cantidad, nullif(btrim(coalesce(p_nota, '')), ''))
      on conflict (requerimiento_id, articulo_id) do update set cantidad = excluded.cantidad, cancelada = false, nota = coalesce(excluded.nota, public.stock_deudas.nota);
  end if;
  return public.req_deudas_listar(p_req);
end $$;

create or replace function public.req_deuda_entregar(p_deuda uuid, p_cantidad integer, p_desde_bodega boolean default false, p_nota text default null) returns void
language plpgsql security definer set search_path = public as $$
declare d public.stock_deudas%rowtype; q public.requerimientos%rowtype; v_ent integer;
begin
  perform public._stock_admin();
  select * into d from public.stock_deudas where id = p_deuda for update;
  if not found or d.cancelada then raise exception 'Esa entrega ya no está vigente'; end if;
  if coalesce(p_cantidad, 0) <= 0 then raise exception 'Indica cuántas entregaste'; end if;
  select coalesce(sum(cantidad), 0) into v_ent from public.stock_entregas where deuda_id = d.id;
  if v_ent + p_cantidad > d.cantidad then raise exception 'Solo quedan % por entregar', d.cantidad - v_ent; end if;
  select * into q from public.requerimientos where id = d.requerimiento_id;
  insert into public.stock_entregas (deuda_id, cantidad, desde_bodega, nota) values (d.id, p_cantidad, coalesce(p_desde_bodega, false), nullif(btrim(coalesce(p_nota, '')), ''));
  if coalesce(p_desde_bodega, false) then
    insert into public.stock_movimientos (articulo_id, cantidad, tipo, requerimiento_id, nota)
      values (d.articulo_id, -p_cantidad, 'entrega_contratista', d.requerimiento_id, 'Entrega al contratista · ' || public._req_codigo(q.numero));
  end if;
end $$;

create or replace function public.req_deudas_listar(p_req uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r public.requerimientos%rowtype;
begin
  select * into r from public.requerimientos where id = p_req;
  if not found or not public._req_ve(r, auth.uid()) then raise exception 'Requerimiento no encontrado'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'articulo_id', a.id, 'nombre', public._stock_nombre(a), 'categoria', a.categoria,
      'contrato', case when a.categoria = 'gancho' then null else coalesce(c.nombre, 'Municipal') end, 'cantidad', d.cantidad, 'cancelada', d.cancelada, 'nota', d.nota,
      'entregado', coalesce(e.s, 0), 'pendiente', case when d.cancelada then 0 else d.cantidad - coalesce(e.s, 0) end,
      'entregas', coalesce((select jsonb_agg(jsonb_build_object('cantidad', x.cantidad, 'desde_bodega', x.desde_bodega, 'nota', x.nota, 'fecha', x.creado_en) order by x.creado_en) from public.stock_entregas x where x.deuda_id = d.id), '[]'::jsonb)
    ) order by a.categoria, public._stock_nombre(a))
    from public.stock_deudas d join public.stock_articulos a on a.id = d.articulo_id left join public.contratos c on c.id = a.contrato_id
    left join lateral (select sum(cantidad)::int s from public.stock_entregas where deuda_id = d.id) e on true
    where d.requerimiento_id = p_req), '[]'::jsonb);
end $$;

-- Pestaña "Por entregar": pendientes por requerimiento
create or replace function public.stock_por_entregar() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._stock_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'req_id', q.id, 'req', public._req_codigo(q.numero), 'req_estado', q.estado, 'req_tipo', q.tipo,
      'articulo_id', a.id, 'nombre', public._stock_nombre(a), 'categoria', a.categoria,
      'contrato', case when a.categoria = 'gancho' then null else coalesce(c.nombre, 'Municipal') end,
      'cantidad', d.cantidad, 'entregado', coalesce(e.s, 0), 'pendiente', d.cantidad - coalesce(e.s, 0), 'nota', d.nota) order by q.numero, a.categoria, public._stock_nombre(a))
    from public.stock_deudas d join public.requerimientos q on q.id = d.requerimiento_id
    join public.stock_articulos a on a.id = d.articulo_id left join public.contratos c on c.id = a.contrato_id
    left join lateral (select sum(cantidad)::int s from public.stock_entregas where deuda_id = d.id) e on true
    where not d.cancelada and d.cantidad - coalesce(e.s, 0) > 0), '[]'::jsonb);
end $$;

-- Pestaña "Requerimientos": cada requerimiento con material (reservas, declaraciones, deudas o movimientos)
create or replace function public.stock_requerimientos() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._stock_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'req', public._req_codigo(q.numero), 'estado', q.estado, 'tipo', q.tipo,
      'material', public.req_material_listar(q.id), 'declaraciones', public.req_declaraciones_listar(q.id), 'deudas', public.req_deudas_listar(q.id),
      'movimientos', coalesce((select jsonb_agg(jsonb_build_object('articulo', public._stock_nombre(a), 'cantidad', m.cantidad, 'tipo', m.tipo, 'nota', m.nota, 'fecha', m.creado_en) order by m.creado_en)
         from public.stock_movimientos m join public.stock_articulos a on a.id = m.articulo_id where m.requerimiento_id = q.id), '[]'::jsonb)
    ) order by q.numero desc)
    from public.requerimientos q
    where exists (select 1 from public.stock_reservas where requerimiento_id = q.id) or exists (select 1 from public.stock_declaraciones where requerimiento_id = q.id)
       or exists (select 1 from public.stock_deudas where requerimiento_id = q.id) or exists (select 1 from public.stock_movimientos where requerimiento_id = q.id)), '[]'::jsonb);
end $$;

-- Al anular el requerimiento se cancelan sus entregas pendientes
create or replace function public._stock_req_estado() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'cerrado' then
    insert into public.stock_movimientos (articulo_id, cantidad, tipo, requerimiento_id, nota, creado_por)
      select articulo_id, -cantidad, 'consumo_instalacion', new.id, 'Requerimiento ' || public._req_codigo(new.numero) || ' cerrado', auth.uid()
      from public.stock_reservas where requerimiento_id = new.id and estado = 'reservado';
    update public.stock_reservas set estado = 'consumido' where requerimiento_id = new.id and estado = 'reservado';
  elsif new.estado = 'anulado' then
    update public.stock_reservas set estado = 'liberado' where requerimiento_id = new.id and estado = 'reservado';
    update public.stock_deudas set cancelada = true where requerimiento_id = new.id and not cancelada;
  end if;
  return new;
end $$;

revoke all on function public.req_deuda_set(uuid, uuid, integer, text), public.req_deuda_entregar(uuid, integer, boolean, text), public.req_deudas_listar(uuid), public.stock_por_entregar(), public.stock_requerimientos() from public, anon;
grant execute on function public.req_deuda_set(uuid, uuid, integer, text), public.req_deuda_entregar(uuid, integer, boolean, text), public.req_deudas_listar(uuid), public.stock_por_entregar(), public.stock_requerimientos() to authenticated;
