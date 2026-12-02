-- ============================================================
-- FASE 26 (parte 2) — El dimensionador solo ve órdenes recientes
-- Ejecutar en el SQL Editor DESPUÉS de migracion_dimensionador.sql. Se puede ejecutar más de una vez.
-- ============================================================
-- Problema: las órdenes con cortes que ya existían antes de esta función no tienen "lista_en", así que
-- aparecían como "por preparar" aunque sean de mayo o junio. Ahora solo se muestran las órdenes cuyo día de corte
-- es de los últimos 7 días (o futuro). No modifica ninguna orden.
-- ============================================================

create or replace function public.resumen_dimensionador()
returns table (planchas_vendidas_hoy bigint, ordenes_en_espera bigint, ordenes_avisadas_hoy bigint)
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_hoy date := (now() at time zone 'America/Santiago')::date;
begin
  if not public.puede_ver_ordenes_dimensionador() then
    raise exception 'No tienes permiso para ver este resumen';
  end if;

  return query
  select
    coalesce((select sum(o.cantidad) from public.ordenes o
              where o.estado::text = 'aprobada'
                and (o.aprobado_en at time zone 'America/Santiago')::date = v_hoy), 0)::bigint,
    (select count(*) from public.ordenes o
      where o.estado::text = 'aprobada' and o.fecha_agendada is not null
        and o.fecha_agendada >= v_hoy - 7
        and o.lista_en is null and o.retirada_en is null)::bigint,
    (select count(*) from public.ordenes o
      where o.lista_en is not null
        and (o.lista_en at time zone 'America/Santiago')::date = v_hoy)::bigint;
end;
$$;

revoke execute on function public.resumen_dimensionador() from public, anon;
grant execute on function public.resumen_dimensionador() to authenticated;

create or replace function public.ordenes_dimensionador()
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
  avisado_en timestamptz
)
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_hoy date := (now() at time zone 'America/Santiago')::date;
begin
  if not public.puede_ver_ordenes_dimensionador() then
    raise exception 'No tienes permiso para ver estas órdenes';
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
    o.avisado_en
  from public.ordenes o
  left join public.tipos_plancha t on t.id = o.tipo_plancha_id
  where o.estado::text = 'aprobada'
    and o.fecha_agendada is not null
    and o.fecha_agendada >= v_hoy - 7
    and o.retirada_en is null
  order by (o.lista_en is not null), o.fecha_agendada, o.creado_en;
end;
$$;

revoke execute on function public.ordenes_dimensionador() from public, anon;
grant execute on function public.ordenes_dimensionador() to authenticated;
