-- ============================================================
-- SEGURIDAD (parte 3): funcion de trigger sin acceso por la API
-- Ejecutar en el SQL Editor. Se puede ejecutar mas de una vez.
-- ============================================================
-- El linter de Supabase detecto que proteger_perfil_propio() (creada en migracion_seguridad_2.sql)
-- se podia llamar desde la API publica. Al ser una funcion de trigger no hace nada si se llama sola,
-- pero igual se le quita el permiso, como a las demas funciones de trigger.
revoke execute on function public.proteger_perfil_propio() from public, anon, authenticated;

-- Comprobacion: debe devolver 0 (nadie fuera del servidor puede ejecutarla)
select count(*) as roles_con_acceso
from information_schema.routine_privileges
where routine_schema = 'public' and routine_name = 'proteger_perfil_propio'
  and grantee in ('PUBLIC', 'anon', 'authenticated');
