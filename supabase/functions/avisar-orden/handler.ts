import { json } from '../_shared/http.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// deno-lint-ignore no-explicit-any
export type Admin = any

export type ResultadoEnvio = { ok: true } | { ok: false; error: string; codigo?: number }
export type Enviar = (aviso: { telefono: string; nombre: string }) => Promise<ResultadoEnvio>

// Celular chileno en el formato de la API de WhatsApp (sin "+"): 569XXXXXXXX. null si no es válido.
export function telefonoParaWhatsapp(texto: unknown): string | null {
  let d = String(texto ?? '').replace(/\D/g, '')
  if (d.startsWith('56')) d = d.slice(2)
  return /^9\d{8}$/.test(d) ? `56${d}` : null
}

// Solo el primer nombre, sin saltos de línea ni caracteres raros (la plantilla de Meta no los admite)
export function primerNombre(nombre: unknown): string {
  const limpio = String(nombre ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().split(/\s+/)[0] ?? ''
  return limpio.slice(0, 30) || 'cliente'
}

async function registrar(admin: Admin, usuarioId: string, nombre: string, accion: string, detalle: Record<string, unknown>) {
  await admin.from('logs').insert({ usuario_id: usuarioId, usuario_nombre: nombre, accion, entidad: 'orden', detalle })
}

// Requiere sesión iniciada: `usuarioId` viene de un JWT ya verificado.
// El dimensionador (o el administrador) deja lista una orden con cortes y, si el cliente aceptó el aviso,
// se le envía el WhatsApp con la plantilla. El teléfono nunca sale del servidor.
export async function manejar(req: Request, admin: Admin, usuarioId: string, enviar: Enviar, ahora = new Date()): Promise<Response> {
  try {
    const { orden_id } = await req.json()
    if (typeof orden_id !== 'string' || !UUID.test(orden_id)) return json({ error: 'Orden no válida.' }, 400)

    const { data: yo } = await admin.from('profiles').select('rol, nombre, activo').eq('id', usuarioId).maybeSingle()
    if (!yo || yo.activo === false) return json({ error: 'Tu cuenta no está activa.' }, 403)
    if (yo.rol !== 'dimensionador' && yo.rol !== 'administrador') return json({ error: 'Solo el dimensionador puede avisar a los clientes.' }, 403)

    const { data: orden } = await admin.from('ordenes')
      .select('id, estado, fecha_agendada, retirada_en, lista_en, avisado_en, avisos_whatsapp, telefono_cliente, cliente_nombre')
      .eq('id', orden_id).maybeSingle()
    if (!orden) return json({ error: 'La orden no existe.' }, 404)
    if (orden.estado !== 'aprobada' || !orden.fecha_agendada) return json({ error: 'Solo se avisa en órdenes aprobadas con cortes.' }, 409)
    if (orden.retirada_en) return json({ error: 'Esta orden ya fue retirada.' }, 409)
    if (orden.avisado_en) return json({ error: 'A este cliente ya se le avisó.' }, 409)

    // 1) Dejar la orden lista (solo una vez: si dos personas presionan a la vez, gana una)
    if (!orden.lista_en) {
      const { data: marcadas } = await admin.from('ordenes')
        .update({ lista_en: ahora.toISOString(), lista_por: usuarioId })
        .eq('id', orden_id).is('lista_en', null).select('id')
      if (!marcadas?.length) return json({ error: 'Otra persona ya marcó esta orden. Actualiza la pantalla.' }, 409)
    }

    // 2) Sin consentimiento: queda lista, no se envía nada
    if (!orden.avisos_whatsapp) {
      await registrar(admin, usuarioId, yo.nombre, 'LISTA', { orden_id, aviso: false })
      return json({ ok: true, avisado: false })
    }

    // 3) Con consentimiento: se envía la plantilla
    const telefono = telefonoParaWhatsapp(orden.telefono_cliente)
    if (!telefono) {
      await registrar(admin, usuarioId, yo.nombre, 'AVISO_FALLIDO', { orden_id, motivo: 'telefono_invalido' })
      return json({ error: 'El teléfono guardado no es válido. La orden quedó lista, pero avisa al cliente por otro medio.', codigo: 'telefono' }, 422)
    }

    const envio = await enviar({ telefono, nombre: primerNombre(orden.cliente_nombre) })
    if (!envio.ok) {
      await registrar(admin, usuarioId, yo.nombre, 'AVISO_FALLIDO', { orden_id, motivo: String(envio.error).slice(0, 160), codigo_meta: envio.codigo ?? null })
      return json({ error: 'No se pudo enviar el WhatsApp. La orden quedó lista: intenta avisar de nuevo.', codigo: 'envio' }, 502)
    }

    await admin.from('ordenes').update({ avisado_en: ahora.toISOString() }).eq('id', orden_id).is('avisado_en', null)
    await registrar(admin, usuarioId, yo.nombre, 'AVISAR', { orden_id, aviso: true })
    return json({ ok: true, avisado: true })
  } catch (e) {
    console.error('avisar-orden:', e instanceof Error ? e.message : e)
    return json({ error: 'Error interno. Intenta de nuevo.' }, 500)
  }
}
