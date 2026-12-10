-- ============================================================
-- Un ADMINISTRADOR tampoco puede editarse a si mismo (ademas de no tocar a otros administradores ni al subgerente)
-- Ejecutar en el SQL Editor DESPUES de migracion_proteger_administracion.sql. Se puede ejecutar mas de una vez.
-- Deshacer con: rollback_proteger_administracion_2.sql (vuelve a la version anterior)
-- ============================================================
-- Solo reemplaza la funcion del disparador: ahora las cuentas de administrador y de subgerente
-- (incluida la propia) solo las modifica o borra un SUBGERENTE activo.

create or replace function public.proteger_cuentas_administracion()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_es_sub boolean;
begin
  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;   -- funciones del servidor
  end if;

  if old.rol::text in ('administrador', 'subgerente') then
    select exists (select 1 from public.profiles p where p.id = auth.uid() and p.rol::text = 'subgerente' and p.activo is not false)
      into v_es_sub;
    if not v_es_sub then
      raise exception 'Las cuentas de administrador y de subgerente solo las puede gestionar un subgerente';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke execute on function public.proteger_cuentas_administracion() from public, anon, authenticated;

-- Comprobacion: debe devolver 1
select count(*) as trigger_creado from pg_trigger where tgname = 'trg_proteger_administracion' and not tgisinternal;
