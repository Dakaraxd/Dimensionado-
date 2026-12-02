-- ============================================================
-- FASE 26 — Perfil "dimensionador" y avisos por WhatsApp — Dimensionado App
-- Ejecutar completo en el SQL Editor del dashboard ANTES de publicar la fase 26.
-- Se puede ejecutar más de una vez sin problema.
-- ============================================================
-- Qué agrega:
--   1) Rol nuevo 'dimensionador': solo ve sus órdenes en espera y avisa al cliente.
--   2) ordenes: consentimiento del cliente para el aviso por WhatsApp y el registro
--      de cuándo quedó lista, quién la dejó lista, cuándo se avisó y cuándo se retiró.
--      NO cambia el estado de la orden (pendiente / aprobada / cancelada): el stock,
--      los reportes y la meta anual siguen funcionando igual.
--   3) Funciones para el dimensionador: ve solo lo necesario, con el RUT enmascarado
--      y SIN teléfono (el teléfono solo lo usa la función del servidor que envía el aviso).
--   4) Protección: ningún usuario puede marcar "lista/avisada/retirada" por la API directa;
--      eso solo lo hace la función del servidor o las funciones de esta migración.
--   5) Ley 21.719: el teléfono se guarda solo si el cliente aceptó el aviso, se usa solo
--      para ese aviso y se borra al marcar la orden como retirada.
-- No borra ni modifica datos existentes. Rollback: rollback_dimensionador.sql
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. ROL 'dimensionador' EN profiles (igual que se hizo con 'subgerente')
-- ────────────────────────────────────────────────────────────
do $$
declare
  c record;
  v_tipo text;
begin
  select t.typname into v_tipo
  from pg_attribute a
  join pg_type t on t.oid = a.atttypid
  where a.attrelid = 'public.profiles'::regclass and a.attname = 'rol' and t.typtype = 'e';
  if v_tipo is not null then
    execute format('alter type public.%I add value if not exists %L', v_tipo, 'dimensionador');
  end if;

  if v_tipo is null then
    for c in
      select conname from pg_constraint
      where conrelid = 'public.profiles'::regclass and contype = 'c'
        and pg_get_constraintdef(oid) ilike '%rol%' and pg_get_constraintdef(oid) ilike '%administrador%'
    loop
      execute format('alter table public.profiles drop constraint %I', c.conname);
    end loop;
    alter table public.profiles
      add constraint profiles_rol_check
      check (rol in ('administrador', 'vendedor', 'solo_lectura', 'subgerente', 'dimensionador'));
  end if;
end;
$$;


-- ────────────────────────────────────────────────────────────
-- 2. COLUMNAS NUEVAS EN ordenes
-- ────────────────────────────────────────────────────────────
alter table public.ordenes
  add column if not exists avisos_whatsapp    boolean not null default false,
  add column if not exists avisos_whatsapp_en timestamptz,
  add column if not exists lista_en           timestamptz,
  add column if not exists lista_por          uuid references public.profiles(id),
  add column if not exists avisado_en         timestamptz,
  add column if not exists retirada_en        timestamptz;

-- Si el cliente aceptó el aviso, tiene que haber un teléfono
alter table public.ordenes drop constraint if exists ordenes_aviso_requiere_telefono;
alter table public.ordenes
  add constraint ordenes_aviso_requiere_telefono
  check (not avisos_whatsapp or nullif(btrim(telefono_cliente), '') is not null);


-- ────────────────────────────────────────────────────────────
-- 3. PROTECCIÓN DE LOS CAMPOS DE AVISO
--    Solo el servidor (service_role) o las funciones de esta migración pueden
--    marcar lista / avisada / retirada. El consentimiento se registra al crear
--    la orden y después solo se puede RETIRAR (nunca activar a escondidas).
-- ────────────────────────────────────────────────────────────
create or replace function public.proteger_campos_aviso()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_permitido boolean := coalesce(auth.role(), '') = 'service_role'
                         or coalesce(current_setting('app.via_funcion_aviso', true), '') = 'si';
begin
  if tg_op = 'INSERT' then
    -- Al crear la orden solo se puede dejar registrado el consentimiento
    new.lista_en := null; new.lista_por := null; new.avisado_en := null; new.retirada_en := null;
    new.avisos_whatsapp_en := case when new.avisos_whatsapp then now() else null end;
    return new;
  end if;

  if v_permitido then
    return new;
  end if;

  if new.lista_en     is distinct from old.lista_en
     or new.lista_por   is distinct from old.lista_por
     or new.avisado_en  is distinct from old.avisado_en
     or new.retirada_en is distinct from old.retirada_en then
    raise exception 'La orden solo se marca como lista o retirada desde el perfil del dimensionador';
  end if;

  if new.avisos_whatsapp and not old.avisos_whatsapp then
    raise exception 'El consentimiento para avisar por WhatsApp solo se registra al crear la orden';
  end if;
  if new.avisos_whatsapp_en is distinct from old.avisos_whatsapp_en then
    raise exception 'La fecha del consentimiento no se puede modificar';
  end if;

  return new;
end;
$$;

revoke execute on function public.proteger_campos_aviso() from public, anon, authenticated;

drop trigger if exists trg_proteger_campos_aviso on public.ordenes;
create trigger trg_proteger_campos_aviso
  before insert or update on public.ordenes
  for each row execute function public.proteger_campos_aviso();


-- ────────────────────────────────────────────────────────────
-- 4. FUNCIONES PARA EL PERFIL DEL DIMENSIONADOR
--    Pueden usarlas el dimensionador y el administrador.
-- ────────────────────────────────────────────────────────────
create or replace function public.puede_ver_ordenes_dimensionador()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.rol::text in ('dimensionador', 'administrador')
      and p.activo is not false
  );
$$;

revoke execute on function public.puede_ver_ordenes_dimensionador() from public, anon;
grant execute on function public.puede_ver_ordenes_dimensionador() to authenticated;

-- Resumen del día: planchas vendidas hoy y órdenes con cortes esperando aviso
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
        and o.lista_en is null and o.retirada_en is null)::bigint,
    (select count(*) from public.ordenes o
      where o.lista_en is not null
        and (o.lista_en at time zone 'America/Santiago')::date = v_hoy)::bigint;
end;
$$;

revoke execute on function public.resumen_dimensionador() from public, anon;
grant execute on function public.resumen_dimensionador() to authenticated;

-- Órdenes con cortes que el dimensionador tiene que preparar (y las ya avisadas, hasta que se retiran).
-- Devuelve lo justo para verificar la hoja de corte: nombre, RUT enmascarado, plancha, cantidad y día.
-- NO devuelve el teléfono.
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
    and o.retirada_en is null
  order by (o.lista_en is not null), o.fecha_agendada, o.creado_en;
end;
$$;

revoke execute on function public.ordenes_dimensionador() from public, anon;
grant execute on function public.ordenes_dimensionador() to authenticated;

-- Marca la orden como retirada y BORRA el teléfono (se guardaba solo para el aviso).
-- La puede usar el dimensionador, el administrador o el vendedor.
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
    raise exception 'No tienes permiso para marcar órdenes como retiradas';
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
    raise exception 'La orden no existe, no está aprobada o ya fue retirada';
  end if;

  insert into public.logs (usuario_id, usuario_nombre, accion, entidad, detalle)
  values (auth.uid(), v_nombre, 'RETIRAR', 'orden', jsonb_build_object('orden_id', p_orden));
end;
$$;

revoke execute on function public.marcar_orden_retirada(uuid) from public, anon;
grant execute on function public.marcar_orden_retirada(uuid) to authenticated;


-- ────────────────────────────────────────────────────────────
-- 5. RETENCIÓN (Ley 21.719): borrar los teléfonos de aviso de órdenes que nadie marcó como retiradas (60 días)
--    Pensado para programarse con pg_cron, igual que la anonimización existente.
-- ────────────────────────────────────────────────────────────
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
   where avisos_whatsapp
     and creado_en < now() - interval '60 days';
end;
$$;

revoke execute on function public.borrar_telefonos_antiguos() from public, anon, authenticated;

-- Para programarla (requiere pg_cron, ya usado en la cancelación de pendientes):
--   select cron.schedule('borrar-telefonos-antiguos', '30 4 * * *',
--     $cron$select public.borrar_telefonos_antiguos()$cron$);


-- ────────────────────────────────────────────────────────────
-- 6. EL DIMENSIONADOR NO LEE DATOS PERSONALES POR LA API DIRECTA
--    Hoy "lectura autenticados" deja leer TODAS las columnas (teléfono y RUT completo) a cualquier
--    usuario con sesión. Para el dimensionador se cierra: solo usa las funciones de la sección 4,
--    que entregan lo justo (RUT enmascarado, sin teléfono). El resto de los roles queda igual.
-- ────────────────────────────────────────────────────────────
drop policy if exists "ordenes: lectura autenticados" on public.ordenes;
create policy "ordenes: lectura autenticados" on public.ordenes
  for select
  using (auth.role() = 'authenticated' and coalesce(mi_rol()::text, '') <> 'dimensionador');

drop policy if exists "proyectos: lectura autenticados" on public.proyectos_dimensionado;
create policy "proyectos: lectura autenticados" on public.proyectos_dimensionado
  for select
  using (auth.role() = 'authenticated' and coalesce(mi_rol()::text, '') <> 'dimensionador');

drop policy if exists "orden_servicios: lectura autenticados" on public.orden_servicios;
create policy "orden_servicios: lectura autenticados" on public.orden_servicios
  for select
  using (auth.role() = 'authenticated' and coalesce(mi_rol()::text, '') <> 'dimensionador');
