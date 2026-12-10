-- ============================================================
-- META ANUAL: el TRABAJADOR ve solo el PORCENTAJE de avance (sin cifras)
-- Ejecutar en el SQL Editor de Supabase. Requiere `migracion_meta_anual.sql` y `_2`. Se puede ejecutar mas de una vez.
-- Deshacer con: rollback_meta_anual_3.sql
-- ============================================================
-- Agrega UNA funcion nueva. NO cambia la tabla metas_anuales ni meta_anual_resumen: el trabajador sigue sin poder
-- leer la meta, las planchas vendidas ni ninguna otra cifra. Esta funcion solo devuelve un numero entre 0 y 100
-- (el porcentaje redondeado al entero), calculado igual que la tarjeta del administrador:
--   meta = base * (1 + porcentaje/100), con base = cifra ingresada por el subgerente o, si no hay, lo vendido el anio anterior.

create or replace function public.meta_avance_porcentaje()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_anio    integer := extract(year from (now() at time zone 'America/Santiago'))::integer;
  v_total   integer;
  v_previo  integer;
  v_fila    public.metas_anuales%rowtype;
  v_base    numeric;
  v_meta    numeric;
  v_hay     boolean;
begin
  if auth.uid() is null
     or not coalesce((select p.activo from public.profiles p where p.id = auth.uid()), false)
     or mi_rol()::text not in ('administrador', 'subgerente', 'vendedor') then
    raise exception 'No tienes permiso para ver este dato';
  end if;

  select coalesce(sum(o.cantidad), 0)::integer into v_total
  from public.ordenes o
  where o.estado = 'aprobada'
    and (o.aprobado_en at time zone 'America/Santiago')::date between make_date(v_anio, 1, 1) and make_date(v_anio, 12, 31);

  select coalesce(sum(o.cantidad), 0)::integer into v_previo
  from public.ordenes o
  where o.estado = 'aprobada'
    and (o.aprobado_en at time zone 'America/Santiago')::date between make_date(v_anio - 1, 1, 1) and make_date(v_anio - 1, 12, 31);

  select * into v_fila from public.metas_anuales where anio = v_anio;
  v_hay := found;

  if v_hay and v_fila.ventas_anio_anterior > 0 then v_base := v_fila.ventas_anio_anterior;
  elsif v_previo > 0 then v_base := v_previo;
  else return jsonb_build_object('avance_pct', null);
  end if;

  v_meta := ceil(v_base * (1 + coalesce(case when v_hay then v_fila.porcentaje end, 25) / 100));
  return jsonb_build_object('avance_pct', least(100, greatest(0, round(v_total / v_meta * 100)))::integer);
end;
$$;

revoke execute on function public.meta_avance_porcentaje() from public, anon;
grant execute on function public.meta_avance_porcentaje() to authenticated;

-- Comprobacion: debe devolver 1
select count(*) as funcion_creada from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'meta_avance_porcentaje';
