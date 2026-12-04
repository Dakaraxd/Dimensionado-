-- ============================================================
-- REGISTRO CONFIABLE + LIMPIEZA DE TELEFONOS (dic 2026)
-- Ejecutar en el SQL Editor de Supabase. Se puede ejecutar mas de una vez.
-- Deshacer con: rollback_auditoria_telefonos.sql
-- ============================================================
-- A) Registro de actividad (tabla logs) que no se puede falsificar:
--    1. Lo que escribe la app queda con TU nombre y la hora del servidor (no lo que diga el navegador).
--    2. La app solo puede escribir eventos de proyecto, usuario y plancha. Los eventos de ordenes
--       (crear, aprobar, cancelar, anular) los escribe la base de datos con un trigger, no la app.
--    3. Tamano y forma del detalle acotados.
-- B) Telefonos:
--    1. Se borran los telefonos de ordenes canceladas, sin consentimiento, retiradas o de mas de 30 dias,
--       tambien la copia que queda en proyectos_dimensionado. Se programa todos los dias.
--    2. "Marcar como retirada" tambien borra el telefono del proyecto.
--    3. El dimensionador ve SIEMPRE las ordenes listas que aun no se retiran (antes desaparecian a los 7 dias).
-- No se borra ninguna orden: solo los numeros de telefono sin uso.
-- ============================================================

-- ---------------- A) Registro confiable ----------------

create or replace function public.mi_nombre()
returns text
language sql stable security definer
set search_path = public
as $$
  select nombre from public.profiles where id = auth.uid() and activo is not false
$$;

revoke execute on function public.mi_nombre() from public, anon;
grant execute on function public.mi_nombre() to authenticated;

-- Se ejecuta con los permisos de quien inserta: solo restringe a la app (rol "authenticated").
-- Las funciones del servidor y la base de datos (service_role, funciones SECURITY DEFINER) no se restringen.
create or replace function public.logs_integridad()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_nombre text;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if not (new.accion = any (array['CREAR', 'EDITAR', 'ELIMINAR', 'ACTIVAR', 'DESACTIVAR'])
          and new.entidad = any (array['proyecto', 'usuario', 'plancha'])) then
    raise exception 'Este tipo de registro solo lo escribe el servidor';
  end if;

  if new.detalle is not null and (jsonb_typeof(new.detalle) <> 'object' or length(new.detalle::text) > 4000) then
    raise exception 'El detalle del registro no es valido';
  end if;

  v_nombre := public.mi_nombre();
  if v_nombre is null then
    raise exception 'Tu cuenta no puede escribir registros';
  end if;

  new.usuario_id := auth.uid();
  new.usuario_nombre := v_nombre;
  new.creado_en := now();
  return new;
end;
$$;

drop trigger if exists trg_logs_integridad on public.logs;
create trigger trg_logs_integridad
  before insert on public.logs
  for each row execute function public.logs_integridad();

-- Eventos de ordenes escritos por la base de datos (no se pueden falsificar desde el navegador)
create or replace function public.registrar_evento_orden()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_actor    uuid := auth.uid();
  v_accion   text;
  v_nombre   text;
  v_plancha  text;
  v_vendedor text;
  v_det      jsonb;
begin
  -- Sin sesion de usuario (cron, funciones del servidor): esos procesos escriben su propio registro
  if v_actor is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_accion := 'CREAR';
  elsif new.estado::text is distinct from old.estado::text then
    if new.estado::text = 'aprobada' then
      v_accion := 'APROBAR';
    elsif new.estado::text = 'cancelada' then
      v_accion := case when old.estado::text = 'aprobada' then 'ELIMINAR' else 'CANCELAR' end;
    end if;
  end if;

  if v_accion is null then
    return new;
  end if;

  -- El registro nunca debe impedir la operacion
  begin
    select nombre into v_nombre from public.profiles where id = v_actor;
    select trim(coalesce(t.nombre, '') || ' ' || coalesce(t.medida, '')) into v_plancha
      from public.tipos_plancha t where t.id = new.tipo_plancha_id;
    select nombre into v_vendedor from public.profiles where id = new.vendedor_id;

    v_det := jsonb_build_object('orden_id', new.id, 'cantidad', new.cantidad, 'plancha', v_plancha,
                                'fecha_agendada', new.fecha_agendada);
    if v_accion = 'CREAR' then
      v_det := v_det || jsonb_build_object('cliente', new.cliente_nombre);
    end if;
    if v_accion in ('APROBAR', 'ELIMINAR') then
      v_det := v_det || jsonb_build_object('nro_boleta', new.nro_boleta);
    end if;
    -- Si otra persona actua sobre la orden de un compañero, queda anotado de quien era
    if new.vendedor_id is distinct from v_actor then
      v_det := v_det || jsonb_build_object('de_otro_vendedor', v_vendedor);
    end if;

    insert into public.logs (usuario_id, usuario_nombre, accion, entidad, detalle)
    values (v_actor, v_nombre, v_accion, 'orden', v_det);
  exception when others then
    raise warning 'registro de orden no escrito: %', sqlerrm;
  end;

  return new;
end;
$$;

revoke execute on function public.registrar_evento_orden() from public, anon, authenticated;

drop trigger if exists trg_evento_orden on public.ordenes;
create trigger trg_evento_orden
  after insert or update on public.ordenes
  for each row execute function public.registrar_evento_orden();

-- ---------------- B) Telefonos ----------------

-- "Marcar como retirada": ademas borra la copia del telefono en el proyecto de cortes
create or replace function public.marcar_orden_retirada(p_orden uuid)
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

  update public.proyectos_dimensionado set cliente_telefono = null where orden_id = p_orden;

  insert into public.logs (usuario_id, usuario_nombre, accion, entidad, detalle)
  values (auth.uid(), v_nombre, 'RETIRAR', 'orden', jsonb_build_object('orden_id', p_orden));
end;
$$;

-- Red de seguridad diaria: borra telefonos que ya no sirven
create or replace function public.borrar_telefonos_antiguos()
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  perform set_config('app.via_funcion_aviso', 'si', true);

  update public.ordenes
     set telefono_cliente = null,
         avisos_whatsapp = false
   where telefono_cliente is not null
     and (estado::text = 'cancelada'
          or retirada_en is not null
          or avisos_whatsapp = false
          or creado_en < now() - interval '30 days');

  -- La copia en el proyecto de cortes: fuera si la orden ya no tiene telefono (o no hay orden)
  update public.proyectos_dimensionado p
     set cliente_telefono = null
   where p.cliente_telefono is not null
     and (p.orden_id is null
          or not exists (select 1 from public.ordenes o where o.id = p.orden_id and o.telefono_cliente is not null));
end;
$$;

revoke execute on function public.borrar_telefonos_antiguos() from public, anon, authenticated;

-- Programada todos los dias a las 07:30 UTC (03:30 o 04:30 en Chile)
select cron.unschedule(jobid) from cron.job where jobname = 'borrar-telefonos-antiguos';
select cron.schedule('borrar-telefonos-antiguos', '30 7 * * *', $$select public.borrar_telefonos_antiguos()$$);

-- Limpieza inicial (una vez): aplica ahora las mismas reglas
select public.borrar_telefonos_antiguos();

-- El dimensionador ve siempre las ordenes listas que aun no se retiran,
-- y las que estan por preparar solo si su dia de corte es de los ultimos 7 dias (o futuro)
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
    o.avisado_en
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

-- ---------------- Comprobacion ----------------
-- Debe devolver: triggers = 2, programado = 1 y los tres conteos de telefonos en 0 (salvo clientes que aceptaron y esperan retiro)
select
  (select count(*) from pg_trigger where tgname in ('trg_logs_integridad', 'trg_evento_orden')) as triggers,
  (select count(*) from cron.job where jobname = 'borrar-telefonos-antiguos') as programado,
  (select count(*) from public.ordenes where telefono_cliente is not null) as ordenes_con_telefono,
  (select count(*) from public.ordenes where telefono_cliente is not null and avisos_whatsapp = false) as sin_consentimiento,
  (select count(*) from public.proyectos_dimensionado where cliente_telefono is not null) as proyectos_con_telefono;
