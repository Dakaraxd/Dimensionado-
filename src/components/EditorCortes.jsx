import { useState, useRef, useEffect, Fragment } from 'react'
import { calcularDistribucion, analizarSobrante, evaluarMedidaMinima, evaluarDiametro, piezaCircular, ladoCuadrado, describirForma, KERF, CORTE_MIN_LADO, CORTE_MIN_LARGO, CIRCULO_MIN, CIRCULO_MAX, MENSAJE_DIAMETRO, PLANCHA_W_DEFAULT, PLANCHA_H_DEFAULT } from '../lib/optimizador'
import { maskRut } from '../lib/rut'
import { etapasDeCorte, planDeCorte, describirPaso } from '../lib/etapas'
import PlanDeCorte from './PlanDeCorte'
import { colorEtapa, tituloEtapa } from '../lib/coloresPlan'
import CalculandoCortes from './CalculandoCortes'

// La animación de la sierra se ve como mínimo este tiempo (salvo que el equipo pida "reducir movimiento")
const MIN_ANIMACION_MS = 1200
const esperar = (ms) => new Promise(resolver => setTimeout(resolver, ms))

const COLORES = ['#4a9eff', '#34d399', '#fbbf24', '#f87171', '#a78bfa', '#22d3ee', '#fb923c', '#86efac', '#f472b6', '#67e8f9']
const FILAS_INICIALES = 8
const filaVacia = () => ({ cantidad: '', nombre: '', largo: '', ancho: '' })
const circuloVacio = () => ({ cantidad: '', nombre: '', diametro: '' })

function DiagramaPlancha({ plancha, escala, planchaW, planchaH, plan, verPlan = true }) {
  const W = planchaW * escala
  const H = planchaH * escala

  return (
    <div style={{ position: 'relative', width: W, height: H, border: '2px solid #9ca3af', background: '#e5e7eb', flexShrink: 0 }}>
      <svg style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }}>
        <defs>
          <pattern id="diag" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="10" stroke="#d1d5db" strokeWidth="3" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#diag)" />
      </svg>

      {plancha.cortes.map((c, i) => {
        const cx = c.x * escala
        const cy = c.y * escala
        const cw = c.w * escala
        const ch = c.h * escala
        const color = COLORES[c.colorIdx % COLORES.length]
        return (
          <div key={i} className="pieza-aparece" style={{
            animationDelay: Math.min(i * 30, 480) + 'ms',
            position: 'absolute', left: cx, top: cy, width: cw, height: ch,
            background: 'white', border: `2px solid ${color}`,
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            overflow: 'hidden', boxSizing: 'border-box'
          }}>
            {/* Corte circular: el círculo ocupa el cuadrado menos 1 cm de margen por lado */}
            {c.circular && (
              <svg viewBox={`0 0 ${c.w} ${c.h}`} preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} aria-hidden="true">
                <circle cx={c.w / 2} cy={c.h / 2} r={(c.diametro ?? c.w - 2) / 2} fill={`${color}33`} stroke={color} strokeWidth={0.7} />
              </svg>
            )}
            {cw > 25 && ch > 18 && (
              <>
                {/* El nombre solo se muestra si la persona lo escribió; no se inventan etiquetas como "P1" */}
                {c.nombre && (
                  <span style={{ position: 'relative', fontSize: Math.min(cw, ch) * 0.15 > 11 ? 11 : Math.min(cw, ch) * 0.15, color: '#222', fontWeight: '600', lineHeight: 1.2, textAlign: 'center', padding: '0 2px' }}>
                    {c.nombre}
                  </span>
                )}
                <span style={{ position: 'relative', fontSize: Math.min(cw, ch) * 0.12 > 9 ? 9 : Math.min(cw, ch) * 0.12, color: '#555', lineHeight: 1.2 }}>
                  {c.circular ? `Ø${c.diametro ?? c.w - 2} · □${c.w}` : `${c.w}×${c.h}cm`}
                </span>
              </>
            )}
          </div>
        )
      })}

      {/* Orden de corte: cada línea punteada es un corte de lado a lado de su pedazo, con su número */}
      {plan?.length > 0 && (
        <svg className="plan-corte" viewBox={`0 0 ${planchaW} ${planchaH}`} aria-hidden="true"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', display: verPlan ? 'block' : 'none' }}>
          {plan.map(p => (
            <line key={`l${p.n}`} x1={p.linea.x1} y1={p.linea.y1} x2={p.linea.x2} y2={p.linea.y2}
              stroke={colorEtapa(p.etapa)} strokeWidth={0.45} strokeDasharray="2.2 1.6" />
          ))}
          {plan.map(p => {
            const cx = p.dir === 'H' ? p.linea.x1 + 5 : p.linea.x1
            const cy = p.dir === 'H' ? p.linea.y1 : p.linea.y1 + 5
            return (
              <g key={`b${p.n}`}>
                <circle cx={cx} cy={cy} r={3.6} fill={colorEtapa(p.etapa)} stroke="#ffffff" strokeWidth={0.5} />
                <text x={cx} y={cy + 1.5} textAnchor="middle" fontSize={4.2} fontWeight="700" fill="#ffffff">{p.n}</text>
              </g>
            )
          })}
        </svg>
      )}

      <div style={{ position: 'absolute', bottom: 2, right: 4, fontSize: 9, color: '#6b7280' }}>
        {planchaW}×{planchaH}cm
      </div>
    </div>
  )
}

const btnSecundario = { background: 'var(--bg3)', color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: '8px', padding: '10px 20px', fontSize: '13px' }
const btnPrimario = { background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: '8px', padding: '10px 24px', fontSize: '13px', fontWeight: '500' }

// Editor de cortes: piezas → optimizar → resultado.
//  - Dentro de una venta recibe onConfirmar / onSinCortes / onVolver.
//  - Como visor de un proyecto guardado se usa con `soloLectura`.
export default function EditorCortes({ cliente, plancha, inicial, soloLectura = false, onConfirmar, onSinCortes, onVolver, onCambioPiezas, textoConfirmar = 'Continuar →' }) {
  const [piezas, setPiezas] = useState(() => {
    const base = (inicial?.piezas ?? []).filter(p => !p.circular)
    return [...base, ...Array.from({ length: Math.max(0, FILAS_INICIALES - base.length) }, filaVacia)]
  })
  // Corte circular (opcional): cada fila es un círculo que se corta dentro de un cuadrado 2 cm más grande
  const [quiereCirculo, setQuiereCirculo] = useState(() => (inicial?.piezas ?? []).some(p => p.circular))
  const [circulos, setCirculos] = useState(() => {
    const guardados = (inicial?.piezas ?? []).filter(p => p.circular)
      .map(p => ({ cantidad: String(p.cantidad ?? ''), nombre: p.nombre ?? '', diametro: String(p.diametro ?? '') }))
    return guardados.length > 0 ? guardados : [circuloVacio()]
  })
  const circRef = useRef(null)
  const focoPendienteCirc = useRef(null)
  const [enfoqueCirc, setEnfoqueCirc] = useState(null) // casilla del diámetro en foco
  const [dimensiones] = useState(inicial?.dims ?? { w: PLANCHA_W_DEFAULT, h: PLANCHA_H_DEFAULT })
  const [resultado, setResultado] = useState(inicial?.planchas ?? null)
  const [vista, setVista] = useState(inicial?.planchas ? 'resultado' : 'piezas')
  const [permitirGiro, setPermitirGiro] = useState(true)
  const [ordenado, setOrdenado] = useState(true) // cortes en tiras: solo cortes rectos de lado a lado, máximo 3 etapas
  const [avisoOrden, setAvisoOrden] = useState('') // por qué el trabajo no pudo ordenarse (si pasó)
  const [error, setError] = useState('')
  const [exportando, setExportando] = useState(false)
  const [verPlan, setVerPlan] = useState(true) // líneas de corte numeradas sobre el plano
  const [planAbierto, setPlanAbierto] = useState({}) // listado del plan de cada tablero
  const [calculando, setCalculando] = useState(false)
  const diagramaRef = useRef(null)
  const tablaRef = useRef(null)
  const focoPendiente = useRef(null) // casilla a enfocar cuando aparezca una fila nueva
  const [enfoque, setEnfoque] = useState(null) // casilla de medida en foco; `tecleado` = ya se escribió algo desde que entró
  const [aviso, setAviso] = useState(null) // piezas por debajo de la medida mínima de seguridad (pantalla de aviso)
  const [bloqueadoPorSeguridad, setBloqueadoPorSeguridad] = useState(false) // se intentó optimizar con medidas bajo el mínimo
  const montado = useRef(true) // evita actualizar la pantalla si se salió del editor mientras se calculaba
  useEffect(() => {
    montado.current = true
    return () => { montado.current = false }
  }, [])

  // Filas de círculos con algo escrito, en el formato de las piezas (el cuadrado va como largo y ancho)
  const circulosEscritos = quiereCirculo
    ? circulos.filter(c => c.cantidad || c.nombre || c.diametro).map(c => ({
        cantidad: c.cantidad, nombre: c.nombre, circular: true, diametro: c.diametro,
        largo: Number.isFinite(parseFloat(c.diametro)) ? String(ladoCuadrado(c.diametro)) : '',
        ancho: Number.isFinite(parseFloat(c.diametro)) ? String(ladoCuadrado(c.diametro)) : '',
      }))
    : []
  // Avisa las piezas tal como se van escribiendo (la venta las guarda como borrador)
  useEffect(() => { onCambioPiezas?.([...piezas, ...circulosEscritos]) }, [piezas, circulos, quiereCirculo]) // eslint-disable-line react-hooks/exhaustive-deps

  const piezasValidas = piezas.filter(p => p.cantidad && p.largo && p.ancho)
  // Círculos completos y dentro del rango permitido; con las piezas rectangulares forman lo que se guarda en el proyecto
  const circulosListos = quiereCirculo ? circulos.filter(c => c.cantidad && c.diametro && !evaluarDiametro(c.diametro).invalido) : []
  const piezasGuardables = [
    ...piezasValidas,
    ...circulosListos.map(c => piezaCircular({ cantidad: parseInt(c.cantidad), nombre: c.nombre, diametro: c.diametro })),
  ]

  // El texto rojo de seguridad se calcula con las piezas de ahora: desaparece apenas ninguna queda bajo el mínimo
  // (porque se corrigió la medida, se borró el dato, se eliminó la fila o se reinició)
  const primeraBajoMinimo = piezas.findIndex(p => evaluarMedidaMinima(p.largo, p.ancho).invalida)
  // Cuando ya no queda ninguna, el aviso se apaga del todo y solo vuelve tras un nuevo intento de optimizar
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (bloqueadoPorSeguridad && primeraBajoMinimo < 0) setBloqueadoPorSeguridad(false) }, [bloqueadoPorSeguridad, primeraBajoMinimo])
  const textoSeguridad = bloqueadoPorSeguridad && primeraBajoMinimo >= 0
    ? `La pieza ${primeraBajoMinimo + 1} está por debajo de la medida mínima de seguridad (${CORTE_MIN_LADO} × ${CORTE_MIN_LARGO} cm). Corrígela o elimínala para continuar.`
    : ''

  function actualizarPieza(i, campo, valor) {
    const nuevas = [...piezas]
    nuevas[i] = { ...nuevas[i], [campo]: valor }
    setPiezas(nuevas)
  }

  function agregarFila() {
    setPiezas([...piezas, filaVacia()])
  }

  function eliminarFila(i) {
    // Si es la única fila, no se puede quitar: se deja vacía (reiniciada)
    if (piezas.length <= 1) { setPiezas([filaVacia()]); return }
    setPiezas(piezas.filter((_, idx) => idx !== i))
  }

  function actualizarCirculo(i, campo, valor) {
    const nuevos = [...circulos]
    nuevos[i] = { ...nuevos[i], [campo]: valor }
    setCirculos(nuevos)
  }
  function agregarCirculo() { setCirculos([...circulos, circuloVacio()]) }
  function eliminarCirculo(i) {
    // Si es la única fila, no se quita: se deja vacía (reiniciada)
    if (circulos.length <= 1) { setCirculos([circuloVacio()]); return }
    setCirculos(circulos.filter((_, idx) => idx !== i))
  }
  function enfocarCirculo(fila, campo) {
    const el = circRef.current?.querySelector(`input[data-fila="${fila}"][data-campo="${campo}"]`)
    if (!el) return false
    el.focus()
    el.select?.()
    return true
  }
  // Al agregar una fila con Enter, el cursor pasa a su casilla de cantidad
  useEffect(() => {
    if (!focoPendienteCirc.current) return
    const { fila, campo } = focoPendienteCirc.current
    focoPendienteCirc.current = null
    enfocarCirculo(fila, campo)
  }, [circulos.length])
  // Mismo recorrido que la tabla de piezas: Enter avanza cantidad → diámetro y de ahí a la fila siguiente
  // (el nombre y el borrado no forman parte del recorrido). Enter nunca borra ni envía nada.
  function alTeclearCirculo(e, fila, campo, bloqueadas) {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (e.nativeEvent?.isComposing) return
      if (campo === 'cantidad') { enfocarCirculo(fila, 'diametro'); return }
      if (fila < circulos.length - 1) { enfocarCirculo(fila + 1, 'cantidad'); return }
      const c = circulos[fila]
      if (c.cantidad && c.diametro) {
        focoPendienteCirc.current = { fila: fila + 1, campo: 'cantidad' }
        agregarCirculo()
      }
      return
    }
    if (bloqueadas.includes(e.key)) e.preventDefault()
  }
  function elegirCirculo(si) {
    setQuiereCirculo(si)
    if (si) setTimeout(() => enfocarCirculo(0, 'cantidad'), 60)
  }

  function enfocar(fila, campo) {
    const el = tablaRef.current?.querySelector(`input[data-fila="${fila}"][data-campo="${campo}"]`)
    if (!el) return false
    el.focus()
    el.select?.() // si ya había un valor, queda seleccionado para escribir encima
    return true
  }

  // Cuando se agrega una fila con Enter, el cursor pasa a su casilla de cantidad
  useEffect(() => {
    if (!focoPendiente.current) return
    const { fila, campo } = focoPendiente.current
    focoPendiente.current = null
    enfocar(fila, campo)
  }, [piezas.length])

  // Cierra el aviso de seguridad y deja el cursor en la medida que hay que corregir
  function cerrarAviso() {
    const primera = aviso?.[0]
    setAviso(null)
    if (primera) setTimeout(() => enfocar(primera.fila, primera.campo), 0)
  }

  // Esc también cierra el aviso
  useEffect(() => {
    if (!aviso) return
    const alTeclear = (e) => { if (e.key === 'Escape') cerrarAviso() }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aviso])

  // Teclado de la tabla: Enter avanza cantidad → largo → ancho y de ahí a la cantidad de la fila siguiente
  // (el nombre y el borrado no forman parte del recorrido). Enter nunca borra ni envía nada.
  function alTeclear(e, fila, campo, bloqueadas) {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (e.nativeEvent?.isComposing) return
      if (campo === 'cantidad') { enfocar(fila, 'largo'); return }
      if (campo === 'largo') { enfocar(fila, 'ancho'); return }
      // ancho (o nombre): sigue la fila de abajo; en la última, solo si ya tiene sus tres datos se agrega otra
      if (fila < piezas.length - 1) { enfocar(fila + 1, 'cantidad'); return }
      const p = piezas[fila]
      if (p.cantidad && p.largo && p.ancho) {
        focoPendiente.current = { fila: fila + 1, campo: 'cantidad' }
        agregarFila()
      }
      return
    }
    if (bloqueadas.includes(e.key)) e.preventDefault()
  }

  async function calcular() {
    if (calculando) return
    setError('')
    // Medida mínima de seguridad: ninguna pieza puede quedar por debajo (10 × 30 cm).
    // Se revisa primero y se avisa con una pantalla; no se calcula nada hasta corregirlo.
    const bajoElMinimo = piezas
      .map((p, i) => ({ fila: i, p, ev: evaluarMedidaMinima(p.largo, p.ancho) }))
      .filter(x => x.ev.invalida)
      .map(x => ({ fila: x.fila, largo: x.p.largo, ancho: x.p.ancho, campo: x.ev.largo ? 'largo' : 'ancho' }))
    if (bajoElMinimo.length > 0) {
      // Se muestra la pantalla de aviso y, bajo la tabla, el texto en rojo (que se actualiza solo mientras se corrige)
      setBloqueadoPorSeguridad(true)
      setAviso(bajoElMinimo)
      return
    }
    setBloqueadoPorSeguridad(false)
    // Corte circular: el diámetro debe estar entre 40 y 150 cm
    const circuloFuera = quiereCirculo ? circulos.findIndex(c => evaluarDiametro(c.diametro).invalido) : -1
    if (circuloFuera >= 0) {
      setError(`Corte circular, fila ${circuloFuera + 1}: ${MENSAJE_DIAMETRO}.`)
      enfocarCirculo(circuloFuera, 'diametro')
      return
    }
    if (piezasValidas.length === 0 && circulosListos.length === 0) { setError('Ingresa al menos una pieza con cantidad, largo y ancho, o un corte circular con cantidad y diámetro'); return }
    const { w: W, h: H } = dimensiones
    for (const p of piezasValidas) {
      const l = parseFloat(p.largo)
      const a = parseFloat(p.ancho)
      // Una pieza es válida si cabe derecha o, si se permite girar, rotada 90°
      const cabe = (l <= W && a <= H) || (permitirGiro && a <= W && l <= H)
      if (!cabe) {
        setError(permitirGiro
          ? `Una pieza (${p.largo}×${p.ancho}cm) excede las dimensiones de la plancha (${W}×${H}cm), incluso rotada`
          : `Una pieza (${p.largo}×${p.ancho}cm) no cabe en la plancha (${W}×${H}cm) sin girarla. Activa "Permitir girar piezas" si puede ir de lado`)
        return
      }
    }
    const cortesValidos = [
      ...piezasValidas.map(p => ({
        largo: parseFloat(p.largo),
        ancho: parseFloat(p.ancho),
        cantidad: parseInt(p.cantidad),
        nombre: p.nombre
      })),
      // Cada círculo entra al optimizador como su cuadrado (diámetro + 2 cm), marcado como circular
      ...circulosListos.map(c => piezaCircular({ cantidad: parseInt(c.cantidad), nombre: c.nombre, diametro: c.diametro })),
    ]

    // Se muestra la sierra y se deja que la pantalla la dibuje ANTES de empezar el cálculo,
    // que puede ser pesado y bloquear la página unos instantes.
    setCalculando(true)
    await new Promise(resolver => requestAnimationFrame(() => setTimeout(resolver, 30)))
    const inicio = performance.now()
    let calculo = null
    try {
      calculo = calcularDistribucion(cortesValidos, W, H, { permitirGiro, ordenado })
    } catch (e) {
      console.error('No se pudo calcular la distribución:', e)
    }
    // Mínimo de animación, para que se alcance a ver; no se fuerza si el equipo pidió menos movimiento
    const reducirMovimiento = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const falta = reducirMovimiento ? 0 : MIN_ANIMACION_MS - (performance.now() - inicio)
    if (falta > 0) await esperar(falta)
    if (!montado.current) return

    setCalculando(false)
    if (!calculo) { setError('No se pudo calcular la distribución. Revisa las medidas e inténtalo de nuevo.'); return }
    if (calculo.noColocadas.length > 0) {
      setError(`${calculo.noColocadas.length} pieza(s) no pudieron ubicarse en ningún tablero. Revisa las medidas.`)
      return
    }
    // Solo se avisa si, para no gastar plancha de más, algún tablero necesita realmente más de 3 etapas de corte
    const etapasMaximas = calculo.ordenadoNoPosible ? Math.max(...calculo.planchas.map(p => etapasDeCorte(p.cortes, W, H).etapas)) : 0
    setAvisoOrden(calculo.ordenadoNoPosible && etapasMaximas > 3
      ? `Para no gastar ${calculo.planchasExtraParaOrdenar === 1 ? 'una plancha más' : `${calculo.planchasExtraParaOrdenar} planchas más`}, este trabajo no pudo ordenarse del todo: algún tablero necesita cortes en ${etapasMaximas} etapas.`
      : '')
    setResultado(calculo.planchas)
    setVista('resultado')
  }

  async function exportarPDF() {
    setExportando(true)
    try {
      // Carga diferida: jsPDF, autotable y html2canvas pesan ~1 MB y solo se usan aquí
      const [{ default: jsPDF }, { default: autoTable }, { default: html2canvas }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
        import('html2canvas')
      ])
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const pageW = 210
      const pageH = 297
      const margin = 15
      const anchoTabla = pageW - margin * 2
      const rgb = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
      const estiloTabla = {
        margin: { left: margin, right: margin }, styles: { fontSize: 8, cellPadding: 1.8, textColor: [31, 41, 55] },
        headStyles: { fillColor: [236, 238, 242], textColor: [107, 114, 128], fontStyle: 'bold' },
      }
      // Celda de color: el mismo color con que se dibuja la pieza en el diagrama
      const pintarColor = (data) => {
        if (data.section === 'body' && data.column.index === 0 && data.row.raw?.colorIdx !== undefined) {
          data.cell.styles.fillColor = rgb(COLORES[data.row.raw.colorIdx % COLORES.length])
        }
      }

      // ── Primera hoja: datos, resumen y piezas solicitadas ──
      pdf.setFontSize(16); pdf.setFont('helvetica', 'bold')
      pdf.setTextColor(31, 41, 55)
      pdf.text('Informe de Dimensionado', margin, 22)
      pdf.setFontSize(9); pdf.setFont('helvetica', 'normal')
      pdf.setTextColor(107, 114, 128)
      pdf.text(new Date().toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' }), margin, 29)
      pdf.setDrawColor(227, 6, 19); pdf.setLineWidth(0.4)
      pdf.line(margin, 33, pageW - margin, 33)

      pdf.setFontSize(10); pdf.setFont('helvetica', 'bold'); pdf.setTextColor(31, 41, 55)
      pdf.text('DATOS DEL CLIENTE', margin, 42)
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(55, 65, 81)
      pdf.text(`Nombre: ${cliente.nombre}`, margin, 50)
      // RUT parcial en el documento impreso: el PDF circula fuera del sistema
      pdf.text(`RUT: ${maskRut(cliente.rut)}`, margin, 57)
      pdf.text(`Teléfono: ${cliente.telefono}`, margin, 64)
      if (cliente.email) pdf.text(`Correo: ${cliente.email}`, margin, 71)

      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.setTextColor(31, 41, 55)
      pdf.text('TABLERO ELEGIDO', pageW / 2 + 5, 42)
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(55, 65, 81)
      pdf.text(plancha ? `${plancha.plancha_nombre} ${plancha.plancha_medida}` : '—', pageW / 2 + 5, 50)
      pdf.text(`${dimensiones.w} x ${dimensiones.h} cm`, pageW / 2 + 5, 57)

      let y = 80
      // Cada título se pasa a la hoja siguiente si no queda espacio para empezar su tabla
      const titulo = (texto) => {
        if (y + 22 > pageH - 18) { pdf.addPage(); y = 20 }
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.setTextColor(31, 41, 55)
        pdf.text(texto, margin, y)
        y += 3
      }

      if (resultado) {
        const totalPiezas = resultado.reduce((s, p) => s + p.cortes.length, 0)
        titulo('RESUMEN')
        autoTable(pdf, {
          ...estiloTabla, startY: y, theme: 'plain', styles: { fontSize: 10, cellPadding: 1.4, textColor: [55, 65, 81] },
          body: [
            ['Tableros usados', String(resultado.length)],
            ['Total de piezas a cortar', String(totalPiezas)],
            ['Aprovechamiento promedio', `${eficienciaPromedio}%`],
          ],
          columnStyles: { 0: { cellWidth: 60, textColor: [107, 114, 128] }, 1: { fontStyle: 'bold', textColor: [31, 41, 55] } },
        })
        y = pdf.lastAutoTable.finalY + 8
      }

      titulo('PIEZAS SOLICITADAS')
      // Con cortes circulares se agrega la columna "Forma"; si no hay, la tabla queda como siempre
      const conForma = piezasGuardables.some(p => p.circular)
      autoTable(pdf, {
        ...estiloTabla, startY: y, theme: 'striped',
        head: [['No.', 'Cant.', ...(conForma ? ['Forma'] : []), 'Nombre pieza', 'Largo (cm)', 'Ancho (cm)']],
        body: piezasGuardables.map((p, i) => [i + 1, p.cantidad, ...(conForma ? [describirForma(p)] : []), p.nombre || '—', p.largo, p.ancho]),
        columnStyles: conForma
          ? { 0: { cellWidth: 14 }, 1: { cellWidth: 16 }, 4: { halign: 'right' }, 5: { halign: 'right' } }
          : { 0: { cellWidth: 14 }, 1: { cellWidth: 16 }, 3: { halign: 'right' }, 4: { halign: 'right' } },
      })
      if (conForma) {
        pdf.setFontSize(8); pdf.setFont('helvetica', 'normal'); pdf.setTextColor(107, 114, 128)
        pdf.text('En los cortes circulares, el largo y el ancho son el cuadrado donde se corta el círculo (2 cm más que el diámetro).', margin, pdf.lastAutoTable.finalY + 5)
      }

      // ── Una hoja por tablero: diagrama en 2D y la tabla con los cortes de ese tablero ──
      if (resultado && diagramaRef.current) {
        const svgs = diagramaRef.current.querySelectorAll('.diagrama-wrap')
        for (let pi = 0; pi < resultado.length; pi++) {
          const tablero = resultado[pi]
          pdf.addPage()
          pdf.setFontSize(13); pdf.setFont('helvetica', 'bold'); pdf.setTextColor(31, 41, 55)
          pdf.text(`Plancha ${pi + 1} de ${resultado.length}`, margin, 18)
          pdf.setFontSize(8); pdf.setFont('helvetica', 'normal'); pdf.setTextColor(107, 114, 128)
          pdf.text(`${tablero.cortes.length} piezas · Cliente: ${cliente.nombre}`, margin, 25)
          const retazo = sobrantes[pi]?.area > 0 ? ` · Retazo reutilizable: ${Math.round(sobrantes[pi].w)} x ${Math.round(sobrantes[pi].h)} cm` : ''
          const et = etapasPor[pi]?.valido ? ` · ${etapasPor[pi].etapas} etapa${etapasPor[pi].etapas === 1 ? '' : 's'} de corte` : ''
          pdf.text(`Aprovechamiento: ${eficiencia[pi]}%${retazo}${et}`, margin, 30)
          pdf.setDrawColor(227, 6, 19); pdf.setLineWidth(0.4); pdf.line(margin, 33, 195, 33)

          let finDiagrama = 36
          if (svgs[pi]) {
            // Se captura el plano ya terminado: sin animaciones ni secciones ocultas por el efecto de scroll
            const canvas = await html2canvas(svgs[pi], {
              backgroundColor: '#e5e7eb', scale: 2,
              onclone: (doc) => {
                doc.querySelectorAll('.plan-corte').forEach(n => { n.style.display = 'block' })
                doc.querySelectorAll('.revela').forEach(n => { n.style.opacity = '1'; n.style.animation = 'none' })
                doc.querySelectorAll('.pieza-aparece').forEach(n => { n.style.animation = 'none'; n.style.opacity = '1' })
              }
            })
            const img = canvas.toDataURL('image/png')
            const dispW = 180, dispH = 135 // el diagrama deja lugar a la tabla de cortes debajo
            const ratio = dimensiones.h / dimensiones.w
            let iW = dispW, iH = iW * ratio
            if (iH > dispH) { iH = dispH; iW = iH / ratio }
            pdf.addImage(img, 'PNG', margin + (dispW - iW) / 2, 38, iW, iH)
            finDiagrama = 38 + iH
          }

          // Cortes de este tablero: cantidad, largo y ancho; los cortes iguales se juntan en una sola fila
          const grupos = new Map()
          tablero.cortes.forEach(c => {
            const largo = c.largo ?? c.w, ancho = c.ancho ?? c.h
            const clave = `${largo}x${ancho}x${c.colorIdx}x${c.circular ? 'c' : 'r'}`
            const g = grupos.get(clave)
            if (g) g.cantidad += 1
            else grupos.set(clave, { cantidad: 1, largo, ancho, colorIdx: c.colorIdx, circular: c.circular, diametro: c.diametro })
          })
          const filasTablero = [...grupos.values()]
          const conFormaTablero = filasTablero.some(g => g.circular)
          autoTable(pdf, {
            ...estiloTabla, styles: { ...estiloTabla.styles, fontSize: 9, cellPadding: 1.6 },
            startY: finDiagrama + 6, theme: 'grid', tableWidth: anchoTabla,
            head: [['', 'Cant.', ...(conFormaTablero ? ['Forma'] : []), 'Largo (cm)', 'Ancho (cm)']],
            body: filasTablero.map(g => Object.assign(['', g.cantidad, ...(conFormaTablero ? [describirForma(g)] : []), g.largo, g.ancho], { colorIdx: g.colorIdx })),
            foot: [['', tablero.cortes.length, 'Total de piezas en este tablero', ...(conFormaTablero ? ['', ''] : [''])]],
            footStyles: { fillColor: [236, 238, 242], textColor: [31, 41, 55], fontStyle: 'bold' },
            didParseCell: pintarColor,
            columnStyles: conFormaTablero
              ? { 0: { cellWidth: 8 }, 1: { cellWidth: 22, halign: 'center' }, 3: { halign: 'right' }, 4: { halign: 'right' } }
              : { 0: { cellWidth: 8 }, 1: { cellWidth: 22, halign: 'center' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
          })

          // Plan de corte de este tablero, en el orden en que se hace
          const pasosTablero = planes[pi]?.pasos ?? []
          if (pasosTablero.length > 0) {
            let yPlan = pdf.lastAutoTable.finalY + 8
            if (yPlan + 20 > pageH - 18) { pdf.addPage(); yPlan = 20 }
            pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.setTextColor(31, 41, 55)
            pdf.text(`PLAN DE CORTE · Plancha ${pi + 1}`, margin, yPlan)
            autoTable(pdf, {
              ...estiloTabla, styles: { ...estiloTabla.styles, fontSize: 8.5, cellPadding: 1.4 },
              startY: yPlan + 3, theme: 'grid', tableWidth: anchoTabla,
              head: [['N°', 'Etapa', 'Corte', 'Medida', 'En un pedazo de']],
              body: pasosTablero.map(p => { const d = describirPaso(p); return [p.n, `${p.etapa} · ${tituloEtapa(p.etapa)}`, d.corte, `${d.medida}${d.nota ? ' (' + d.nota + ')' : ''}`, d.sobre] }),
              columnStyles: { 0: { cellWidth: 10, halign: 'center' }, 1: { cellWidth: 56 }, 2: { cellWidth: 22 } },
            })
          }
        }
      }

      // Numeración de hojas
      const total = pdf.getNumberOfPages()
      for (let i = 1; i <= total; i++) {
        pdf.setPage(i)
        pdf.setFontSize(8); pdf.setFont('helvetica', 'normal'); pdf.setTextColor(150, 150, 150)
        pdf.text(`Hoja ${i} de ${total}`, pageW / 2, pageH - 8, { align: 'center' })
      }

      pdf.save(`dimensionado_${(cliente.nombre ?? '').replace(/\s+/g, '_') || 'cliente'}.pdf`)
    } catch {
      setError('No se pudo generar el PDF')
    } finally {
      setExportando(false)
    }
  }

  const eficiencia = resultado?.map(p => {
    const usada = p.cortes.reduce((s, c) => s + c.w * c.h, 0)
    return Math.round((usada / (dimensiones.w * dimensiones.h)) * 100)
  }) ?? []
  const etapasPor = resultado ? resultado.map(p => etapasDeCorte(p.cortes, dimensiones.w, dimensiones.h)) : []
  const planes = resultado ? resultado.map(p => planDeCorte(p.cortes, dimensiones.w, dimensiones.h)) : []
  const sobrantes = resultado ? analizarSobrante(resultado, dimensiones.w, dimensiones.h).porTablero : []
  const eficienciaPromedio = eficiencia.length
    ? Math.round(eficiencia.reduce((s, e) => s + e, 0) / eficiencia.length)
    : 0

  // ── PASO: PIEZAS ──
  if (vista === 'piezas') {
    return (
      <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '14px', padding: '24px' }}>
        <div style={{ display: 'flex', gap: '20px', marginBottom: '16px', flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ fontSize: '16px', fontWeight: '500', marginBottom: '4px' }}>Cortes de las piezas</h3>
            <p style={{ fontSize: '12px', color: 'var(--text3)' }}>Medidas en centímetros (cm). Medida mínima por seguridad: {CORTE_MIN_LADO} × {CORTE_MIN_LARGO} cm.</p>
          </div>
          <div style={{ background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: '10px', padding: '10px 16px', marginLeft: 'auto' }}>
            <p style={{ fontSize: '11px', color: 'var(--text3)', marginBottom: '2px' }}>Tablero seleccionado</p>
            <p style={{ fontSize: '13px', fontWeight: '500' }}>{plancha?.plancha_nombre} {plancha?.plancha_medida}</p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px', flexWrap: 'wrap' }}>
          <p style={{ fontSize: '12px', color: 'var(--text3)' }}>Dimensiones del tablero:</p>
          <strong style={{ fontSize: '13px' }}>{dimensiones.w} × {dimensiones.h} cm</strong>
          <span style={{ fontSize: '11px', color: 'var(--text3)' }}>(incluye descuento de sierra de {KERF * 10} mm por corte)</span>
        </div>

        <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', marginBottom: '16px', cursor: 'pointer' }}>
          <input type="checkbox" checked={permitirGiro} onChange={e => setPermitirGiro(e.target.checked)}
            style={{ width: '18px', height: '18px', marginTop: '2px', accentColor: 'var(--primary)', flexShrink: 0 }} />
          <span style={{ fontSize: '13px', color: 'var(--text2)', lineHeight: 1.4 }}>
            <strong style={{ color: 'var(--text1)' }}>Permitir girar piezas 90°</strong> — ahorra material y deja un retazo más grande.
            Desmárcalo si la veta o el dibujo del tablero debe respetar la dirección.
          </span>
        </label>

        <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', marginBottom: '16px', cursor: 'pointer' }}>
          <input type="checkbox" checked={ordenado} onChange={e => setOrdenado(e.target.checked)}
            style={{ width: '18px', height: '18px', marginTop: '2px', accentColor: 'var(--primary)', flexShrink: 0 }} />
          <span style={{ fontSize: '13px', color: 'var(--text2)', lineHeight: 1.4 }}>
            <strong style={{ color: 'var(--text1)' }}>Cortes ordenados</strong> — solo cortes rectos de lado a lado, en 3 etapas como máximo:
            primero las tiras, luego las columnas y al final las piezas. Se usa siempre que no obligue a gastar una plancha más.
            Desmárcalo para priorizar el retazo más grande, aunque haya más cortes.
          </span>
        </label>

        <div style={{ overflowX: 'auto' }}>
          <table ref={tablaRef} style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ background: 'var(--bg3)' }}>
                {['No.', 'Cant. Piezas *', 'Largo (cm) *', 'Ancho (cm) *', 'Nombre pieza', ''].map(h => (
                  <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontSize: '11px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.04em', fontWeight: '500', borderBottom: '1px solid var(--border)' }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {piezas.map((p, i) => {
                const medida = evaluarMedidaMinima(p.largo, p.ancho)
                // Mientras se escribe una medida de un solo dígito (el "2" de "25") no se pinta de rojo hasta salir de la casilla
                const escribiendo = (campo) => enfoque?.fila === i && enfoque?.campo === campo && enfoque?.tecleado && parseFloat(p[campo]) < CORTE_MIN_LADO
                const rojoLargo = medida.largo && !escribiendo('largo')
                const rojoAncho = medida.ancho && !escribiendo('ancho')
                const rojo = (activo) => (activo ? { borderColor: 'var(--red)', background: 'var(--red-soft)', color: 'var(--red)' } : {})
                return (
                  <Fragment key={i}>
                    <tr style={{ borderBottom: (rojoLargo || rojoAncho) ? 'none' : '1px solid var(--border)', background: i % 2 === 0 ? 'transparent' : 'rgba(15,23,42,0.03)' }}>
                      <td style={{ padding: '8px 12px', color: 'var(--text3)', fontSize: '12px' }}>{i + 1}</td>
                      <td style={{ padding: '6px 8px' }}>
                        <input type="number" min="1" value={p.cantidad} data-fila={i} data-campo="cantidad"
                          onChange={e => actualizarPieza(i, 'cantidad', e.target.value.replace(/[^0-9]/g, ''))}
                          onKeyDown={e => alTeclear(e, i, 'cantidad', ['e', 'E', '+', '-', '.'])}
                          style={{ width: '70px', padding: '6px 8px', fontSize: '12px' }} />
                      </td>
                      <td style={{ padding: '6px 8px' }}>
                        <input type="number" min="1" max={dimensiones.w} value={p.largo} data-fila={i} data-campo="largo"
                          onChange={e => { setEnfoque(f => (f ? { ...f, tecleado: true } : f)); actualizarPieza(i, 'largo', e.target.value.replace(/[^0-9.]/g, '')) }}
                          onKeyDown={e => alTeclear(e, i, 'largo', ['e', 'E', '+', '-'])}
                          onFocus={() => setEnfoque({ fila: i, campo: 'largo', tecleado: false })} onBlur={() => setEnfoque(null)}
                          aria-invalid={rojoLargo}
                          placeholder="cm"
                          style={{ width: '80px', padding: '6px 8px', fontSize: '12px', ...rojo(rojoLargo) }} />
                      </td>
                      <td style={{ padding: '6px 8px' }}>
                        <input type="number" min="1" max={dimensiones.h} value={p.ancho} data-fila={i} data-campo="ancho"
                          onChange={e => { setEnfoque(f => (f ? { ...f, tecleado: true } : f)); actualizarPieza(i, 'ancho', e.target.value.replace(/[^0-9.]/g, '')) }}
                          onKeyDown={e => alTeclear(e, i, 'ancho', ['e', 'E', '+', '-'])}
                          onFocus={() => setEnfoque({ fila: i, campo: 'ancho', tecleado: false })} onBlur={() => setEnfoque(null)}
                          aria-invalid={rojoAncho}
                          placeholder="cm"
                          style={{ width: '80px', padding: '6px 8px', fontSize: '12px', ...rojo(rojoAncho) }} />
                      </td>
                      <td style={{ padding: '6px 8px' }}>
                        <input type="text" value={p.nombre} data-fila={i} data-campo="nombre"
                          onChange={e => actualizarPieza(i, 'nombre', e.target.value)}
                          onKeyDown={e => alTeclear(e, i, 'nombre', [])}
                          placeholder="Ej: Puerta (opcional)"
                          style={{ width: '150px', padding: '6px 8px', fontSize: '12px' }} />
                      </td>
                      <td style={{ padding: '6px 8px' }}>
                        {/* El borrado queda fuera del recorrido con Enter y del Tab: solo se usa con un clic */}
                        <button type="button" tabIndex={-1} aria-label={`Eliminar pieza ${i + 1}`} onClick={() => eliminarFila(i)}
                          style={{ background: 'transparent', border: 'none', color: 'var(--red)', cursor: 'pointer', fontSize: '14px', opacity: piezas.length === 1 ? 0.3 : 1 }}>
                          🗑
                        </button>
                      </td>
                    </tr>
                    {(rojoLargo || rojoAncho) && (
                      <tr style={{ borderBottom: '1px solid var(--border)', background: i % 2 === 0 ? 'transparent' : 'rgba(15,23,42,0.03)' }}>
                        <td />
                        <td colSpan={5} style={{ padding: '0 8px 8px', fontSize: '12px', color: 'var(--red)', fontWeight: 500 }}>
                          ⚠️ {medida.mensaje}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
        <button onClick={agregarFila}
          style={{ background: 'transparent', border: '1px dashed var(--border)', color: 'var(--text3)', borderRadius: '8px', padding: '8px 16px', fontSize: '12px', marginTop: '10px', cursor: 'pointer', width: '100%' }}>
          + Agregar fila
        </button>
        {/* Corte circular (opcional) */}
        <div style={{ marginTop: '22px', borderTop: '1px dashed var(--border)', paddingTop: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: '240px' }}>
              <h4 style={{ fontSize: '14px', fontWeight: 600, marginBottom: '3px' }}>⭕ ¿El cliente quiere un corte circular?</h4>
              <p style={{ fontSize: '12px', color: 'var(--text3)', lineHeight: 1.5 }}>
                Opcional. El círculo se corta dentro de un cuadrado <strong>2 cm más grande</strong>: uno de 50 cm sale de un cuadrado de 52 × 52 cm.
                Diámetro de {CIRCULO_MIN} a {CIRCULO_MAX} cm (cuadrado de {ladoCuadrado(CIRCULO_MIN)} a {ladoCuadrado(CIRCULO_MAX)} cm).
              </p>
            </div>
            <div className={`seg${quiereCirculo ? ' segundo' : ''}`} role="group" aria-label="¿Quiere corte circular?" style={{ marginBottom: 0 }}>
              <span className="indicador" aria-hidden="true" />
              <button type="button" className={!quiereCirculo ? 'activo' : ''} aria-pressed={!quiereCirculo} onClick={() => elegirCirculo(false)}>No</button>
              <button type="button" className={quiereCirculo ? 'activo' : ''} aria-pressed={quiereCirculo} onClick={() => elegirCirculo(true)}>Sí</button>
            </div>
          </div>

          {quiereCirculo && (
            <div className="entrada" style={{ marginTop: '14px' }}>
              <div style={{ overflowX: 'auto' }}>
                <table ref={circRef} style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ background: 'var(--bg3)' }}>
                      {['No.', 'Cant. Piezas *', 'Diámetro (cm) *', 'Cuadrado (cm)', 'Nombre pieza', ''].map(h => (
                        <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontSize: '11px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.04em', fontWeight: '500', borderBottom: '1px solid var(--border)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {circulos.map((c, i) => {
                      const ev = evaluarDiametro(c.diametro)
                      // Mientras se escribe un número corto (el "5" de "50") no se pinta de rojo hasta salir de la casilla
                      const escribiendo = enfoqueCirc?.fila === i && enfoqueCirc?.tecleado && parseFloat(c.diametro) < CIRCULO_MIN
                      const rojo = ev.invalido && !escribiendo
                      const lado = Number.isFinite(parseFloat(c.diametro)) ? ladoCuadrado(c.diametro) : null
                      return (
                        <Fragment key={i}>
                          <tr style={{ borderBottom: rojo ? 'none' : '1px solid var(--border)', background: i % 2 === 0 ? 'transparent' : 'rgba(15,23,42,0.03)' }}>
                            <td style={{ padding: '8px 12px', color: 'var(--text3)', fontSize: '12px' }}>{i + 1}</td>
                            <td style={{ padding: '6px 8px' }}>
                              <input type="number" min="1" value={c.cantidad} data-fila={i} data-campo="cantidad"
                                onChange={e => actualizarCirculo(i, 'cantidad', e.target.value.replace(/[^0-9]/g, ''))}
                                onKeyDown={e => alTeclearCirculo(e, i, 'cantidad', ['e', 'E', '+', '-', '.'])}
                                style={{ width: '70px', padding: '6px 8px', fontSize: '12px' }} />
                            </td>
                            <td style={{ padding: '6px 8px' }}>
                              <input type="number" min={CIRCULO_MIN} max={CIRCULO_MAX} value={c.diametro} data-fila={i} data-campo="diametro"
                                onChange={e => { setEnfoqueCirc(f => (f ? { ...f, tecleado: true } : f)); actualizarCirculo(i, 'diametro', e.target.value.replace(/[^0-9.]/g, '')) }}
                                onKeyDown={e => alTeclearCirculo(e, i, 'diametro', ['e', 'E', '+', '-'])}
                                onFocus={() => setEnfoqueCirc({ fila: i, tecleado: false })} onBlur={() => setEnfoqueCirc(null)}
                                aria-invalid={rojo}
                                placeholder="cm"
                                style={{ width: '90px', padding: '6px 8px', fontSize: '12px', ...(rojo ? { borderColor: 'var(--red)', background: 'var(--red-soft)', color: 'var(--red)' } : {}) }} />
                            </td>
                            <td style={{ padding: '6px 12px', fontSize: '12px', color: lado && !ev.invalido ? 'var(--text1)' : 'var(--text3)', whiteSpace: 'nowrap' }}>
                              {lado && !ev.invalido ? `□ ${lado} × ${lado}` : '—'}
                            </td>
                            <td style={{ padding: '6px 8px' }}>
                              <input type="text" value={c.nombre} data-fila={i} data-campo="nombre"
                                onChange={e => actualizarCirculo(i, 'nombre', e.target.value)}
                                onKeyDown={e => alTeclearCirculo(e, i, 'nombre', [])}
                                placeholder="Ej: Mesa (opcional)"
                                style={{ width: '150px', padding: '6px 8px', fontSize: '12px' }} />
                            </td>
                            <td style={{ padding: '6px 8px' }}>
                              {/* El borrado queda fuera del recorrido con Enter y del Tab: solo se usa con un clic */}
                              <button type="button" tabIndex={-1} aria-label={`Eliminar corte circular ${i + 1}`} onClick={() => eliminarCirculo(i)}
                                style={{ background: 'transparent', border: 'none', color: 'var(--red)', cursor: 'pointer', fontSize: '14px', opacity: circulos.length === 1 ? 0.3 : 1 }}>
                                🗑
                              </button>
                            </td>
                          </tr>
                          {rojo && (
                            <tr style={{ borderBottom: '1px solid var(--border)', background: i % 2 === 0 ? 'transparent' : 'rgba(15,23,42,0.03)' }}>
                              <td />
                              <td colSpan={5} style={{ padding: '0 8px 8px', fontSize: '12px', color: 'var(--red)', fontWeight: 500 }}>⚠️ {ev.mensaje}</td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <button type="button" onClick={agregarCirculo}
                style={{ background: 'transparent', border: '1px dashed var(--border)', color: 'var(--text3)', borderRadius: '8px', padding: '8px 16px', fontSize: '12px', marginTop: '10px', cursor: 'pointer', width: '100%' }}>
                + Agregar otro corte circular
              </button>
            </div>
          )}
        </div>

        {(textoSeguridad || error) && <p style={{ fontSize: '12px', color: 'var(--red)', background: 'var(--red-soft)', padding: '8px 12px', borderRadius: '8px', marginTop: '12px' }}>{textoSeguridad || error}</p>}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '20px', gap: '10px', flexWrap: 'wrap' }}>
          {onVolver && <button onClick={onVolver} style={btnSecundario}>← Volver</button>}
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginLeft: 'auto' }}>
            {onSinCortes && (
              <button onClick={onSinCortes}
                style={{ ...btnSecundario, color: 'var(--text1)', fontWeight: '500' }}>
                No hacer corte
              </button>
            )}
            <button onClick={calcular} disabled={calculando} style={{ ...btnPrimario, opacity: calculando ? 0.7 : 1 }}>Optimizar →</button>
          </div>
        </div>
        {calculando && <CalculandoCortes />}
        {aviso && (
          <div className="modal-fondo" onMouseDown={e => { if (e.target === e.currentTarget) cerrarAviso() }}>
            <div className="modal-caja" role="alertdialog" aria-modal="true" aria-labelledby="aviso-seguridad-titulo" style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '40px', lineHeight: 1, marginBottom: '8px' }} aria-hidden="true">⚠️</div>
              <h3 id="aviso-seguridad-titulo" style={{ fontSize: '17px', fontWeight: 700, color: 'var(--red)', marginBottom: '10px' }}>Medida no permitida por seguridad</h3>
              <p style={{ fontSize: '14px', color: 'var(--text1)', lineHeight: 1.5, marginBottom: '12px' }}>
                {aviso.length === 1
                  ? 'Por seguridad, uno de los cortes no cumple con las medidas mínimas permitidas.'
                  : `Por seguridad, ${aviso.length} de los cortes no cumplen con las medidas mínimas permitidas.`}
              </p>
              <div style={{ background: 'var(--red-soft)', borderRadius: '10px', padding: '10px 14px', marginBottom: '12px', textAlign: 'left' }}>
                {aviso.slice(0, 5).map(a => (
                  <p key={a.fila} style={{ fontSize: '13px', color: 'var(--red)', fontWeight: 600 }}>
                    Pieza {a.fila + 1}: {a.largo || '—'} × {a.ancho || '—'} cm
                  </p>
                ))}
                {aviso.length > 5 && <p style={{ fontSize: '12px', color: 'var(--red)' }}>y {aviso.length - 5} más…</p>}
              </div>
              <p style={{ fontSize: '13px', color: 'var(--text2)', lineHeight: 1.5, marginBottom: '16px' }}>
                La medida mínima de un corte es de <strong>{CORTE_MIN_LADO} × {CORTE_MIN_LARGO} cm</strong>. Corrígela o elimina esa pieza para continuar.
              </p>
              <button type="button" autoFocus onClick={cerrarAviso}
                style={{ background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: '8px', padding: '10px 28px', fontSize: '14px', fontWeight: 600 }}>
                Entendido
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  // ── PASO: RESULTADO ──
  return (
    <div>
      <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 20px', marginBottom: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '28px', flexWrap: 'wrap' }}>
            <div>
              <p style={{ fontSize: '11px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.04em' }}>Tableros usados</p>
              <p style={{ fontSize: '24px', fontWeight: '500', color: 'var(--primary)' }}>{resultado.length}</p>
            </div>
            <div>
              <p style={{ fontSize: '11px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.04em' }}>Total piezas</p>
              <p style={{ fontSize: '24px', fontWeight: '500' }}>{resultado.reduce((s, p) => s + p.cortes.length, 0)}</p>
            </div>
            <div>
              <p style={{ fontSize: '11px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.04em' }}>Eficiencia prom.</p>
              <p style={{ fontSize: '24px', fontWeight: '500', color: 'var(--green)' }}>{eficienciaPromedio}%</p>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {!soloLectura && (
              <button onClick={() => { setResultado(null); setVista('piezas') }}
                style={{ ...btnSecundario, padding: '8px 16px' }}>
                ← Editar
              </button>
            )}
            <button onClick={() => setVerPlan(v => !v)} aria-pressed={verPlan} title="Muestra u oculta las líneas de corte numeradas en el plano (el PDF siempre las incluye)"
              style={{ ...btnSecundario, padding: '8px 16px' }}>
              ✂️ {verPlan ? 'Ocultar' : 'Mostrar'} orden de corte
            </button>
            <button onClick={exportarPDF} disabled={exportando}
              style={{ background: exportando ? 'var(--bg3)' : 'var(--green)', color: '#fff', border: 'none', borderRadius: '8px', padding: '8px 16px', fontSize: '13px', fontWeight: '500', opacity: exportando ? 0.7 : 1 }}>
              {exportando ? 'Generando...' : '⬇ Exportar PDF'}
            </button>
            {!soloLectura && onConfirmar && (
              <button onClick={() => onConfirmar({ piezas: piezasGuardables, dims: dimensiones, planchas: resultado })}
                style={{ ...btnPrimario, padding: '8px 18px' }}>
                {textoConfirmar}
              </button>
            )}
          </div>
        </div>
        {error && <p style={{ fontSize: '12px', color: 'var(--red)', marginTop: '10px' }}>{error}</p>}
      </div>

      {avisoOrden && (
        <p style={{ fontSize: '13px', color: 'var(--amber)', background: 'var(--amber-soft)', padding: '10px 14px', borderRadius: '10px', marginBottom: '16px', lineHeight: 1.5 }}>⚠️ {avisoOrden}</p>
      )}

      <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 20px', marginBottom: '16px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
        <div>
          <p style={{ fontSize: '11px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: '6px' }}>Datos del Cliente</p>
          <p style={{ fontSize: '13px', fontWeight: '500' }}>{cliente.nombre}</p>
          <p style={{ fontSize: '12px', color: 'var(--text3)' }}>RUT: {cliente.rut}</p>
          {cliente.telefono && <p style={{ fontSize: '12px', color: 'var(--text3)' }}>Tel: {cliente.telefono}</p>}
          {cliente.email && <p style={{ fontSize: '12px', color: 'var(--text3)' }}>Correo: {cliente.email}</p>}
        </div>
        <div>
          <p style={{ fontSize: '11px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: '6px' }}>Tablero Elegido</p>
          <p style={{ fontSize: '13px', fontWeight: '500' }}>{plancha?.plancha_nombre} {plancha?.plancha_medida}</p>
          <p style={{ fontSize: '12px', color: 'var(--text3)' }}>{dimensiones.w} × {dimensiones.h} cm</p>
        </div>
      </div>

      <div ref={diagramaRef} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {resultado.map((tablero, pi) => (
          <div key={pi} style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <p style={{ fontSize: '14px', fontWeight: '600' }}>Tablero {pi + 1} de {resultado.length}</p>
                <p style={{ fontSize: '12px', color: 'var(--text3)' }}>{tablero.cortes.length} piezas</p>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {etapasPor[pi]?.valido && (
                  <span style={{
                    background: etapasPor[pi].etapas <= 3 ? 'var(--green-soft)' : 'var(--amber-soft)',
                    color: etapasPor[pi].etapas <= 3 ? 'var(--green)' : 'var(--amber)',
                    fontSize: '12px', fontWeight: '500', padding: '3px 12px', borderRadius: '99px'
                  }}
                    title={etapasPor[pi].porEtapa.map((n, i) => (i > 0 && n > 0 ? `Etapa ${i}: ${n} corte${n === 1 ? '' : 's'}` : null)).filter(Boolean).join(' · ')}>
                    ✂️ {etapasPor[pi].etapas} {etapasPor[pi].etapas === 1 ? 'etapa' : 'etapas'} de corte
                  </span>
                )}
                {sobrantes[pi]?.area > 0 && (
                  <span style={{ background: 'var(--info-soft)', color: 'var(--info)', fontSize: '12px', fontWeight: '500', padding: '3px 12px', borderRadius: '99px' }}
                    title="Rectángulo libre más grande que queda de este tablero, útil para otras órdenes">
                    ♻ Retazo reutilizable: {Math.round(sobrantes[pi].w)} × {Math.round(sobrantes[pi].h)} cm
                  </span>
                )}
                <span style={{
                  background: eficiencia[pi] >= 70 ? 'var(--green-soft)' : 'var(--amber-soft)',
                  color: eficiencia[pi] >= 70 ? 'var(--green)' : 'var(--amber)',
                  fontSize: '12px', fontWeight: '500', padding: '3px 12px', borderRadius: '99px'
                }}>
                  {eficiencia[pi]}% aprovechamiento
                </span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, minWidth: '300px' }}>
                <div className="diagrama-wrap" style={{ overflowX: 'auto' }}>
                  <DiagramaPlancha plancha={tablero} escala={1.8} planchaW={dimensiones.w} planchaH={dimensiones.h} plan={planes[pi]?.pasos} verPlan={verPlan} />
                </div>
              </div>
              <div style={{ flex: 1, minWidth: '180px' }}>
                <div style={{ background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: '10px', overflow: 'hidden' }}>
                  <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)', display: 'grid', gridTemplateColumns: '40px 40px 1fr', gap: '8px' }}>
                    <span style={{ fontSize: '10px', color: 'var(--text3)', textTransform: 'uppercase' }}>Color</span>
                    <span style={{ fontSize: '10px', color: 'var(--text3)', textTransform: 'uppercase' }}>Cant.</span>
                    <span style={{ fontSize: '10px', color: 'var(--text3)', textTransform: 'uppercase' }}>Medidas</span>
                  </div>
                  {tablero.cortes.map((c, ci) => (
                    <div key={ci} style={{ padding: '7px 12px', borderBottom: '1px solid var(--border)', display: 'grid', gridTemplateColumns: '40px 40px 1fr', gap: '8px', alignItems: 'center' }}>
                      <div style={{ width: '28px', height: '14px', background: COLORES[c.colorIdx % COLORES.length], borderRadius: '3px' }} />
                      <span style={{ fontSize: '12px', color: 'var(--text2)' }}>1</span>
                      <span style={{ fontSize: '12px', color: 'var(--text1)' }}>{c.circular ? `⭕ Ø${c.diametro ?? c.w - 2} cm · cuadrado ${c.w}×${c.h}cm` : `${c.w}×${c.h}cm${c.rotado ? ' ↺' : ''}`}</span>
                    </div>
                  ))}
                  <div style={{ padding: '7px 12px', display: 'grid', gridTemplateColumns: '40px 40px 1fr', gap: '8px', alignItems: 'center' }}>
                    <div style={{ width: '28px', height: '14px', background: 'repeating-linear-gradient(45deg, #d1d5db 0px, #d1d5db 2px, #e5e7eb 2px, #e5e7eb 8px)', borderRadius: '3px' }} />
                    <span style={{ fontSize: '12px', color: 'var(--text2)' }}>—</span>
                    <span style={{ fontSize: '12px', color: 'var(--text3)' }}>Sobrante</span>
                  </div>
                </div>
              </div>
            </div>

            {planes[pi]?.valido && (
              <div style={{ marginTop: '14px', borderTop: '1px dashed var(--border)', paddingTop: '12px' }}>
                <button type="button" onClick={() => setPlanAbierto(a => ({ ...a, [pi]: !a[pi] }))} aria-expanded={!!planAbierto[pi]}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text1)', fontSize: '13px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px', padding: 0 }}>
                  📋 Plan de corte ({planes[pi].pasos.length} corte{planes[pi].pasos.length === 1 ? '' : 's'}, en orden)
                  <span className={`chevron${planAbierto[pi] ? ' abierto' : ''}`} style={{ fontSize: '11px', color: 'var(--text3)' }}>▼</span>
                </button>
                <div className={`acordeon${planAbierto[pi] ? ' abierto' : ''}`}>
                  <div>
                    <div style={{ paddingTop: '12px' }}>
                      <PlanDeCorte pasos={planes[pi].pasos} />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
