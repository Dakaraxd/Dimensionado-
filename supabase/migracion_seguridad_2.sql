-- ============================================================
-- SEGURIDAD (revision general, dic 2026)
-- Ejecutar en el SQL Editor de Supabase. Se puede ejecutar mas de una vez.
-- Deshacer con: rollback_seguridad_2.sql
-- ============================================================
-- 1) Una cuenta ya no puede cambiarse a si misma el rol ni reactivarse.
-- 2) Una cuenta desactivada deja de poder leer y escribir datos (antes bastaba con tener sesion).
-- 3) El rol "solo_lectura" ya no lee ordenes, proyectos ni servicios (llevan RUT, telefono y correo del cliente).
--    Hoy ningun usuario tiene ese rol.
-- ============================================================

-- ---- 1) Nadie edita su propio rol ni su estado ----
create or replace function public.proteger_perfil_propio()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  -- auth.uid() es nulo cuando actua el servidor (funciones de Edge con service_role): ahi no aplica
  if auth.uid() is not null and old.id = auth.uid()
     and (new.rol is distinct from old.rol or new.activo is distinct from old.activo) then
    raise exception 'No puedes cambiar tu propio rol ni el estado de tu cuenta';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_proteger_perfil_propio on public.profiles;
create trigger trg_proteger_perfil_propio
  before update on public.profiles
  for each row execute function public.proteger_perfil_propio();

-- ---- 2) Cuenta activa ----
-- Con una cuenta inactiva, mi_rol() devuelve nulo: dejan de cumplirse todas las politicas por rol
create or replace function public.mi_rol()
returns rol_usuario
language sql stable security definer
set search_path to 'public'
as $$
  select rol from profiles where id = auth.uid() and activo is not false
$$;

create or replace function public.cuenta_activa()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.activo is not false)
$$;

revoke execute on function public.cuenta_activa() from public, anon;
grant execute on function public.cuenta_activa() to authenticated;

-- Lectura: ademas de tener sesion, la cuenta debe estar activa
-- (en profiles cada quien sigue viendo su propia fila para que la app pueda decir "tu cuenta esta inactiva")
drop policy if exists "profiles: lectura autenticados" on public.profiles;
create policy "profiles: lectura autenticados" on public.profiles for select
  using (auth.role() = 'authenticated' and ((select public.cuenta_activa()) or id = auth.uid()));

drop policy if exists "stock: lectura autenticados" on public.stock_diario;
create policy "stock: lectura autenticados" on public.stock_diario for select
  using (auth.role() = 'authenticated' and (select public.cuenta_activa()));

drop policy if exists "stock_general: lectura autenticados" on public.stock_general;
create policy "stock_general: lectura autenticados" on public.stock_general for select
  using (auth.role() = 'authenticated' and (select public.cuenta_activa()));

drop policy if exists "tipos: lectura autenticados" on public.tipos_plancha;
create policy "tipos: lectura autenticados" on public.tipos_plancha for select
  using (auth.role() = 'authenticated' and (select public.cuenta_activa()));

drop policy if exists "planificacion: lectura autenticados" on public.planificacion_dias;
create policy "planificacion: lectura autenticados" on public.planificacion_dias for select
  using (auth.role() = 'authenticated' and (select public.cuenta_activa()));

drop policy if exists "movimientos: lectura autenticados" on public.movimientos_inventario;
create policy "movimientos: lectura autenticados" on public.movimientos_inventario for select
  using (auth.role() = 'authenticated' and (select public.cuenta_activa()));

-- Registro de actividad: solo cuentas activas insertan
drop policy if exists "logs: autenticados insertan" on public.logs;
create policy "logs: autenticados insertan" on public.logs for insert
  with check (auth.role() = 'authenticated' and usuario_id = auth.uid() and (select public.cuenta_activa()));

-- ---- 3) Ordenes, proyectos y servicios: ni dimensionador ni solo_lectura, ni cuentas inactivas ----
drop policy if exists "ordenes: lectura autenticados" on public.ordenes;
create policy "ordenes: lectura autenticados" on public.ordenes for select
  using (auth.role() = 'authenticated' and (select public.cuenta_activa())
         and coalesce(mi_rol()::text, '') not in ('dimensionador', 'solo_lectura'));

drop policy if exists "proyectos: lectura autenticados" on public.proyectos_dimensionado;
create policy "proyectos: lectura autenticados" on public.proyectos_dimensionado for select
  using (auth.role() = 'authenticated' and (select public.cuenta_activa())
         and coalesce(mi_rol()::text, '') not in ('dimensionador', 'solo_lectura'));

drop policy if exists "orden_servicios: lectura autenticados" on public.orden_servicios;
create policy "orden_servicios: lectura autenticados" on public.orden_servicios for select
  using (auth.role() = 'authenticated' and (select public.cuenta_activa())
         and coalesce(mi_rol()::text, '') not in ('dimensionador', 'solo_lectura'));

-- ---- Comprobacion rapida (debe devolver 3 triggers/funciones y las 10 politicas de lectura) ----
select
  (select count(*) from pg_trigger where tgname = 'trg_proteger_perfil_propio') as trigger_perfil,
  (select count(*) from pg_proc where proname in ('cuenta_activa', 'proteger_perfil_propio')) as funciones,
  (select count(*) from pg_policies where schemaname = 'public' and cmd = 'SELECT' and qual like '%cuenta_activa%') as politicas_lectura;
