-- ============================================================
-- DIMENSIONADOR: hora de aprobacion y poder deshacer un retiro marcado por error
-- Ejecutar en el SQL Editor de Supabase. Se puede ejecutar mas de una vez.
-- Deshacer con: rollback_dimensionador_3.sql
-- ============================================================
-- 1. ordenes_dimensionador() ahora tambien entrega la hora en que se aprobo la orden.
-- 2. ordenes_retiradas_dimensionador(): las ordenes marcadas como retiradas en los ultimos 3 dias.
-- 3. deshacer_retiro(orden): vuelve una orden retirada a la lista. OJO: el telefono del cliente ya se borro
--    al retirarla, asi que no se puede restaurar (no recibira aviso por WhatsApp).

-- La funcion cambia de columnas, por eso se recrea
drop function if exists public.ordenes_dimensionador();

create function public.ordenes_dimensionador()
returns table (
  id uuid,
  cliente_nombre text,
  cliente_rut_enmascarado text,
  plancha text,
  medida text,
  cantidad integer,
  fecha_agendada date,
  nro_boleta text,
  acepta_aviso boolean,
  lista_en timestamptz,
  avisado_en timestamptz,
  aprobado_en timestamptz
)
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_hoy date := (now() at time zone 'America/Santiago')::date;
begin
  if not public.puede_ver_ordenes_dimensionador() then
    raise exception 'No tienes permiso para ver estas ordenes';
  end if;

  return query
  select
    o.id,
    coalesce(nullif(btrim(o.cliente_nombre), ''), 'Sin nombre'),
    case when o.cliente_rut is null then null
         else regexp_replace(o.cliente_rut, '\d{3}-[\dkK]$', '•••-•', 'i') end,
    t.nombre::text,
    t.medida::text,
    o.cantidad::integer,
    o.fecha_agendada::date,
    o.nro_boleta::text,
    o.avisos_whatsapp,
    o.lista_en,
    o.avisado_en,
    o.aprobado_en
  from public.ordenes o
  left join public.tipos_plancha t on t.id = o.tipo_plancha_id
  where o.estado::text = 'aprobada'
    and o.fecha_agendada is not null
    and (o.lista_en is not null or o.fecha_agendada >= v_hoy - 7)
    and o.retirada_en is null
  order by (o.lista_en is not null), o.fecha_agendada, o.creado_en;
end;
$$;

revoke execute on function public.ordenes_dimensionador() from public, anon;
grant execute on function public.ordenes_dimensionador() to authenticated;

-- Retiradas de los ultimos 3 dias (la ventana en la que se puede deshacer)
create or replace function public.ordenes_retiradas_dimensionador()
returns table (
  id uuid,
  cliente_nombre text,
  plancha text,
  medida text,
  cantidad integer,
  nro_boleta text,
  aprobado_en timestamptz,
  lista_en timestamptz,
  retirada_en timestamptz
)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not public.puede_ver_ordenes_dimensionador() then
    raise exception 'No tienes permiso para ver estas ordenes';
  end if;

  return query
  select
    o.id,
    coalesce(nullif(btrim(o.cliente_nombre), ''), 'Sin nombre'),
    t.nombre::text,
    t.medida::text,
    o.cantidad::integer,
    o.nro_boleta::text,
    o.aprobado_en,
    o.lista_en,
    o.retirada_en
  from public.ordenes o
  left join public.tipos_plancha t on t.id = o.tipo_plancha_id
  where o.estado::text = 'aprobada'
    and o.retirada_en is not null
    and o.retirada_en >= now() - interval '3 days'
  order by o.retirada_en desc;
end;
$$;

revoke execute on function public.ordenes_retiradas_dimensionador() from public, anon;
grant execute on function public.ordenes_retiradas_dimensionador() to authenticated;

-- Deshace un retiro marcado por error (solo dentro de los 3 dias)
create or replace function public.deshacer_retiro(p_orden uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_rol text;
  v_nombre text;
begin
  select p.rol::text, p.nombre into v_rol, v_nombre
  from public.profiles p where p.id = auth.uid() and p.activo is not false;
  if v_rol is null or v_rol not in ('dimensionador', 'administrador', 'vendedor') then
    raise exception 'No tienes permiso para deshacer retiros';
  end if;

  perform set_config('app.via_funcion_aviso', 'si', true);
  update public.ordenes
     set retirada_en = null
   where id = p_orden
     and estado::text = 'aprobada'
     and retirada_en is not null
     and retirada_en >= now() - interval '3 days';
  if not found then
    raise exception 'La orden no existe, no estaba retirada o ya pasaron mas de 3 dias';
  end if;

  insert into public.logs (usuario_id, usuario_nombre, accion, entidad, detalle)
  values (auth.uid(), v_nombre, 'DESHACER_RETIRO', 'orden', jsonb_build_object('orden_id', p_orden));
end;
$$;

revoke execute on function public.deshacer_retiro(uuid) from public, anon;
grant execute on function public.deshacer_retiro(uuid) to authenticated;

-- Comprobacion: debe devolver 3 (las tres funciones existen)
select count(*) as funciones
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('ordenes_dimensionador', 'ordenes_retiradas_dimensionador', 'deshacer_retiro');
