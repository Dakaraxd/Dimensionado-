-- ROLLBACK de la fase 26 (perfil dimensionador y avisos por WhatsApp).
-- Antes de ejecutarlo: cambia a otro rol a los usuarios 'dimensionador' (si no, quedan sin rol válido).
-- El valor 'dimensionador' del rol (enum) no se puede quitar de forma segura: queda sin uso, no estorba.

drop trigger if exists trg_proteger_campos_aviso on public.ordenes;
drop function if exists public.proteger_campos_aviso();
drop function if exists public.borrar_telefonos_antiguos();
drop function if exists public.marcar_orden_retirada(uuid);
drop function if exists public.ordenes_dimensionador();
drop function if exists public.resumen_dimensionador();
drop function if exists public.puede_ver_ordenes_dimensionador();

alter table public.ordenes drop constraint if exists ordenes_aviso_requiere_telefono;
alter table public.ordenes
  drop column if exists avisos_whatsapp,
  drop column if exists avisos_whatsapp_en,
  drop column if exists lista_en,
  drop column if exists lista_por,
  drop column if exists avisado_en,
  drop column if exists retirada_en;

-- Vuelve a dejar la lectura como estaba (cualquier usuario con sesión)
drop policy if exists "ordenes: lectura autenticados" on public.ordenes;
create policy "ordenes: lectura autenticados" on public.ordenes for select using (auth.role() = 'authenticated');
drop policy if exists "proyectos: lectura autenticados" on public.proyectos_dimensionado;
create policy "proyectos: lectura autenticados" on public.proyectos_dimensionado for select using (auth.role() = 'authenticated');
drop policy if exists "orden_servicios: lectura autenticados" on public.orden_servicios;
create policy "orden_servicios: lectura autenticados" on public.orden_servicios for select using (auth.role() = 'authenticated');
