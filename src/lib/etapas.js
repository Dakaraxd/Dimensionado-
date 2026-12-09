// Etapas de corte de un tablero: cuántas veces hay que cambiar de dirección (girar el material en la
// seccionadora) para sacar todas las piezas.
//   Etapa 1 = cortes paralelos de lado a lado del tablero; etapa 2 = cortes cruzados sobre cada tira;
//   etapa 3 = cortes paralelos a los de la primera sobre cada columna; y así.
// También cuentan los cortes que separan un sobrante (merma) de una pieza.
// Sirve igual para distribuciones antiguas ya guardadas: solo mira dónde quedó cada pieza.
//
// Además entrega el PLAN DE CORTE: cada corte en el orden en que se hace, con su medida y la línea exacta
// que se dibuja en el plano. Cada corte atraviesa por completo el pedazo que divide, por eso nunca cruza una pieza
// ni a otro corte (solo se encuentran en "T", cuando un corte termina en otro ya hecho).

import { KERF } from './constantesCorte.js'

const TOL = 1e-6
// Un sobrante de más de 0,2 mm pegado a una pieza hay que recortarlo (aunque sea más delgado que la sierra)
const RESTO_MIN = 0.02
const redondear = (n) => Math.round(n * 100) / 100

// Datos de un corte para el plan. `real` es el pedazo que se está cortando, ya sin el espacio de la sierra de los cortes
// anteriores: { ox, oy } = esquina superior izquierda, { ex, ey } = esquina inferior derecha.
//   separa           → deja la parte cercana al borde de referencia y el resto sigue
//   sobrante-final   → deja la parte cercana y lo que queda al otro lado es sobrante
//   sobrante-inicial → lo que queda del lado del borde de referencia es sobrante; se mide desde el borde opuesto
// `fin` es donde termina la parte cercana y `inicio` donde empieza la del otro lado (entre las dos pasa la sierra).
function infoCorte(dir, fin, inicio, tipo, real) {
  const horiz = dir === 'H'
  const inicial = tipo === 'sobrante-inicial'
  // separa y sobrante-final: se mide la parte cercana al borde de referencia; sobrante-inicial: la parte que se conserva, desde el borde opuesto
  const medida = inicial ? (horiz ? real.ey : real.ex) - inicio : fin - (horiz ? real.oy : real.ox)
  const desde = horiz ? (inicial ? 'abajo' : 'arriba') : (inicial ? 'derecha' : 'izquierda')
  const c = (fin + inicio) / 2 // el centro del espacio que deja la sierra
  const linea = horiz
    ? { x1: real.ox, x2: real.ex, y1: c, y2: c }
    : { y1: real.oy, y2: real.ey, x1: c, x2: c }
  return {
    tipo, fin, inicio, medida: redondear(medida), desde, linea,
    sobre: { w: redondear(real.ex - real.ox), h: redondear(real.ey - real.oy) },
    origen: { x: real.ox, y: real.oy },
  }
}

function analizar(cortes, W, H, preferida, conPasos = false) {
  const rs = cortes.map(c => ({ x1: c.x, y1: c.y, x2: c.x + c.w, y2: c.y + c.h }))
  const porEtapa = []
  const pasos = [] // en el orden del recorrido: cada corte va antes que los de las dos mitades que deja
  let total = 0
  let cruzanTodo = 0

  function cortar(etapa, caja, dir, info) {
    total++
    porEtapa[etapa] = (porEtapa[etapa] ?? 0) + 1
    if (dir === 'V' ? (caja.y2 - caja.y1) >= H - TOL : (caja.x2 - caja.x1) >= W - TOL) cruzanTodo++
    if (conPasos && info) pasos.push({ etapa, dir, ...info })
  }

  // Devuelve la etapa más alta que se necesita dentro de `caja`, o Infinity si no se puede cortar de lado a lado
  function resolver(lista, caja, dirPadre, etapaPadre, real) {
    if (lista.length === 0) return 0

    if (lista.length === 1) {
      // Una sola pieza: solo faltan los recortes del sobrante que la rodea (una holgura de KERF es el ancho de la sierra)
      const r = lista[0]
      const izq = r.x1 - real.ox > RESTO_MIN
      const der = real.ex - r.x2 > RESTO_MIN
      const arr = r.y1 - real.oy > RESTO_MIN
      const aba = real.ey - r.y2 > RESTO_MIN
      const recortes = []
      if (izq || der) recortes.push('V')
      if (arr || aba) recortes.push('H')
      recortes.sort((a, b) => (a === dirPadre ? -1 : 0) - (b === dirPadre ? -1 : 0))
      let etapa = etapaPadre
      let dir = dirPadre
      let max = etapaPadre
      const rl = { ...real }
      for (const d of recortes) {
        if (d !== dir) { etapa += 1; dir = d }
        if (d === 'V') {
          if (izq) { cortar(etapa, caja, 'V', conPasos ? infoCorte('V', r.x1 - KERF, r.x1, 'sobrante-inicial', rl) : null); rl.ox = r.x1 }
          if (der) { cortar(etapa, caja, 'V', conPasos ? infoCorte('V', r.x2, r.x2 + KERF, 'sobrante-final', rl) : null); rl.ex = r.x2 }
        } else {
          if (arr) { cortar(etapa, caja, 'H', conPasos ? infoCorte('H', r.y1 - KERF, r.y1, 'sobrante-inicial', rl) : null); rl.oy = r.y1 }
          if (aba) { cortar(etapa, caja, 'H', conPasos ? infoCorte('H', r.y2, r.y2 + KERF, 'sobrante-final', rl) : null); rl.ey = r.y2 }
        }
        max = Math.max(max, etapa)
      }
      return max
    }

    // Un corte de lado a lado solo es posible si TODO su espacio de sierra queda libre: entre las piezas de un lado
    // y las del otro debe haber al menos el ancho de la sierra (no basta con que no se superpongan)
    const candidatos = []
    for (const x of new Set(lista.flatMap(r => [r.x2, r.x1]))) {
      const a = lista.filter(r => r.x2 <= x + TOL)
      const b = lista.filter(r => r.x1 >= x - TOL)
      if (a.length && b.length && a.length + b.length === lista.length
        && Math.min(...b.map(r => r.x1)) - Math.max(...a.map(r => r.x2)) >= KERF - TOL) candidatos.push({ d: 'V', p: x, a, b })
    }
    for (const y of new Set(lista.flatMap(r => [r.y2, r.y1]))) {
      const a = lista.filter(r => r.y2 <= y + TOL)
      const b = lista.filter(r => r.y1 >= y - TOL)
      if (a.length && b.length && a.length + b.length === lista.length
        && Math.min(...b.map(r => r.y1)) - Math.max(...a.map(r => r.y2)) >= KERF - TOL) candidatos.push({ d: 'H', p: y, a, b })
    }
    // cortes que quitan un sobrante (sin piezas al otro lado)
    const minX = Math.min(...lista.map(r => r.x1)), maxX = Math.max(...lista.map(r => r.x2))
    const minY = Math.min(...lista.map(r => r.y1)), maxY = Math.max(...lista.map(r => r.y2))
    if (real.ex - maxX > RESTO_MIN) candidatos.push({ d: 'V', p: maxX, a: lista, b: [] })
    if (minX - real.ox > RESTO_MIN) candidatos.push({ d: 'V', p: minX, a: [], b: lista })
    if (real.ey - maxY > RESTO_MIN) candidatos.push({ d: 'H', p: maxY, a: lista, b: [] })
    if (minY - real.oy > RESTO_MIN) candidatos.push({ d: 'H', p: minY, a: [], b: lista })
    if (!candidatos.length) return Infinity

    // Se prefiere seguir en la misma dirección que el corte anterior (misma etapa); en la raíz, la dirección `preferida`.
    // Entre los de esa dirección se toma el más cercano al borde, así las tiras y columnas salen en orden.
    const dirElegida = dirPadre ?? preferida
    const enDireccion = candidatos.filter(c => c.d === dirElegida).sort((a, b) => a.p - b.p)
    const t = enDireccion[0] ?? candidatos[0]
    const etapa = dirPadre === null ? 1 : (t.d === dirPadre ? etapaPadre : etapaPadre + 1)

    const horiz = t.d === 'H'
    const borde = (r, lado) => (horiz ? (lado === 'a' ? r.y2 : r.y1) : (lado === 'a' ? r.x2 : r.x1))
    // El corte puede quedar pegado a las piezas de un lado (el otro lado queda con un sobrante) o al otro lado;
    // `fin` = hasta dónde llega la parte cercana al borde de referencia e `inicio` = desde dónde sigue la otra
    let fin, inicio, tipo
    if (t.a.length && t.b.length) {
      tipo = 'separa'
      const bordeA = Math.max(...t.a.map(r => borde(r, 'a')))
      if (Math.abs(t.p - bordeA) <= TOL) { fin = bordeA; inicio = bordeA + KERF } // pegado a las piezas de la primera parte
      else { fin = t.p - KERF; inicio = t.p } // pegado a las piezas de la segunda parte
    } else if (t.b.length === 0) {
      tipo = 'sobrante-final'
      fin = Math.max(...t.a.map(r => borde(r, 'a'))); inicio = fin + KERF
    } else {
      tipo = 'sobrante-inicial'
      inicio = Math.min(...t.b.map(r => borde(r, 'b'))); fin = inicio - KERF
    }

    cortar(etapa, caja, t.d, conPasos ? infoCorte(t.d, fin, inicio, tipo, real) : null)
    const cA = t.d === 'V' ? { ...caja, x2: t.p } : { ...caja, y2: t.p }
    const cB = t.d === 'V' ? { ...caja, x1: t.p } : { ...caja, y1: t.p }
    const rA = horiz ? { ...real, ey: fin } : { ...real, ex: fin }
    const rB = horiz ? { ...real, oy: inicio } : { ...real, ox: inicio }
    return Math.max(etapa, resolver(t.a, cA, t.d, etapa, rA), resolver(t.b, cB, t.d, etapa, rB))
  }

  const etapas = resolver(rs, { x1: 0, y1: 0, x2: W, y2: H }, null, 0, { ox: 0, oy: 0, ex: W, ey: H })
  if (!Number.isFinite(etapas)) return { valido: false, etapas: Infinity, cortes: 0, cruzanTodo: 0, porEtapa: [], pasos: [] }
  const resultado = { valido: true, etapas, cortes: total, cruzanTodo, porEtapa: porEtapa.map(n => n ?? 0) }
  if (conPasos) {
    // Primero todos los cortes de la etapa 1, luego los de la 2, etc.; dentro de cada etapa, el orden del recorrido
    resultado.pasos = pasos
      .map((p, i) => ({ p, i }))
      .sort((a, b) => (a.p.etapa - b.p.etapa) || (a.i - b.i))
      .map(({ p }, i) => ({ n: i + 1, ...p }))
  }
  return resultado
}

function mejor(a, b) {
  if (!a.valido) return b
  if (!b.valido) return a
  return a.etapas < b.etapas || (a.etapas === b.etapas && a.cortes <= b.cortes) ? a : b
}

// Para el PLAN que se le entrega a quien corta: mientras se respete el máximo de 3 etapas, gana el plan con MENOS CORTES
// (menos pasadas de sierra y mucho menos recorrido). Solo si alguno pasa de 3 etapas se prefiere el de menos etapas.
const ETAPAS_MAX_PLAN = 3
function mejorPlan(a, b) {
  if (!a.valido) return b
  if (!b.valido) return a
  if (a.etapas <= ETAPAS_MAX_PLAN && b.etapas <= ETAPAS_MAX_PLAN) {
    return a.cortes < b.cortes || (a.cortes === b.cortes && a.etapas <= b.etapas) ? a : b
  }
  return mejor(a, b)
}

// Analiza un tablero (la lista de piezas con x, y, w, h) probando empezar por tiras horizontales y por verticales
export function etapasDeCorte(cortes, W, H) {
  return mejor(analizar(cortes, W, H, 'H'), analizar(cortes, W, H, 'V'))
}

// Lo mismo, pero con el plan de corte completo: `pasos` = [{ n, etapa, dir, medida, desde, linea, sobre, tipo }]
export function planDeCorte(cortes, W, H) {
  return mejorPlan(analizar(cortes, W, H, 'H', true), analizar(cortes, W, H, 'V', true))
}

const fmt = (n) => String(Math.round(n * 10) / 10).replace('.', ',')
const BORDES = { arriba: 'el borde superior', abajo: 'el borde inferior', izquierda: 'el borde izquierdo', derecha: 'el borde derecho' }

// Texto de un paso para pantallas y PDF
export function describirPaso(p) {
  return {
    corte: p.dir === 'H' ? 'Horizontal' : 'Vertical',
    medida: `${fmt(p.medida)} cm desde ${BORDES[p.desde]}`,
    sobre: `${fmt(p.sobre.w)} × ${fmt(p.sobre.h)} cm`,
    nota: p.tipo === 'separa' ? '' : 'deja sobrante',
  }
}
