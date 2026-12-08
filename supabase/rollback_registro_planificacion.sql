-- ROLLBACK de migracion_registro_planificacion.sql (los registros ya escritos en logs se conservan)
drop trigger if exists trg_evento_planificacion on public.planificacion_dias;
drop function if exists public.registrar_evento_planificacion();
