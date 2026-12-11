-- Reserva de instalación => deuda "por entregar" automática (desde_reserva). Entregas de esas deudas no descuentan bodega (se consume al cerrar).
alter table public.stock_deudas add column if not exists desde_reserva boolean not null default false;

create or replace function public.req_material_set(p_req uuid, p_articulo uuid, p_cantidad integer)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare r public.requerimientos%rowtype; v_ent integer;
begin
  perform public._stock_admin();
  select * into r from public.requerimientos where id = p_req for update;
  if not found then raise exception 'Requerimiento no encontrado'; end if;
  if r.estado in ('cerrado', 'anulado') then raise exception 'El requerimiento ya está %; no se puede cambiar su material', r.estado; end if;
  if coalesce(p_cantidad, 0) <= 0 then
    delete from public.stock_reservas where requerimiento_id = p_req and articulo_id = p_articulo and estado = 'reservado';
    delete from public.stock_deudas d where d.requerimiento_id = p_req and d.articulo_id = p_articulo and d.desde_reserva
      and not exists (select 1 from public.stock_entregas e where e.deuda_id = d.id);
    update public.stock_deudas d set cancelada = true where d.requerimiento_id = p_req and d.articulo_id = p_articulo and d.desde_reserva;
  else
    insert into public.stock_reservas (requerimiento_id, articulo_id, cantidad) values (p_req, p_articulo, p_cantidad)
      on conflict (requerimiento_id, articulo_id) do update set cantidad = excluded.cantidad, estado = 'reservado';
    insert into public.stock_deudas (requerimiento_id, articulo_id, cantidad, desde_reserva) values (p_req, p_articulo, p_cantidad, true)
      on conflict (requerimiento_id, articulo_id) do update
        set cantidad = greatest(excluded.cantidad, (select coalesce(sum(e.cantidad), 0) from public.stock_entregas e where e.deuda_id = public.stock_deudas.id)),
            cancelada = false, desde_reserva = true
        where public.stock_deudas.desde_reserva or public.stock_deudas.cancelada;
  end if;
  return public.req_material_listar(p_req);
end $f$;

create or replace function public.req_deuda_entregar(p_deuda uuid, p_cantidad integer, p_desde_bodega boolean default false, p_nota text default null)
returns void language plpgsql security definer set search_path to 'public' as $f$
declare d public.stock_deudas%rowtype; q public.requerimientos%rowtype; a public.stock_articulos%rowtype; v_ent integer; v_bod boolean;
begin
  perform public._stock_admin();
  select * into d from public.stock_deudas where id = p_deuda for update;
  if not found or d.cancelada then raise exception 'Esa entrega ya no está vigente'; end if;
  if coalesce(p_cantidad, 0) <= 0 then raise exception 'Indica cuántas entregaste'; end if;
  select coalesce(sum(cantidad), 0) into v_ent from public.stock_entregas where deuda_id = d.id;
  if v_ent + p_cantidad > d.cantidad then raise exception 'Solo quedan % por entregar', d.cantidad - v_ent; end if;
  select * into q from public.requerimientos where id = d.requerimiento_id;
  select * into a from public.stock_articulos where id = d.articulo_id;
  v_bod := coalesce(p_desde_bodega, false) and not d.desde_reserva;
  insert into public.stock_entregas (deuda_id, cantidad, desde_bodega, nota) values (d.id, p_cantidad, v_bod, nullif(btrim(coalesce(p_nota, '')), ''));
  if v_bod then
    insert into public.stock_movimientos (articulo_id, cantidad, tipo, requerimiento_id, nota)
      values (d.articulo_id, -p_cantidad, 'entrega_contratista', d.requerimiento_id, 'Entrega al contratista · ' || public._req_codigo(q.numero));
  end if;
  perform public._req_hist(d.requerimiento_id, 'stock_entrega', public._stock_nombre(a) || ' × ' || p_cantidad || case when v_bod then ' (salió de bodega)' else '' end);
end $f$;

