-- ============================================================
-- ROLLBACK de migracion_seguridad_2.sql: deja las reglas como estaban antes
-- ============================================================

drop trigger if exists trg_proteger_perfil_propio on public.profiles;
drop function if exists public.proteger_perfil_propio();

create or replace function public.mi_rol()
returns rol_usuario
language sql stable security definer
set search_path to 'public'
as $$
  select rol from profiles where id = auth.uid()
$$;

drop policy if exists "profiles: lectura autenticados" on public.profiles;
create policy "profiles: lectura autenticados" on public.profiles for select
  using (auth.role() = 'authenticated');

drop policy if exists "stock: lectura autenticados" on public.stock_diario;
create policy "stock: lectura autenticados" on public.stock_diario for select
  using (auth.role() = 'authenticated');

drop policy if exists "stock_general: lectura autenticados" on public.stock_general;
create policy "stock_general: lectura autenticados" on public.stock_general for select
  using (auth.role() = 'authenticated');

drop policy if exists "tipos: lectura autenticados" on public.tipos_plancha;
create policy "tipos: lectura autenticados" on public.tipos_plancha for select
  using (auth.role() = 'authenticated');

drop policy if exists "planificacion: lectura autenticados" on public.planificacion_dias;
create policy "planificacion: lectura autenticados" on public.planificacion_dias for select
  using (auth.role() = 'authenticated');

drop policy if exists "movimientos: lectura autenticados" on public.movimientos_inventario;
create policy "movimientos: lectura autenticados" on public.movimientos_inventario for select
  using (auth.role() = 'authenticated');

drop policy if exists "logs: autenticados insertan" on public.logs;
create policy "logs: autenticados insertan" on public.logs for insert
  with check (auth.role() = 'authenticated' and usuario_id = auth.uid());

-- ordenes, proyectos y servicios: como quedaron tras la fase 26 (solo se excluye al dimensionador)
drop policy if exists "ordenes: lectura autenticados" on public.ordenes;
create policy "ordenes: lectura autenticados" on public.ordenes for select
  using (auth.role() = 'authenticated' and coalesce(mi_rol()::text, '') <> 'dimensionador');

drop policy if exists "proyectos: lectura autenticados" on public.proyectos_dimensionado;
create policy "proyectos: lectura autenticados" on public.proyectos_dimensionado for select
  using (auth.role() = 'authenticated' and coalesce(mi_rol()::text, '') <> 'dimensionador');

drop policy if exists "orden_servicios: lectura autenticados" on public.orden_servicios;
create policy "orden_servicios: lectura autenticados" on public.orden_servicios for select
  using (auth.role() = 'authenticated' and coalesce(mi_rol()::text, '') <> 'dimensionador');

drop function if exists public.cuenta_activa();
