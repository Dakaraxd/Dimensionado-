-- ============================================================
-- REGISTRO DE ACTIVIDAD: quien asigna o quita dimensionadores en el tablero del mes
-- Ejecutar en el SQL Editor de Supabase. Se puede ejecutar mas de una vez.
-- Deshacer con: rollback_registro_planificacion.sql
-- ============================================================
-- Hasta ahora solo quedaba en la Auditoria (solo la ve el administrador). Ahora tambien aparece
-- en Actividad, escrito por la base de datos (no se puede falsificar desde el navegador).

create or replace function public.registrar_evento_planificacion()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_actor  uuid := auth.uid();
  v_nombre text;
  v_accion text;
  v_det    jsonb;
begin
  -- Sin sesion de usuario (procesos del servidor): no se registra
  if v_actor is null then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    v_accion := 'CREAR';
    v_det := jsonb_build_object('fecha', new.fecha, 'dimensionadores', new.dimensionadores);
  elsif tg_op = 'UPDATE' then
    if new.dimensionadores is not distinct from old.dimensionadores then
      return new;
    end if;
    v_accion := 'EDITAR';
    v_det := jsonb_build_object('fecha', new.fecha, 'dimensionadores', new.dimensionadores,
                                'dimensionadores_anterior', old.dimensionadores);
  else
    v_accion := 'ELIMINAR';
    v_det := jsonb_build_object('fecha', old.fecha, 'dimensionadores', old.dimensionadores);
  end if;

  -- El registro nunca debe impedir la operacion
  begin
    select nombre into v_nombre from public.profiles where id = v_actor;
    insert into public.logs (usuario_id, usuario_nombre, accion, entidad, detalle)
    values (v_actor, v_nombre, v_accion, 'planificacion', v_det);
  exception when others then
    raise warning 'registro de planificacion no escrito: %', sqlerrm;
  end;

  return coalesce(new, old);
end;
$$;

revoke execute on function public.registrar_evento_planificacion() from public, anon, authenticated;

drop trigger if exists trg_evento_planificacion on public.planificacion_dias;
create trigger trg_evento_planificacion
  after insert or update or delete on public.planificacion_dias
  for each row execute function public.registrar_evento_planificacion();

-- Comprobacion: debe devolver 1
select count(*) as trigger_creado from pg_trigger where tgname = 'trg_evento_planificacion';
