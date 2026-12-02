import { assert, assertEquals } from 'jsr:@std/assert@1'
import { manejar, primerNombre, telefonoParaWhatsapp, type Enviar } from './avisar-orden/handler.ts'

const DIM = '11111111-1111-1111-1111-111111111111'
const VEN = '22222222-2222-2222-2222-222222222222'
const OFF = '33333333-3333-3333-3333-333333333333'
const O1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'

type Fila = Record<string, unknown>

// Base simulada en memoria con la forma mínima de la API de Supabase que usa la función
function crearAdmin(orden: Partial<Fila> = {}) {
  const tablas: Record<string, Fila[]> = {
    profiles: [
      { id: DIM, nombre: 'Dani', rol: 'dimensionador', activo: true },
      { id: VEN, nombre: 'Vera', rol: 'vendedor', activo: true },
      { id: OFF, nombre: 'Off', rol: 'dimensionador', activo: false },
    ],
    ordenes: [{
      id: O1, estado: 'aprobada', fecha_agendada: '2026-12-03', retirada_en: null, lista_en: null, avisado_en: null,
      avisos_whatsapp: true, telefono_cliente: '+56933632571', cliente_nombre: 'Camila Rojas', ...orden,
    }],
    logs: [],
  }
  function constructor(tabla: string) {
    let filas = [...tablas[tabla]]
    let op: 'select' | 'update' | 'insert' = 'select'
    let cambios: Fila = {}
    const b = {
      select() { return b },
      eq(c: string, v: unknown) { filas = filas.filter(f => f[c] === v); return b },
      is(c: string, v: unknown) { filas = filas.filter(f => f[c] === v); return b },
      update(c: Fila) { op = 'update'; cambios = c; return b },
      insert(c: Fila) { tablas[tabla].push(c); return Promise.resolve({ data: null, error: null }) },
      maybeSingle() { return Promise.resolve({ data: filas[0] ?? null, error: null }) },
      then(ok: (v: unknown) => unknown, fail?: (e: unknown) => unknown) {
        if (op === 'update') filas.forEach(f => Object.assign(f, cambios))
        return Promise.resolve({ data: filas.map(f => ({ id: f.id })), error: null }).then(ok, fail)
      },
    }
    return b
  }
  return { tablas, admin: { from: constructor } }
}

const pedido = (cuerpo: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(cuerpo) })
const okEnvio: Enviar = () => Promise.resolve({ ok: true })
const falla: Enviar = () => Promise.resolve({ ok: false, error: 'fuera de la lista', codigo: 131030 })

Deno.test('teléfono para WhatsApp: acepta celulares chilenos y rechaza lo demás', () => {
  assertEquals(telefonoParaWhatsapp('+56 9 3363 2571'), '56933632571')
  assertEquals(telefonoParaWhatsapp('933632571'), '56933632571')
  assertEquals(telefonoParaWhatsapp('56933632571'), '56933632571')
  assertEquals(telefonoParaWhatsapp('+1 555 192 6535'), null)
  assertEquals(telefonoParaWhatsapp('12345'), null)
  assertEquals(telefonoParaWhatsapp(null), null)
})

Deno.test('primer nombre: limpio y con respaldo', () => {
  assertEquals(primerNombre('Camila Rojas'), 'Camila')
  assertEquals(primerNombre('  Ana\nMaría '), 'Ana')
  assertEquals(primerNombre(''), 'cliente')
  assertEquals(primerNombre(null), 'cliente')
  assertEquals(primerNombre('X'.repeat(80)).length, 30)
})

Deno.test('aviso con consentimiento: deja la orden lista, envía el WhatsApp y registra', async () => {
  const { admin, tablas } = crearAdmin()
  let enviado: { telefono: string; nombre: string } | null = null
  const ahora = new Date('2026-12-03T15:00:00Z')
  const r = await manejar(pedido({ orden_id: O1 }), admin, DIM, (a) => { enviado = a; return Promise.resolve({ ok: true }) }, ahora)
  assertEquals(r.status, 200)
  assertEquals(await r.json(), { ok: true, avisado: true })
  assertEquals(enviado, { telefono: '56933632571', nombre: 'Camila' })
  assertEquals(tablas.ordenes[0].lista_en, ahora.toISOString())
  assertEquals(tablas.ordenes[0].lista_por, DIM)
  assertEquals(tablas.ordenes[0].avisado_en, ahora.toISOString())
  assertEquals(tablas.logs[0].accion, 'AVISAR')
  assert(!JSON.stringify(tablas.logs).includes('933632571'), 'el log no debe guardar el teléfono')
})

Deno.test('sin consentimiento: queda lista y NO se envía nada', async () => {
  const { admin, tablas } = crearAdmin({ avisos_whatsapp: false, telefono_cliente: null })
  let llamadas = 0
  const r = await manejar(pedido({ orden_id: O1 }), admin, DIM, () => { llamadas++; return Promise.resolve({ ok: true }) })
  assertEquals(await r.json(), { ok: true, avisado: false })
  assertEquals(llamadas, 0)
  assert(tablas.ordenes[0].lista_en)
  assertEquals(tablas.ordenes[0].avisado_en, null)
})

Deno.test('si el envío falla: la orden queda lista, sin avisada, y se puede reintentar', async () => {
  const { admin, tablas } = crearAdmin()
  const r = await manejar(pedido({ orden_id: O1 }), admin, DIM, falla)
  assertEquals(r.status, 502)
  assert(tablas.ordenes[0].lista_en)
  assertEquals(tablas.ordenes[0].avisado_en, null)
  assertEquals(tablas.logs[0].accion, 'AVISO_FALLIDO')
  const r2 = await manejar(pedido({ orden_id: O1 }), admin, DIM, okEnvio)
  assertEquals(r2.status, 200)
  assert(tablas.ordenes[0].avisado_en)
})

Deno.test('no se avisa dos veces ni a órdenes retiradas, anuladas o sin cortes', async () => {
  for (const [parte, esperado] of [
    [{ avisado_en: '2026-12-03T10:00:00Z', lista_en: '2026-12-03T10:00:00Z' }, 409],
    [{ retirada_en: '2026-12-03T10:00:00Z' }, 409],
    [{ estado: 'cancelada' }, 409],
    [{ fecha_agendada: null }, 409],
  ] as [Fila, number][]) {
    const { admin } = crearAdmin(parte)
    const r = await manejar(pedido({ orden_id: O1 }), admin, DIM, okEnvio)
    assertEquals(r.status, esperado, JSON.stringify(parte))
  }
})

Deno.test('permisos: solo dimensionador o administrador activos', async () => {
  const { admin } = crearAdmin()
  assertEquals((await manejar(pedido({ orden_id: O1 }), admin, VEN, okEnvio)).status, 403)
  assertEquals((await manejar(pedido({ orden_id: O1 }), admin, OFF, okEnvio)).status, 403)
  assertEquals((await manejar(pedido({ orden_id: O1 }), admin, '99999999-9999-9999-9999-999999999999', okEnvio)).status, 403)
})

Deno.test('entradas inválidas', async () => {
  const { admin } = crearAdmin()
  assertEquals((await manejar(pedido({}), admin, DIM, okEnvio)).status, 400)
  assertEquals((await manejar(pedido({ orden_id: 'no-es-uuid' }), admin, DIM, okEnvio)).status, 400)
  assertEquals((await manejar(pedido({ orden_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' }), admin, DIM, okEnvio)).status, 404)
})

Deno.test('teléfono guardado inválido: queda lista y avisa del problema, sin llamar a WhatsApp', async () => {
  const { admin, tablas } = crearAdmin({ telefono_cliente: '12345' })
  let llamadas = 0
  const r = await manejar(pedido({ orden_id: O1 }), admin, DIM, () => { llamadas++; return Promise.resolve({ ok: true }) })
  assertEquals(r.status, 422)
  assertEquals(llamadas, 0)
  assert(tablas.ordenes[0].lista_en)
})
