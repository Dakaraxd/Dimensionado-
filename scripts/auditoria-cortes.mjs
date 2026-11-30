// Auditoría del optimizador: revisa MILES de trabajos al azar con reglas estrictas y mide el aprovechamiento.
//  1. Geometría: dentro del tablero, sin superposiciones y con el espacio de la sierra (kerf) entre piezas vecinas.
//  2. Medidas: cada pieza colocada mide lo pedido (o girada 90°) y no se pierde ni se inventa ninguna.
//  3. Guillotina: cada tablero se puede cortar SOLO con cortes de lado a lado (sin cortes "en molinete" que se crucen).
//  4. Orden: etapas (cambios de dirección) por tablero.
//  5. Aprovechamiento: tableros usados frente al mínimo posible por área.
import { calcularDistribucion, piezaCircular, KERF } from '../src/lib/optimizador.js'
import { etapasDeCorte } from '../src/lib/etapas.js'

const W = 249, H = 182
const N = Number(process.argv[2] ?? 600)
let semilla = Number(process.argv[3] ?? 7)
const azar = () => { semilla = (semilla * 1664525 + 1013904223) % 4294967296; return semilla / 4294967296 }
const entre = (a, b) => a + Math.floor(azar() * (b - a + 1))

function trabajo() {
  const tipo = azar()
  const piezas = []
  const k = entre(1, 6)
  for (let i = 0; i < k; i++) {
    const cant = entre(1, tipo < 0.3 ? 12 : 6)
    if (azar() < 0.12) piezas.push(piezaCircular({ cantidad: Math.min(cant, 4), diametro: entre(40, 150) }))
    else if (tipo < 0.5) piezas.push({ cantidad: cant, largo: entre(30, 240), ancho: entre(10, 180) }) // medidas libres
    else piezas.push({ cantidad: cant, largo: [30, 40, 45, 50, 60, 70, 80, 90, 100, 120, 150, 180][entre(0, 11)], ancho: [10, 15, 20, 30, 40, 45, 50, 60, 70, 80][entre(0, 9)] }) // medidas "de mueble"
  }
  return piezas
}

function revisar(res, piezas, giro) {
  const fallas = []
  const todas = res.planchas.flatMap(p => p.cortes)
  const esperado = piezas.reduce((s, p) => s + p.cantidad, 0)
  if (res.noColocadas.length) fallas.push('piezas sin ubicar')
  if (todas.length !== esperado) fallas.push(`piezas: pedidas ${esperado}, colocadas ${todas.length}`)
  for (const p of res.planchas) {
    const c = p.cortes
    for (const a of c) {
      if (a.x < -1e-6 || a.y < -1e-6 || a.x + a.w > W + 1e-6 || a.y + a.h > H + 1e-6) fallas.push('pieza fuera del tablero')
      const sinGiro = Math.abs(a.w - a.largo) < 1e-6 && Math.abs(a.h - a.ancho) < 1e-6
      const girada = Math.abs(a.w - a.ancho) < 1e-6 && Math.abs(a.h - a.largo) < 1e-6
      if (!(sinGiro || (girada && giro))) fallas.push('medida distinta de la pedida')
    }
    for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
      const a = c[i], b = c[j]
      const gx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w))
      const gy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h))
      if (gx < -1e-6 && gy < -1e-6) fallas.push('piezas superpuestas')
      else if (Math.max(gx, gy) < KERF - 1e-6) fallas.push('sin espacio para la sierra entre piezas vecinas')
    }
    const e = etapasDeCorte(c, W, H)
    if (!e.valido) fallas.push('NO se puede cortar solo de lado a lado (corte en molinete)')
  }
  return fallas
}

const cuenta = {}
const resumen = { ordenado: { n: 0, tableros: 0, extra: 0, etapas4: 0, ms: 0 }, general: { n: 0, tableros: 0, etapas4: 0, ms: 0 } }
let sobreCota = 0, sobreGeneral = 0, trabajosOrdenados = 0, ejemplosMalos = []
const lb = (piezas) => Math.ceil(piezas.reduce((s, p) => s + p.cantidad * p.largo * p.ancho, 0) / (W * H) - 1e-9)

for (let t = 0; t < N; t++) {
  const piezas = trabajo()
  const giro = azar() < 0.8
  const resultados = {}
  for (const modo of ['ordenado', 'general']) {
    const t0 = performance.now()
    const res = calcularDistribucion(piezas, W, H, { permitirGiro: giro, ordenado: modo === 'ordenado' })
    const ms = performance.now() - t0
    resultados[modo] = res
    const r = resumen[modo]; r.n++; r.tableros += res.planchas.length; r.ms = Math.max(r.ms, ms)
    for (const f of revisar(res, piezas, giro)) { cuenta[`${modo}: ${f}`] = (cuenta[`${modo}: ${f}`] ?? 0) + 1; if (ejemplosMalos.length < 3) ejemplosMalos.push({ modo, f, giro, piezas }) }
    const masDe3 = res.planchas.some(p => etapasDeCorte(p.cortes, W, H).etapas > 3)
    if (masDe3) r.etapas4++
    if (modo === 'ordenado') { if (res.modo === 'ordenado') trabajosOrdenados++; if (res.ordenadoNoPosible) r.extra++ }
    if (modo === 'general' && res.planchas.length > lb(piezas)) sobreCota++
  }
  // Si el modo ordenado no pudo sin gastar plancha de más, su respaldo usa los mismos tableros que el general y no más etapas
  const o = resultados.ordenado, g = resultados.general
  if (o.modo === 'general') {
    const etapasMax = (r) => Math.max(...r.planchas.map(p => etapasDeCorte(p.cortes, W, H).etapas))
    if (o.planchas.length !== g.planchas.length) cuenta['respaldo: usa distinta cantidad de tableros que el general'] = (cuenta['respaldo: usa distinta cantidad de tableros que el general'] ?? 0) + 1
    if (etapasMax(o) > etapasMax(g)) cuenta['respaldo: necesita más etapas que el general común'] = (cuenta['respaldo: necesita más etapas que el general común'] ?? 0) + 1
  }
}
console.log(`Trabajos revisados: ${N}`)
console.log('Fallas encontradas:', Object.keys(cuenta).length ? cuenta : 'ninguna')
if (ejemplosMalos.length) console.log('Ejemplos:', JSON.stringify(ejemplosMalos[0]))
console.log(`Modo ordenado: ${trabajosOrdenados} de ${N} (${(trabajosOrdenados / N * 100).toFixed(1)} %) salieron realmente ordenados; el resto cayó al general (hubiera costado plancha extra: ${resumen.ordenado.extra})`)
console.log(`Tableros usados en total → ordenado: ${resumen.ordenado.tableros} · general: ${resumen.general.tableros}`)
console.log(`Tableros con más de 3 etapas → ordenado: ${resumen.ordenado.etapas4} trabajos · general: ${resumen.general.etapas4} trabajos`)
console.log(`Trabajos del modo general por encima del mínimo teórico (área): ${sobreCota} de ${N}`)
console.log(`Tiempo máximo por trabajo → ordenado: ${Math.round(resumen.ordenado.ms)} ms · general: ${Math.round(resumen.general.ms)} ms`)
const fallas = Object.values(cuenta).reduce((a, b) => a + b, 0)
console.log(fallas === 0 ? '\nRESULTADO: todo correcto' : '\nRESULTADO: HAY FALLAS')
process.exit(fallas === 0 && resumen.ordenado.ms < 3000 ? 0 : 1)
