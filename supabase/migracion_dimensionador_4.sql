-- ============================================================
-- DIMENSIONADOR: historial de ordenes entregadas (solo lectura)
-- Ejecutar en el SQL Editor de Supabase. Se puede ejecutar mas de una vez.
-- Deshacer con: rollback_dimensionador_4.sql
-- ============================================================
-- Agrega UNA funcion nueva que solo lee. No modifica tablas, ni otras funciones, ni permisos existentes.
-- Entrega las ordenes ya entregadas (retiradas) de los ultimos N dias (maximo 365, hasta 500 filas),
-- con el RUT enmascarado y sin telefono (el telefono se borra al entregar).

create or replace function public.historial_entregadas_dimensionador(p_dias integer default 30)
returns table (
  id uuid,
  cliente_nombre text,
  cliente_rut_enmascarado text,
  plancha text,
  medida text,
  cantidad integer,
  nro_boleta text,
  aprobado_en timestamptz,
  lista_en timestamptz,
  retirada_en timestamptz,
  preparado_por text,
  es_mia boolean
)
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_dias integer := greatest(1, least(coalesce(p_dias, 30), 365));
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
    o.nro_boleta::text,
    o.aprobado_en,
    o.lista_en,
    o.retirada_en,
    pr.nombre::text,
    (o.lista_por is not null and o.lista_por = auth.uid())
  from public.ordenes o
  left join public.tipos_plancha t on t.id = o.tipo_plancha_id
  left join public.profiles pr on pr.id = o.lista_por
  where o.estado::text = 'aprobada'
    and o.retirada_en is not null
    and o.retirada_en >= now() - make_interval(days => v_dias)
  order by o.retirada_en desc
  limit 500;
end;
$$;

revoke execute on function public.historial_entregadas_dimensionador(integer) from public, anon;
grant execute on function public.historial_entregadas_dimensionador(integer) to authenticated;

-- Comprobacion: debe devolver 1
select count(*) as funcion_creada from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'historial_entregadas_dimensionador';
