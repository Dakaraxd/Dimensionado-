-- ROLLBACK de migracion_proteger_administracion_2.sql: vuelve a la regla anterior (el administrador sí puede editarse a sí mismo)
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
    return new;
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
