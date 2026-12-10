-- ============================================================
-- DIMENSIONADOR: ver el planificador (calendario del mes) en SOLO LECTURA
-- Ejecutar en el SQL Editor de Supabase. Se puede ejecutar mas de una vez.
-- Deshacer con: rollback_dimensionador_5.sql
-- ============================================================
-- Agrega UNA funcion nueva que solo lee. No cambia tablas, politicas ni otras funciones.
-- El dimensionador no puede leer la tabla de ordenes (por privacidad), asi que esta funcion le entrega
-- lo justo para el calendario: cupos por dia y, por orden, solo plancha, cantidad, estado, boleta y vendedor.
-- NO entrega RUT, telefono, correo, nombre del cliente ni notas.

create or replace function public.tablero_dimensionador(p_desde date, p_hasta date)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not public.puede_ver_ordenes_dimensionador() then
    raise exception 'No tienes permiso para ver el planificador';
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 62 then
    raise exception 'Rango de fechas invalido';
  end if;

  return jsonb_build_object(
    'dias', coalesce((
      select jsonb_agg(to_jsonb(v) order by v.fecha)
      from public.vista_dias_mes v
      where v.fecha between p_desde and p_hasta
    ), '[]'::jsonb),
    'ordenes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id,
        'cantidad', o.cantidad,
        'fecha_agendada', o.fecha_agendada,
        'estado', o.estado::text,
        'nro_boleta', o.nro_boleta,
        'vendedor', jsonb_build_object('nombre', pr.nombre),
        'tipo', jsonb_build_object('nombre', t.nombre, 'medida', t.medida, 'categoria', t.categoria)
      ) order by o.creado_en)
      from public.ordenes o
      left join public.tipos_plancha t on t.id = o.tipo_plancha_id
      left join public.profiles pr on pr.id = o.vendedor_id
      where o.estado::text in ('pendiente', 'aprobada')
        and o.fecha_agendada between p_desde and p_hasta
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.tablero_dimensionador(date, date) from public, anon;
grant execute on function public.tablero_dimensionador(date, date) to authenticated;

-- Comprobacion: debe devolver 1
select count(*) as funcion_creada from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'tablero_dimensionador';
