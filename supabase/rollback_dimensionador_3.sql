-- ROLLBACK de migracion_dimensionador_3.sql
drop function if exists public.deshacer_retiro(uuid);
drop function if exists public.ordenes_retiradas_dimensionador();
drop function if exists public.ordenes_dimensionador();

-- ordenes_dimensionador como estaba (sin aprobado_en)
create function public.ordenes_dimensionador()
returns table (
  id uuid, cliente_nombre text, cliente_rut_enmascarado text, plancha text, medida text, cantidad integer,
  fecha_agendada date, nro_boleta text, acepta_aviso boolean, lista_en timestamptz, avisado_en timestamptz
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
  select o.id, coalesce(nullif(btrim(o.cliente_nombre), ''), 'Sin nombre'),
    case when o.cliente_rut is null then null else regexp_replace(o.cliente_rut, '\d{3}-[\dkK]$', '•••-•', 'i') end,
    t.nombre::text, t.medida::text, o.cantidad::integer, o.fecha_agendada::date, o.nro_boleta::text,
    o.avisos_whatsapp, o.lista_en, o.avisado_en
  from public.ordenes o
  left join public.tipos_plancha t on t.id = o.tipo_plancha_id
  where o.estado::text = 'aprobada' and o.fecha_agendada is not null
    and (o.lista_en is not null or o.fecha_agendada >= v_hoy - 7)
    and o.retirada_en is null
  order by (o.lista_en is not null), o.fecha_agendada, o.creado_en;
end;
$$;
revoke execute on function public.ordenes_dimensionador() from public, anon;
grant execute on function public.ordenes_dimensionador() to authenticated;
