// Pruebas del plan de corte numerado. Para miles de trabajos al azar y TODOS sus tableros comprueba:
//  1. Numeración 1..n, etapas que solo suben, medidas positivas y líneas dentro del tablero.
//  2. Ninguna línea de corte atraviesa una pieza.
//  3. Ningún corte horizontal cruza a uno vertical (solo se encuentran en "T").
//  4. Cada par de piezas queda separado por algún corte que abarca a las dos.
//  5. SIMULACIÓN: se corta el tablero paso a paso, con el espacio de la sierra, siguiendo el plan en orden;
//     cada corte debe hacerse sobre un pedazo que existe en ese momento, y al final cada pieza debe ser
//     exactamente uno de los pedazos que quedan.
import { calcularDistribucion, piezaCircular, KERF } from '../src/lib/optimizador.js'
import { planDeCorte, describirPaso } from '../src/lib/etapas.js'

const W = 249, H = 182
const N = Number(process.argv[2] ?? 500)
let semilla = Number(process.argv[3] ?? 3)
const azar = () => { semilla = (semilla * 1664525 + 1013904223) % 4294967296; return semilla / 4294967296 }
const entre = (a, b) => a + Math.floor(azar() * (b - a + 1))
const EPS = 1e-6, TOL = 0.05

function trabajo() {
  const tipo = azar(); const piezas = []
  for (let i = 0, k = entre(1, 6); i < k; i++) {
    const cant = entre(1, tipo < 0.3 ? 12 : 6)
    if (azar() < 0.12) piezas.push(piezaCircular({ cantidad: Math.min(cant, 4), diametro: entre(40, 150) }))
    else if (tipo < 0.5) piezas.push({ cantidad: cant, largo: entre(30, 240), ancho: entre(10, 180) })
    else piezas.push({ cantidad: cant, largo: [30, 40, 45, 50, 60, 70, 80, 90, 100, 120, 150, 180][entre(0, 11)], ancho: [10, 15, 20, 30, 40, 45, 50, 60, 70, 80][entre(0, 9)] })
  }
  return piezas
}

function revisarTablero(cortes) {
  const f = []
  const plan = planDeCorte(cortes, W, H)
  if (!plan.valido) return ['el tablero no tiene plan de corte válido']
  const pasos = plan.pasos
  // 1. numeración y valores
  pasos.forEach((p, i) => {
    if (p.n !== i + 1) f.push('numeración salteada')
    if (i > 0 && p.etapa < pasos[i - 1].etapa) f.push('las etapas no van en orden')
    if (!(p.medida > 0)) f.push('medida no positiva')
    if (p.dir === 'H' ? (p.sobre.w <= 0 || p.medida > p.sobre.h + TOL) : (p.sobre.h <= 0 || p.medida > p.sobre.w + TOL)) f.push('medida mayor que el pedazo que se corta')
    const l = p.linea
    if (l.x1 < -EPS || l.y1 < -EPS || l.x2 > W + EPS || l.y2 > H + EPS) f.push('línea fuera del tablero')
    if (!describirPaso(p).medida) f.push('sin texto')
  })
  // 2. ninguna línea atraviesa una pieza
  for (const p of pasos) for (const c of cortes) {
    if (p.dir === 'V') { if (c.x + EPS < p.linea.x1 && p.linea.x1 < c.x + c.w - EPS && c.y + EPS < p.linea.y2 && p.linea.y1 < c.y + c.h - EPS) f.push('una línea atraviesa una pieza') }
    else if (c.y + EPS < p.linea.y1 && p.linea.y1 < c.y + c.h - EPS && c.x + EPS < p.linea.x2 && p.linea.x1 < c.x + c.w - EPS) f.push('una línea atraviesa una pieza')
  }
  // 3. ningún corte horizontal cruza uno vertical
  for (const v of pasos.filter(p => p.dir === 'V')) for (const h of pasos.filter(p => p.dir === 'H')) {
    if (h.linea.x1 + EPS < v.linea.x1 && v.linea.x1 < h.linea.x2 - EPS && v.linea.y1 + EPS < h.linea.y1 && h.linea.y1 < v.linea.y2 - EPS) f.push('dos cortes se cruzan')
  }
  // 4. cada par de piezas queda separado por un corte que abarca a las dos
  for (let i = 0; i < cortes.length; i++) for (let j = i + 1; j < cortes.length; j++) {
    const a = cortes[i], b = cortes[j]
    const ok = pasos.some(p => {
      if (p.dir === 'V') {
        const sep = (a.x + a.w <= p.linea.x1 + EPS && p.linea.x1 <= b.x + EPS) || (b.x + b.w <= p.linea.x1 + EPS && p.linea.x1 <= a.x + EPS)
        return sep && p.linea.y1 <= Math.min(a.y, b.y) + EPS && p.linea.y2 >= Math.max(a.y + a.h, b.y + b.h) - EPS
      }
      const sep = (a.y + a.h <= p.linea.y1 + EPS && p.linea.y1 <= b.y + EPS) || (b.y + b.h <= p.linea.y1 + EPS && p.linea.y1 <= a.y + EPS)
      return sep && p.linea.x1 <= Math.min(a.x, b.x) + EPS && p.linea.x2 >= Math.max(a.x + a.w, b.x + b.w) - EPS
    })
    if (!ok) f.push('dos piezas no quedan separadas por ningún corte')
  }
  // 5. simulación del corte, en el orden del plan
  let pedazos = [{ ox: 0, oy: 0, ex: W, ey: H }]
  const cerca = (a, b, t = TOL) => Math.abs(a - b) <= t
  for (const p of pasos) {
    const i = pedazos.findIndex(r => cerca(r.ox, p.origen.x) && cerca(r.oy, p.origen.y) && cerca(r.ex - r.ox, p.sobre.w) && cerca(r.ey - r.oy, p.sobre.h))
    if (i < 0) { f.push(`el corte ${p.n} se hace sobre un pedazo que no existe en ese momento`); return f }
    const r = pedazos.splice(i, 1)[0]
    const sigueA = p.tipo !== 'sobrante-inicial' // la parte del lado de referencia es la que queda (separa y sobrante-final)
    const sigueB = p.tipo !== 'sobrante-final' // la otra parte también queda (separa y sobrante-inicial)
    if (p.dir === 'H') {
      if (sigueA) pedazos.push({ ...r, ey: p.fin })
      if (sigueB) pedazos.push({ ...r, oy: p.inicio })
    } else {
      if (sigueA) pedazos.push({ ...r, ex: p.fin })
      if (sigueB) pedazos.push({ ...r, ox: p.inicio })
    }
  }
  const usados = new Set()
  for (const c of cortes) {
    const i = pedazos.findIndex((r, k) => !usados.has(k) && cerca(r.ox, c.x) && cerca(r.oy, c.y) && cerca(r.ex, c.x + c.w) && cerca(r.ey, c.y + c.h))
    if (i < 0) { f.push('siguiendo el plan, una pieza no queda con su medida exacta'); break }
    usados.add(i)
  }
  return f
}

let ok = 0, mal = 0
const prueba = (n, c, e = '') => { if (c) { ok++; console.log('  ✓', n) } else { mal++; console.log('  ✗ FALLÓ:', n, e) } }
const cuenta = {}
let tableros = 0, cortesTotales = 0, ejemplo = null
for (let t = 0; t < N; t++) {
  const piezas = trabajo(); const giro = azar() < 0.8
  for (const ordenado of [true, false]) {
    const res = calcularDistribucion(piezas, W, H, { permitirGiro: giro, ordenado })
    for (const p of res.planchas) {
      tableros++
      const fallas = revisarTablero(p.cortes)
      cortesTotales += planDeCorte(p.cortes, W, H).pasos?.length ?? 0
      for (const x of fallas) { cuenta[x] = (cuenta[x] ?? 0) + 1; if (!ejemplo) ejemplo = { x, cortes: p.cortes.map(c => ({ x: c.x, y: c.y, w: c.w, h: c.h })) } }
    }
  }
}
console.log(`Tableros revisados: ${tableros} (${cortesTotales} cortes en total)`)
prueba('el plan es correcto en todos los tableros (líneas, cruces, separación y simulación del corte)', Object.keys(cuenta).length === 0, JSON.stringify(cuenta) + (ejemplo ? ' ejemplo: ' + JSON.stringify(ejemplo) : ''))

// Caso del cliente: 2 piezas de 130x70 y 17 de 40x20 → plan legible
const cliente = [{ cantidad: 2, largo: 130, ancho: 70 }, { cantidad: 17, largo: 40, ancho: 20 }]
const r = calcularDistribucion(cliente, W, H)
const plan = planDeCorte(r.planchas[0].cortes, W, H)
console.log('\nPlan de corte del caso del cliente:')
for (const p of plan.pasos) { const d = describirPaso(p); console.log(`  ${p.n}. Etapa ${p.etapa} · ${d.corte}: ${d.medida} (sobre ${d.sobre})${d.nota ? ' · ' + d.nota : ''}`) }
prueba('el caso del cliente tiene plan y respeta las 3 etapas', plan.valido && plan.etapas <= 3 && plan.pasos.length > 5)

// Ejemplo trivial: una pieza sola
const sola = planDeCorte([{ x: 0, y: 0, w: 100, h: 50 }], W, H)
prueba('una sola pieza en la esquina: 2 cortes de sobrante', sola.valido && sola.pasos.length === 2 && sola.pasos.every(p => p.tipo === 'sobrante-final'))
prueba('el tablero vacío no tiene cortes', planDeCorte([], W, H).pasos.length === 0)

// Cortes mínimos: 3 piezas de 20x40 y 2 de 10x30 son una columna angosta. Antes el plan hacía 5 cortes horizontales de lado
// a lado (10 cortes en total); ahora se corta primero UNA franja vertical y se sigue sobre ella (menos cortes y mucho menos sierra)
const columna = calcularDistribucion([{ cantidad: 3, largo: 40, ancho: 20 }, { cantidad: 2, largo: 30, ancho: 10 }], W, H)
const planCol = planDeCorte(columna.planchas[0].cortes, W, H)
prueba('una columna angosta de piezas empieza con un solo corte vertical', planCol.valido && planCol.pasos[0].dir === 'V' && planCol.pasos[0].etapa === 1)
prueba('esa columna se corta con 8 cortes o menos (antes 10) y 3 etapas como máximo', planCol.pasos.length <= 8 && planCol.etapas <= 3)

console.log(`\nResultado: ${ok} correctas, ${mal} fallidas`)
process.exit(mal ? 1 : 0)
