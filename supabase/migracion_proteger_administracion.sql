-- ============================================================
-- Un ADMINISTRADOR no puede editar, desactivar ni borrar a otros administradores ni a un subgerente
-- Ejecutar en el SQL Editor de Supabase. Se puede ejecutar mas de una vez.
-- Deshacer con: rollback_proteger_administracion.sql
-- ============================================================
-- Agrega un disparador (trigger) en profiles. No cambia datos ni otras politicas:
--   * Cuentas de administrador o subgerente solo las puede modificar o borrar un SUBGERENTE activo.
--   * Cada persona sigue pudiendo cambiar su propia fila (la proteccion de su propio rol/estado ya existe aparte).
--   * Las funciones del servidor (service role, sin usuario) no se ven afectadas: crear usuarios sigue igual.
--   * Crear cuentas y convertir a alguien en administrador/subgerente se rigen por las reglas que ya existian.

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

  if old.rol::text in ('administrador', 'subgerente') and old.id <> auth.uid() then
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

drop trigger if exists trg_proteger_administracion on public.profiles;
create trigger trg_proteger_administracion
  before update or delete on public.profiles
  for each row execute function public.proteger_cuentas_administracion();

-- Comprobacion: debe devolver 1
select count(*) as trigger_creado from pg_trigger where tgname = 'trg_proteger_administracion' and not tgisinternal;
