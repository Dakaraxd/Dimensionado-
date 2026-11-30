// Pruebas del corte circular: el círculo sale de un cuadrado 2 cm más grande (mín. 40 → 42, máx. 150 → 152).
import { calcularDistribucion, ladoCuadrado, evaluarDiametro, piezaCircular, CIRCULO_MIN, CIRCULO_MAX } from '../src/lib/optimizador.js'
import { etapasDeCorte } from '../src/lib/etapas.js'

let ok = 0, mal = 0
const prueba = (n, c, e = '') => { if (c) { ok++; console.log('  ✓', n) } else { mal++; console.log('  ✗ FALLÓ:', n, e) } }
const W = 249, H = 182
const solapan = (a, b) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6
function validar(res, esperado) {
  const todas = res.planchas.flatMap(p => p.cortes)
  if (res.noColocadas.length) return 'hay piezas sin ubicar'
  if (todas.length !== esperado) return `se esperaban ${esperado} piezas y hay ${todas.length}`
  for (const p of res.planchas) {
    for (const c of p.cortes) if (c.x < -1e-6 || c.y < -1e-6 || c.x + c.w > W + 1e-6 || c.y + c.h > H + 1e-6) return 'una pieza se sale del tablero'
    for (let i = 0; i < p.cortes.length; i++) for (let j = i + 1; j < p.cortes.length; j++) if (solapan(p.cortes[i], p.cortes[j])) return 'dos piezas se superponen'
  }
  for (const c of todas) if (c.circular && (Math.abs(c.w - c.h) > 1e-6 || Math.abs(c.w - (c.diametro + 2)) > 1e-6)) return 'un círculo no está en un cuadrado 2 cm mayor'
  return ''
}

console.log('Reglas del círculo')
prueba('40 cm → cuadrado de 42', ladoCuadrado(40) === 42)
prueba('50 cm → cuadrado de 52', ladoCuadrado(50) === 52)
prueba('150 cm → cuadrado de 152', ladoCuadrado(150) === 152)
prueba('con decimales: 45,5 → 47,5', ladoCuadrado('45.5') === 47.5)
prueba('39,9 es inválido y 40 es válido', evaluarDiametro('39.9').invalido && !evaluarDiametro('40').invalido)
prueba('150 es válido y 150,1 es inválido', !evaluarDiametro('150').invalido && evaluarDiametro('150.1').invalido)
prueba('vacío o sin número no se juzga', !evaluarDiametro('').invalido && !evaluarDiametro('abc').invalido)
prueba('límites exportados', CIRCULO_MIN === 40 && CIRCULO_MAX === 150)
const pz = piezaCircular({ cantidad: 2, nombre: 'Mesa', diametro: '50' })
prueba('piezaCircular entrega un cuadrado marcado', pz.largo === 52 && pz.ancho === 52 && pz.circular === true && pz.diametro === 50 && pz.cantidad === 2 && pz.nombre === 'Mesa')

console.log('Distribución')
let r = calcularDistribucion([piezaCircular({ cantidad: 1, diametro: 50 })], W, H)
prueba('un círculo de 50 cm: 1 tablero, cuadrado de 52 marcado como círculo', r.planchas.length === 1 && r.planchas[0].cortes[0].w === 52 && r.planchas[0].cortes[0].circular === true && r.planchas[0].cortes[0].diametro === 50, JSON.stringify(r.planchas[0]?.cortes[0]))
r = calcularDistribucion([piezaCircular({ cantidad: 1, diametro: 150 })], W, H)
prueba('el máximo (150 cm → 152) cabe en el tablero', r.planchas.length === 1 && validar(r, 1) === '', validar(r, 1))
r = calcularDistribucion([piezaCircular({ cantidad: 2, diametro: 150 })], W, H)
prueba('dos círculos de 150 cm necesitan 2 tableros', r.planchas.length === 2 && validar(r, 2) === '')
r = calcularDistribucion([piezaCircular({ cantidad: 6, diametro: 40 })], W, H)
prueba('seis círculos de 40 cm (cuadrados de 42) caben juntos', validar(r, 6) === '' && r.planchas.length === 1, r.planchas.length)
const mezcla = [{ cantidad: 2, largo: 130, ancho: 70, nombre: 'Puerta' }, piezaCircular({ cantidad: 3, diametro: 60, nombre: 'Mesa' }), { cantidad: 8, largo: 40, ancho: 20 }, piezaCircular({ cantidad: 1, diametro: 100 })]
for (const [nombre, op] of [['ordenado', { ordenado: true }], ['general', { ordenado: false }], ['sin girar', { permitirGiro: false }]]) {
  r = calcularDistribucion(mezcla, W, H, op)
  prueba(`mezcla de rectángulos y círculos (${nombre}): válida, sin superposiciones`, validar(r, 14) === '', validar(r, 14))
  prueba(`mezcla (${nombre}): conserva el nombre y el diámetro`, r.planchas.flatMap(p => p.cortes).filter(c => c.circular).length === 4 && r.planchas.flatMap(p => p.cortes).some(c => c.nombre === 'Mesa' && c.diametro === 60))
}
r = calcularDistribucion(mezcla, W, H, { ordenado: true })
prueba('el modo ordenado con círculos no pasa de 3 etapas', r.modo !== 'ordenado' || r.planchas.every(p => { const e = etapasDeCorte(p.cortes, W, H); return e.valido && e.etapas <= 3 }))

console.log('400 trabajos al azar')
let semilla = 20261130
const azar = () => { semilla = (semilla * 1664525 + 1013904223) % 4294967296; return semilla / 4294967296 }
let invalidos = 0, ordenados = 0, mayor3 = 0, maxMs = 0
for (let t = 0; t < 400; t++) {
  const piezas = []; let n = 0
  const k = 1 + Math.floor(azar() * 4)
  for (let i = 0; i < k; i++) {
    const cant = 1 + Math.floor(azar() * 4)
    if (azar() < 0.5) piezas.push(piezaCircular({ cantidad: cant, diametro: CIRCULO_MIN + Math.floor(azar() * (CIRCULO_MAX - CIRCULO_MIN + 1)) }))
    else piezas.push({ cantidad: cant, largo: 30 + Math.floor(azar() * 120), ancho: 10 + Math.floor(azar() * 90) })
    n += cant
  }
  const t0 = performance.now(); const res = calcularDistribucion(piezas, W, H); maxMs = Math.max(maxMs, performance.now() - t0)
  if (validar(res, n)) invalidos++
  if (res.modo === 'ordenado') { ordenados++; if (!res.planchas.every(p => etapasDeCorte(p.cortes, W, H).etapas <= 3)) mayor3++ }
}
prueba('los 400 trabajos dan distribuciones válidas', invalidos === 0, invalidos + ' inválidos')
prueba('todo tablero ordenado se corta en 3 etapas o menos', mayor3 === 0, mayor3)
prueba('tiempo máximo bajo 3 s (' + Math.round(maxMs) + ' ms)', maxMs < 3000)
console.log(`   · ${ordenados} de 400 se resolvieron en modo ordenado`)

console.log(`\nResultado: ${ok} correctas, ${mal} fallidas`)
process.exit(mal ? 1 : 0)
