-- Stock de luminarias y ganchos para Requerimientos (solo administrador).
-- Tablas: stock_articulos (catálogo), stock_movimientos (libro de movimientos: el stock es la suma), stock_reservas (material de cada requerimiento).
-- contrato_id NULL = "Municipal" (solo luminarias; los ganchos no llevan contrato). Disponible = en bodega − reservado. Sin stock mínimo.
-- Reservado al planificar la instalación → al cerrar el requerimiento pasa a consumo (movimiento negativo); al anularlo se libera.

create table if not exists public.stock_articulos (
  id uuid primary key default gen_random_uuid(),
  categoria text not null check (categoria in ('luminaria', 'gancho')),
  modelo text not null check (length(btrim(modelo)) > 0),
  potencia integer check (potencia is null or potencia > 0),
  medida text,
  contrato_id uuid references public.contratos(id),
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  check (categoria <> 'gancho' or contrato_id is null)   -- los ganchos no se separan por contrato
);
create unique index if not exists stock_articulos_uq on public.stock_articulos
  (categoria, lower(btrim(modelo)), coalesce(potencia, 0), coalesce(lower(btrim(medida)), ''), coalesce(contrato_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists public.stock_movimientos (
  id uuid primary key default gen_random_uuid(),
  articulo_id uuid not null references public.stock_articulos(id),
  cantidad integer not null check (cantidad <> 0),
  tipo text not null check (tipo in ('ingreso_ito', 'ingreso_retiro', 'ajuste', 'consumo_instalacion')),
  requerimiento_id uuid references public.requerimientos(id) on delete set null,
  nota text,
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now()
);
create index if not exists stock_mov_art on public.stock_movimientos (articulo_id, creado_en desc);

create table if not exists public.stock_reservas (
  id uuid primary key default gen_random_uuid(),
  requerimiento_id uuid not null references public.requerimientos(id) on delete cascade,
  articulo_id uuid not null references public.stock_articulos(id),
  cantidad integer not null check (cantidad > 0),
  estado text not null default 'reservado' check (estado in ('reservado', 'consumido', 'liberado')),
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now(),
  unique (requerimiento_id, articulo_id)
);

-- Todo el acceso es por las funciones de abajo (solo administrador): las tablas no se tocan directo
alter table public.stock_articulos enable row level security;
alter table public.stock_movimientos enable row level security;
alter table public.stock_reservas enable row level security;
revoke all on public.stock_articulos, public.stock_movimientos, public.stock_reservas from public, anon, authenticated;

create or replace function public._stock_admin() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public._req_es_admin(auth.uid()) then raise exception 'Solo el administrador puede usar el stock'; end if;
end $$;

create or replace function public._stock_nombre(a public.stock_articulos) returns text language sql stable set search_path = public as $$
  select a.modelo || coalesce(' ' || a.potencia || ' W', '') || coalesce(' ' || nullif(btrim(a.medida), ''), '')
$$;

create or replace function public.stock_resumen() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._stock_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'categoria', a.categoria, 'modelo', a.modelo, 'potencia', a.potencia, 'medida', a.medida, 'activo', a.activo,
      'contrato_id', a.contrato_id, 'contrato', case when a.categoria = 'gancho' then null else coalesce(c.nombre, 'Municipal') end,
      'bodega', coalesce(m.s, 0), 'reservado', coalesce(r.s, 0), 'disponible', coalesce(m.s, 0) - coalesce(r.s, 0)
    ) order by a.categoria, coalesce(c.nombre, 'Municipal'), a.modelo, a.potencia nulls first, a.medida)
    from public.stock_articulos a
    left join public.contratos c on c.id = a.contrato_id
    left join lateral (select sum(cantidad)::int s from public.stock_movimientos where articulo_id = a.id) m on true
    left join lateral (select sum(cantidad)::int s from public.stock_reservas where articulo_id = a.id and estado = 'reservado') r on true
  ), '[]'::jsonb);
end $$;

create or replace function public.stock_articulo_guardar(p_id uuid, p_categoria text, p_modelo text, p_potencia integer, p_medida text, p_contrato uuid, p_activo boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public._stock_admin();
  if p_categoria not in ('luminaria', 'gancho') then raise exception 'Categoría no válida'; end if;
  if nullif(btrim(coalesce(p_modelo, '')), '') is null then raise exception 'Escribe el modelo'; end if;
  if p_categoria = 'gancho' then p_contrato := null; end if;
  begin
    if p_id is null then
      insert into public.stock_articulos (categoria, modelo, potencia, medida, contrato_id, activo)
        values (p_categoria, btrim(p_modelo), p_potencia, nullif(btrim(coalesce(p_medida, '')), ''), p_contrato, coalesce(p_activo, true)) returning id into v_id;
    else
      update public.stock_articulos set categoria = p_categoria, modelo = btrim(p_modelo), potencia = p_potencia,
        medida = nullif(btrim(coalesce(p_medida, '')), ''), contrato_id = p_contrato, activo = coalesce(p_activo, true) where id = p_id returning id into v_id;
      if v_id is null then raise exception 'Artículo no encontrado'; end if;
    end if;
  exception when unique_violation then raise exception 'Ya existe un artículo igual (mismo modelo, potencia o medida y contrato)';
  end;
  return v_id;
end $$;

create or replace function public.stock_mover(p_articulo uuid, p_cantidad integer, p_motivo text, p_nota text default null, p_req uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._stock_admin();
  if p_motivo not in ('ingreso_ito', 'ingreso_retiro', 'ajuste') then raise exception 'Motivo no válido'; end if;
  if coalesce(p_cantidad, 0) = 0 then raise exception 'La cantidad no puede ser 0'; end if;
  if p_motivo <> 'ajuste' and p_cantidad < 0 then raise exception 'Un ingreso debe ser positivo'; end if;
  if not exists (select 1 from public.stock_articulos where id = p_articulo) then raise exception 'Artículo no encontrado'; end if;
  insert into public.stock_movimientos (articulo_id, cantidad, tipo, requerimiento_id, nota) values (p_articulo, p_cantidad, p_motivo, p_req, nullif(btrim(coalesce(p_nota, '')), ''));
end $$;

create or replace function public.stock_movimientos_listar(p_articulo uuid, p_limite integer default 40) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._stock_admin();
  return coalesce((select jsonb_agg(x order by x->>'fecha' desc) from (
    select jsonb_build_object('fecha', m.creado_en, 'tipo', m.tipo, 'cantidad', m.cantidad, 'nota', m.nota,
      'req', case when q.id is null then null else public._req_codigo(q.numero) end, 'usuario', public._req_nombre(m.creado_por)) x
    from public.stock_movimientos m left join public.requerimientos q on q.id = m.requerimiento_id
    where m.articulo_id = p_articulo order by m.creado_en desc limit greatest(1, least(coalesce(p_limite, 40), 200))) t), '[]'::jsonb);
end $$;

create or replace function public.req_material_listar(p_req uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._stock_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('articulo_id', a.id, 'nombre', public._stock_nombre(a), 'categoria', a.categoria,
      'contrato', case when a.categoria = 'gancho' then null else coalesce(c.nombre, 'Municipal') end, 'cantidad', s.cantidad, 'estado', s.estado) order by a.categoria, public._stock_nombre(a))
    from public.stock_reservas s join public.stock_articulos a on a.id = s.articulo_id left join public.contratos c on c.id = a.contrato_id
    where s.requerimiento_id = p_req and s.estado <> 'liberado'), '[]'::jsonb);
end $$;

-- p_cantidad 0 quita el material del requerimiento
create or replace function public.req_material_set(p_req uuid, p_articulo uuid, p_cantidad integer) returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.requerimientos%rowtype;
begin
  perform public._stock_admin();
  select * into r from public.requerimientos where id = p_req for update;
  if not found then raise exception 'Requerimiento no encontrado'; end if;
  if r.estado in ('cerrado', 'anulado') then raise exception 'El requerimiento ya está %; no se puede cambiar su material', r.estado; end if;
  if coalesce(p_cantidad, 0) <= 0 then
    delete from public.stock_reservas where requerimiento_id = p_req and articulo_id = p_articulo and estado = 'reservado';
  else
    insert into public.stock_reservas (requerimiento_id, articulo_id, cantidad) values (p_req, p_articulo, p_cantidad)
      on conflict (requerimiento_id, articulo_id) do update set cantidad = excluded.cantidad, estado = 'reservado';
  end if;
  return public.req_material_listar(p_req);
end $$;

-- Al cerrar el requerimiento, lo reservado se descuenta de la bodega; al anularlo, se libera
create or replace function public._stock_req_estado() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'cerrado' then
    insert into public.stock_movimientos (articulo_id, cantidad, tipo, requerimiento_id, nota, creado_por)
      select articulo_id, -cantidad, 'consumo_instalacion', new.id, 'Requerimiento ' || public._req_codigo(new.numero) || ' cerrado', auth.uid()
      from public.stock_reservas where requerimiento_id = new.id and estado = 'reservado';
    update public.stock_reservas set estado = 'consumido' where requerimiento_id = new.id and estado = 'reservado';
  elsif new.estado = 'anulado' then
    update public.stock_reservas set estado = 'liberado' where requerimiento_id = new.id and estado = 'reservado';
  end if;
  return new;
end $$;
drop trigger if exists trg_stock_req_estado on public.requerimientos;
create trigger trg_stock_req_estado after update of estado on public.requerimientos
  for each row when (new.estado is distinct from old.estado) execute function public._stock_req_estado();

revoke all on function public.stock_resumen(), public.stock_articulo_guardar(uuid, text, text, integer, text, uuid, boolean), public.stock_mover(uuid, integer, text, text, uuid),
  public.stock_movimientos_listar(uuid, integer), public.req_material_listar(uuid), public.req_material_set(uuid, uuid, integer), public._stock_admin() from public, anon;
grant execute on function public.stock_resumen(), public.stock_articulo_guardar(uuid, text, text, integer, text, uuid, boolean), public.stock_mover(uuid, integer, text, text, uuid),
  public.stock_movimientos_listar(uuid, integer), public.req_material_listar(uuid), public.req_material_set(uuid, uuid, integer) to authenticated;

-- Catálogo inicial: luminarias más usadas de cada contrato (sin cantidades: el stock parte en 0)
insert into public.stock_articulos (categoria, modelo, potencia, contrato_id)
select 'luminaria', v.modelo, v.pot, c.id from (values
  ('Elecnor','VIENTO',38),('Elecnor','VIENTO',73),('Elecnor','VIENTO',27),('Elecnor','VIENTO',105),('Elecnor','ROLLE',25),('Elecnor','ROLLE',53),('Elecnor','CITYLITE',50),('Elecnor','INDUFLOOD',200),
  ('Enel X','VIENTO',39),('Enel X','VIENTO',123),('Enel X','VIENTO',150),('Enel X','VIENTO',30),('Enel X','SILVER',150),('Enel X','RAPEL',120),('Enel X','RAPEL',150),('Enel X','ORO',150)
) v(contrato, modelo, pot) join public.contratos c on c.nombre = v.contrato
on conflict do nothing;
