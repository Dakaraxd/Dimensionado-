-- ============================================================
-- ROLLBACK de migracion_auditoria_telefonos.sql
-- OJO: los telefonos que ya se borraron NO se pueden recuperar. Esto solo deshace las reglas.
-- ============================================================

drop trigger if exists trg_logs_integridad on public.logs;
drop function if exists public.logs_integridad();
drop trigger if exists trg_evento_orden on public.ordenes;
drop function if exists public.registrar_evento_orden();
drop function if exists public.mi_nombre();

select cron.unschedule(jobid) from cron.job where jobname = 'borrar-telefonos-antiguos';

-- Funciones como estaban antes
create or replace function public.borrar_telefonos_antiguos()
returns void
language plpgsql security definer
set search_path to 'public'
as $$
begin
  perform set_config('app.via_funcion_aviso', 'si', true);
  update public.ordenes
     set telefono_cliente = null,
         avisos_whatsapp = false
   where avisos_whatsapp
     and creado_en < now() - interval '60 days';
end;
$$;

create or replace function public.marcar_orden_retirada(p_orden uuid)
returns void
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_rol text;
  v_nombre text;
begin
  select p.rol::text, p.nombre into v_rol, v_nombre
  from public.profiles p where p.id = auth.uid() and p.activo is not false;
  if v_rol is null or v_rol not in ('dimensionador', 'administrador', 'vendedor') then
    raise exception 'No tienes permiso para marcar ordenes como retiradas';
  end if;

  perform set_config('app.via_funcion_aviso', 'si', true);
  update public.ordenes
     set retirada_en = now(),
         telefono_cliente = null,
         avisos_whatsapp = false
   where id = p_orden
     and estado::text = 'aprobada'
     and retirada_en is null;
  if not found then
    raise exception 'La orden no existe, no esta aprobada o ya fue retirada';
  end if;

  insert into public.logs (usuario_id, usuario_nombre, accion, entidad, detalle)
  values (auth.uid(), v_nombre, 'RETIRAR', 'orden', jsonb_build_object('orden_id', p_orden));
end;
$$;

-- ordenes_dimensionador: ventana de 7 dias para todas (como en migracion_dimensionador_2.sql)
create or replace function public.ordenes_dimensionador()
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
    and o.fecha_agendada >= v_hoy - 7 and o.retirada_en is null
  order by (o.lista_en is not null), o.fecha_agendada, o.creado_en;
end;
$$;
