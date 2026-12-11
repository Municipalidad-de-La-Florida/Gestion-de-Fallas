-- Roles del stock en requerimientos + registro en el historial del requerimiento:
--  · declarar material: administrador o el contratista al que está derivado el requerimiento
--  · "debo entregar": administrador, o el ITO que creó el requerimiento mientras esté derivado/asignado/devuelto
--  · marcar entregas y validar/rechazar: solo administrador
create or replace function public._req_hist(p_req uuid, p_accion text, p_com text) returns void language sql security definer set search_path = public as $$
  insert into public.requerimientos_historial (req_id, usuario_id, accion, estado_desde, estado_hasta, comentario)
  select r.id, auth.uid(), p_accion, r.estado, r.estado, p_com from public.requerimientos r where r.id = p_req
$$;
revoke all on function public._req_hist(uuid, text, text) from public, anon, authenticated;

create or replace function public.req_declarar_material(p_req uuid, p_articulo uuid, p_tipo text, p_cantidad integer, p_nota text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.requerimientos%rowtype; a public.stock_articulos%rowtype;
begin
  perform public._stock_ver();
  select * into r from public.requerimientos where id = p_req for update;
  if not found or not public._req_ve(r, auth.uid()) then raise exception 'Requerimiento no encontrado'; end if;
  if not (public._req_es_admin(auth.uid()) or r.derivado_a = auth.uid()) then raise exception 'Solo el contratista del requerimiento puede declarar material'; end if;
  if p_tipo not in ('retiro', 'instalacion') then raise exception 'Tipo no válido'; end if;
  if r.estado in ('cerrado', 'anulado') and not public._req_es_admin(auth.uid()) then raise exception 'El requerimiento ya está %', r.estado; end if;
  select * into a from public.stock_articulos where id = p_articulo;
  if not found then raise exception 'Artículo no encontrado'; end if;
  if coalesce(p_cantidad, 0) <= 0 then
    delete from public.stock_declaraciones where requerimiento_id = p_req and articulo_id = p_articulo and tipo = p_tipo and estado = 'pendiente'
      and (declarado_por = auth.uid() or public._req_es_admin(auth.uid()));
  else
    insert into public.stock_declaraciones (requerimiento_id, articulo_id, tipo, cantidad, nota)
      values (p_req, p_articulo, p_tipo, p_cantidad, nullif(btrim(coalesce(p_nota, '')), ''))
      on conflict (requerimiento_id, articulo_id, tipo) where estado = 'pendiente'
      do update set cantidad = excluded.cantidad, nota = excluded.nota, declarado_por = auth.uid(), declarado_en = now();
    perform public._req_hist(p_req, 'stock_declarar', case p_tipo when 'retiro' then 'Retiro: ' else 'Instalación: ' end || public._stock_nombre(a) || ' × ' || p_cantidad);
    if not public._req_es_admin(auth.uid()) then
      perform public._req_avisar((select coalesce(array_agg(id), '{}'::uuid[]) from public.usuarios where rol = 'admin'),
        public._req_codigo(r.numero) || ' · material por validar', coalesce(public._req_nombre(auth.uid()), '') || ' declaró material (' || p_tipo || ')', r.id);
    end if;
  end if;
  return public.req_declaraciones_listar(p_req);
end $$;

create or replace function public.stock_validar(p_decl uuid, p_aceptar boolean, p_cantidad integer default null) returns void
language plpgsql security definer set search_path = public as $$
declare d public.stock_declaraciones%rowtype; q public.requerimientos%rowtype; a public.stock_articulos%rowtype; v_qty integer; v_prev integer; v_est text;
begin
  perform public._stock_admin();
  select * into d from public.stock_declaraciones where id = p_decl for update;
  if not found or d.estado <> 'pendiente' then raise exception 'La declaración ya no está pendiente'; end if;
  select * into q from public.requerimientos where id = d.requerimiento_id for update;
  select * into a from public.stock_articulos where id = d.articulo_id;
  if not coalesce(p_aceptar, false) then
    update public.stock_declaraciones set estado = 'rechazado', validado_por = auth.uid(), validado_en = now() where id = d.id;
    perform public._req_hist(d.requerimiento_id, 'stock_rechazar', public._stock_nombre(a) || ' × ' || d.cantidad);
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
  perform public._req_hist(d.requerimiento_id, 'stock_validar', case d.tipo when 'retiro' then 'Retiro: ' else 'Instalación: ' end || public._stock_nombre(a) || ' × ' || v_qty);
end $$;

create or replace function public.req_deuda_set(p_req uuid, p_articulo uuid, p_cantidad integer, p_nota text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.requerimientos%rowtype; a public.stock_articulos%rowtype; v_ent integer; v_admin boolean := public._req_es_admin(auth.uid());
begin
  perform public._stock_ver();
  select * into r from public.requerimientos where id = p_req for update;
  if not found or not public._req_ve(r, auth.uid()) then raise exception 'Requerimiento no encontrado'; end if;
  if not v_admin and (r.creado_por is distinct from auth.uid() or r.estado not in ('derivado', 'asignado', 'devuelto')) then
    raise exception 'Solo el ITO que lo solicitó puede cambiarlo, y antes de que se ejecute';
  end if;
  if r.estado = 'anulado' then raise exception 'El requerimiento está anulado'; end if;
  select * into a from public.stock_articulos where id = p_articulo;
  if not found then raise exception 'Artículo no encontrado'; end if;
  select coalesce(sum(e.cantidad), 0) into v_ent from public.stock_entregas e join public.stock_deudas d on d.id = e.deuda_id where d.requerimiento_id = p_req and d.articulo_id = p_articulo;
  if coalesce(p_cantidad, 0) <= 0 then
    if v_ent = 0 then delete from public.stock_deudas where requerimiento_id = p_req and articulo_id = p_articulo;
    else update public.stock_deudas set cancelada = true where requerimiento_id = p_req and articulo_id = p_articulo; end if;
    perform public._req_hist(p_req, 'stock_debe', 'Quitó: ' || public._stock_nombre(a));
  else
    if p_cantidad < v_ent then raise exception 'Ya se entregaron % de este modelo; no puedes dejar menos', v_ent; end if;
    insert into public.stock_deudas (requerimiento_id, articulo_id, cantidad, nota) values (p_req, p_articulo, p_cantidad, nullif(btrim(coalesce(p_nota, '')), ''))
      on conflict (requerimiento_id, articulo_id) do update set cantidad = excluded.cantidad, cancelada = false, nota = coalesce(excluded.nota, public.stock_deudas.nota);
    perform public._req_hist(p_req, 'stock_debe', public._stock_nombre(a) || ' × ' || p_cantidad);
  end if;
  return public.req_deudas_listar(p_req);
end $$;

create or replace function public.req_deuda_entregar(p_deuda uuid, p_cantidad integer, p_desde_bodega boolean default false, p_nota text default null) returns void
language plpgsql security definer set search_path = public as $$
declare d public.stock_deudas%rowtype; q public.requerimientos%rowtype; a public.stock_articulos%rowtype; v_ent integer;
begin
  perform public._stock_admin();
  select * into d from public.stock_deudas where id = p_deuda for update;
  if not found or d.cancelada then raise exception 'Esa entrega ya no está vigente'; end if;
  if coalesce(p_cantidad, 0) <= 0 then raise exception 'Indica cuántas entregaste'; end if;
  select coalesce(sum(cantidad), 0) into v_ent from public.stock_entregas where deuda_id = d.id;
  if v_ent + p_cantidad > d.cantidad then raise exception 'Solo quedan % por entregar', d.cantidad - v_ent; end if;
  select * into q from public.requerimientos where id = d.requerimiento_id;
  select * into a from public.stock_articulos where id = d.articulo_id;
  insert into public.stock_entregas (deuda_id, cantidad, desde_bodega, nota) values (d.id, p_cantidad, coalesce(p_desde_bodega, false), nullif(btrim(coalesce(p_nota, '')), ''));
  if coalesce(p_desde_bodega, false) then
    insert into public.stock_movimientos (articulo_id, cantidad, tipo, requerimiento_id, nota)
      values (d.articulo_id, -p_cantidad, 'entrega_contratista', d.requerimiento_id, 'Entrega al contratista · ' || public._req_codigo(q.numero));
  end if;
  perform public._req_hist(d.requerimiento_id, 'stock_entrega', public._stock_nombre(a) || ' × ' || p_cantidad || case when coalesce(p_desde_bodega, false) then ' (salió de bodega)' else '' end);
end $$;
