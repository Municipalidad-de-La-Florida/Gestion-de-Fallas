-- Revisión de stock por requerimiento: tabla de revisiones + funciones; stock_requerimientos lista todos los requerimientos (ya aplicado en producción).
-- Ver migración "stock_revision_requerimientos".
create table if not exists public.stock_revisiones (
  requerimiento_id uuid primary key references public.requerimientos(id) on delete cascade,
  revisado_por uuid default auth.uid(),
  revisado_en timestamptz not null default now(),
  nota text
);
alter table public.stock_revisiones enable row level security;
revoke all on public.stock_revisiones from public, anon, authenticated;
-- funciones: stock_revisar(p_req, p_nota), stock_reabrir_revision(p_req), stock_requerimientos() (admin; incluye 'revision', 'ubic', 'cerrado_en')
-- Migración "stock_sin_movimiento": columna sin_movimiento en stock_revisiones y stock_revisar(p_req, p_nota, p_sin_movimiento).
alter table public.stock_revisiones add column if not exists sin_movimiento boolean not null default false;
