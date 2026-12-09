import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { diaDe, horaDe, etiquetaDia } from '../lib/periodos'
import { Avatar } from '../components/CuentasRapidas'
import NumeroAnimado from '../components/NumeroAnimado'

// Cada acción tiene su color (los de la paleta) y su icono; --c y --cs se usan en la línea de tiempo
const accionConfig = {
  CREAR:      { nombre: 'Crear',      bg: 'rgba(16,185,129,0.12)',  color: 'var(--green)',  icono: '➕', texto: 'creó' },
  EDITAR:     { nombre: 'Editar',     bg: 'rgba(59,130,246,0.12)',  color: 'var(--info)',   icono: '✏️', texto: 'editó' },
  ELIMINAR:   { nombre: 'Eliminar',   bg: 'rgba(239,68,68,0.12)',   color: 'var(--red)',    icono: '🗑️', texto: 'eliminó' },
  APROBAR:    { nombre: 'Aprobar',    bg: 'rgba(16,185,129,0.12)',  color: 'var(--green)',  icono: '✅', texto: 'aprobó' },
  CANCELAR:   { nombre: 'Cancelar',   bg: 'rgba(239,68,68,0.12)',   color: 'var(--red)',    icono: '❌', texto: 'canceló' },
  ACTIVAR:    { nombre: 'Activar',    bg: 'rgba(16,185,129,0.12)',  color: 'var(--green)',  icono: '🟢', texto: 'activó' },
  ACCESO:     { nombre: 'Acceso',     bg: 'rgba(37,99,235,0.1)',    color: 'var(--info)',   icono: '🔑', texto: 'ingresó con' },
  DESACTIVAR: { nombre: 'Desactivar', bg: 'rgba(107,114,128,0.12)', color: 'var(--text3)',  icono: '⭕', texto: 'desactivó' },
  // Avisos al cliente y retiros (los escribe el servidor)
  LISTA:         { nombre: 'Lista',         bg: 'rgba(16,185,129,0.12)',  color: 'var(--green)', icono: '✅', texto: 'dejó lista' },
  AVISAR:        { nombre: 'Avisar',        bg: 'rgba(59,130,246,0.12)',  color: 'var(--info)',  icono: '📲', texto: 'avisó por WhatsApp sobre' },
  AVISO_FALLIDO: { nombre: 'Aviso fallido', bg: 'rgba(245,158,11,0.14)',  color: 'var(--amber)', icono: '⚠️', texto: 'no pudo avisar por WhatsApp sobre' },
  RETIRAR:       { nombre: 'Retirar',       bg: 'rgba(16,185,129,0.12)',  color: 'var(--green)', icono: '📦', texto: 'marcó como retirada' },
  DESHACER_RETIRO: { nombre: 'Deshacer retiro', bg: 'rgba(245,158,11,0.14)', color: 'var(--amber)', icono: '↩️', texto: 'deshizo el retiro de' },
}
const configPorDefecto = { nombre: 'Acción', bg: 'var(--bg3)', color: 'var(--text3)', icono: '📝', texto: 'realizó una acción en' }

const entidadTexto = {
  orden:    'una orden',
  stock:    'el stock',
  plancha:  'una plancha',
  usuario:  'un usuario',
  proyecto: 'un proyecto de dimensionado',
  sesion:   'acceso rápido con PIN',
  planificacion: 'el tablero del mes',
}
const entidadChip = {
  orden:    { icono: '🧾', nombre: 'Órdenes' },
  stock:    { icono: '📦', nombre: 'Stock' },
  plancha:  { icono: '🟫', nombre: 'Planchas' },
  usuario:  { icono: '👤', nombre: 'Usuarios' },
  proyecto: { icono: '✂️', nombre: 'Dimensionado' },
  sesion:   { icono: '🔐', nombre: 'Accesos' },
  planificacion: { icono: '📅', nombre: 'Tablero' },
}

function descripcionLegible(accion, entidad, detalle) {
  if (!detalle) return null

  if (entidad === 'orden') {
    // Si otra persona actuó sobre la orden de un compañero, el registro lo indica
    const deOtro = detalle.de_otro_vendedor ? ` · orden de ${detalle.de_otro_vendedor}` : ''
    if (accion === 'CREAR') return `${detalle.cantidad} planchas de ${detalle.plancha}${detalle.fecha_agendada ? ` para el ${new Date(detalle.fecha_agendada + 'T12:00:00').toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })}` : ''}`
    if (accion === 'APROBAR') return `${detalle.cantidad} planchas de ${detalle.plancha} — Boleta #${detalle.nro_boleta}${deOtro}`
    if (accion === 'CANCELAR') return `${detalle.cantidad} planchas de ${detalle.plancha}${detalle.motivo ? ` — ${detalle.motivo}` : ''}${deOtro}`
    if (accion === 'ELIMINAR') return `${detalle.cantidad} planchas de ${detalle.plancha}${detalle.nro_boleta ? ` — Boleta #${detalle.nro_boleta}` : ''}${deOtro}`
    // Referencia corta de la orden (los registros de aviso solo guardan su identificador)
    const ref = detalle.orden_id ? ` · orden ${String(detalle.orden_id).slice(0, 8)}` : ''
    if (accion === 'AVISAR') return `El cliente recibió el WhatsApp de que sus planchas están listas${ref}`
    if (accion === 'LISTA') return `Orden lista; el cliente no aceptó el aviso por WhatsApp${ref}`
    if (accion === 'DESHACER_RETIRO') return `Se marcó por error: la orden volvió a la lista (el teléfono no se recupera)${ref}`
    if (accion === 'RETIRAR') return `El cliente retiró sus planchas; se borró su teléfono${ref}`
    if (accion === 'AVISO_FALLIDO') {
      const motivo = detalle.motivo === 'telefono_invalido' ? 'el teléfono guardado no es válido'
        : detalle.codigo_meta === 190 ? 'WhatsApp rechazó la conexión (token vencido)'
        : detalle.codigo_meta === 132001 ? 'la plantilla del mensaje no está disponible'
        : detalle.codigo_meta === 131030 ? 'el número no está autorizado en modo de prueba'
        : 'WhatsApp no aceptó el envío'
      return `No se pudo enviar el WhatsApp: ${motivo}${ref}`
    }
  }

  if (entidad === 'stock') {
    if (accion === 'CREAR') return `${detalle.plancha} — ${detalle.total} unidades ingresadas`
    // Movimiento de inventario autorizado por un subgerente
    if (accion === 'EDITAR' && detalle.movimiento) {
      const nombres = { ingreso: 'Ingreso', merma: 'Merma', devolucion: 'Devolución', ajuste: 'Ajuste' }
      const n = detalle.movimiento === 'ajuste' && detalle.cantidad > 0 ? `+${detalle.cantidad}` : detalle.cantidad
      return `${nombres[detalle.movimiento] ?? detalle.movimiento} de ${n} planchas${detalle.plancha ? ` — ${detalle.plancha}` : ''}${detalle.autorizado_por ? ` · autorizó ${detalle.autorizado_por}` : ''}`
    }
    if (accion === 'EDITAR') return `${detalle.plancha} — de ${detalle.total_anterior} a ${detalle.nuevo_total} unidades`
  }

  if (entidad === 'plancha') {
    if (accion === 'CREAR') return `${detalle.nombre} (SKU: ${detalle.sku}) en categoría ${detalle.categoria}`
    if (accion === 'EDITAR') return `${detalle.nombre_anterior} → ${detalle.nombre_nuevo}`
    if (accion === 'ACTIVAR' || accion === 'DESACTIVAR') return `${detalle.nombre} (SKU: ${detalle.sku})`
  }

  if (entidad === 'usuario') {
    if (accion === 'CREAR') return `${detalle.nombre} (${detalle.email}) con rol ${detalle.rol}`
    if (accion === 'EDITAR' && detalle.cambio) return `${detalle.cambio}${detalle.nombre ? ` — ${detalle.nombre}` : ''}`
  }

  if (entidad === 'sesion') return 'Cambio rápido de usuario en un equipo vinculado'

  if (entidad === 'planificacion') {
    const dia = detalle.fecha ? new Date(detalle.fecha + 'T12:00:00').toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }) : ''
    const n = (x) => `${x} dimensionador${x === 1 ? '' : 'es'}`
    if (accion === 'CREAR') return `Asignó ${n(detalle.dimensionadores)} el ${dia}`
    if (accion === 'EDITAR') return `Cambió de ${n(detalle.dimensionadores_anterior)} a ${n(detalle.dimensionadores)} el ${dia}`
    if (accion === 'ELIMINAR') return `Quitó los cupos del ${dia} (${n(detalle.dimensionadores)})`
  }

  if (entidad === 'proyecto') {
    if (accion === 'CREAR') return `Cliente ${detalle.cliente} — ${detalle.plancha ?? ''}`
    if (accion === 'ELIMINAR') return `Cliente ${detalle.cliente} — ${detalle.plancha ?? ''}`
  }

  return JSON.stringify(detalle)
}

// "hace 5 min" para lo muy reciente; para lo demás solo se muestra la hora
function tiempoRelativo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'hace un momento'
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`
  return ''
}

const POR_PAGINA = 40

// Cambios del tablero hechos por la misma persona con pocos minutos entre uno y otro se muestran como un solo bloque
// (en la base de datos siguen guardados uno por uno).
const VENTANA_MIN = 10
function agruparPlanificacion(lista) {
  const salida = []
  const actuales = new Map() // persona → bloque que se está armando
  for (const l of lista) {
    if (l.entidad !== 'planificacion') { salida.push(l); continue }
    const g = actuales.get(l.usuario_id)
    if (g && new Date(g.desde) - new Date(l.creado_en) <= VENTANA_MIN * 60000) {
      g.items.push(l)
      g.desde = l.creado_en
    } else {
      const nuevo = { grupo: true, id: l.id, usuario_id: l.usuario_id, usuario_nombre: l.usuario_nombre, creado_en: l.creado_en, desde: l.creado_en, items: [l] }
      actuales.set(l.usuario_id, nuevo)
      salida.push(nuevo)
    }
  }
  return salida.map(b => (b.grupo && b.items.length === 1 ? b.items[0] : b))
}

const diaCorto = (fecha) => fecha ? new Date(fecha + 'T12:00:00').toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short' }) : '—'
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`

// Bloque único para varios cambios seguidos de dimensionadores en el tablero; el detalle se abre a pedido
function GrupoPlanificacion({ b, i, abierto, alternar, nuevo }) {
  const n = (a) => b.items.filter(x => x.accion === a).length
  const resumen = [
    n('CREAR') > 0 && plural(n('CREAR'), 'asignado', 'asignados'),
    n('EDITAR') > 0 && plural(n('EDITAR'), 'cambiado', 'cambiados'),
    n('ELIMINAR') > 0 && plural(n('ELIMINAR'), 'quitado', 'quitados'),
  ].filter(Boolean).join(' · ')
  const dias = new Set(b.items.map(x => x.detalle?.fecha)).size
  const detalle = [...b.items].sort((x, y) => String(x.detalle?.fecha).localeCompare(String(y.detalle?.fecha)))
  const cfg = accionConfig.EDITAR
  const rel = tiempoRelativo(b.creado_en)
  const hora = horaDe(b.desde) === horaDe(b.creado_en) ? horaDe(b.creado_en) : `${horaDe(b.desde)} – ${horaDe(b.creado_en)}`
  const texto = (x) => {
    const d = x.detalle ?? {}
    if (x.accion === 'CREAR') return `asignó ${plural(d.dimensionadores, 'dimensionador', 'dimensionadores')}`
    if (x.accion === 'EDITAR') return `cambió de ${d.dimensionadores_anterior} a ${d.dimensionadores}`
    return `quitó los cupos (${d.dimensionadores})`
  }
  return (
    <div className={`act-item${nuevo ? ' nuevo' : ''}`} style={{ '--c': cfg.color, '--cs': cfg.bg, '--i': i }}>
      <div className="act-nodo" aria-hidden="true">📅</div>
      <div className="act-tarjeta">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <Avatar nombre={b.usuario_nombre} tamano={30} />
          <p style={{ flex: 1, minWidth: '180px', fontSize: '14px', lineHeight: 1.4 }}>
            <span style={{ fontWeight: 700 }}>{b.usuario_nombre}</span>
            {' '}actualizó los dimensionadores de{' '}
            <span style={{ color: cfg.color, fontWeight: 600 }}>{plural(dias, 'día', 'días')} del tablero</span>
          </p>
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text2)' }}>{hora}</p>
            {rel && <p style={{ fontSize: '11px', color: 'var(--text3)' }}>{rel}</p>}
          </div>
        </div>
        <p style={{ fontSize: '13px', color: 'var(--text2)', margin: '8px 0 0 40px', lineHeight: 1.45 }}>{resumen}</p>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', margin: '9px 0 0 40px' }}>
          <span className="etiqueta" style={{ background: cfg.bg, color: cfg.color }}>{plural(b.items.length, 'cambio', 'cambios')}</span>
          <span className="etiqueta neutra">📅 Tablero</span>
          <button type="button" onClick={() => alternar(b.id)} aria-expanded={abierto}
            style={{ background: 'transparent', border: 'none', color: 'var(--primary)', fontSize: '12px', fontWeight: 600, padding: '2px 6px' }}>
            {abierto ? 'Ocultar detalle ▴' : 'Ver detalle ▾'}
          </button>
        </div>
        {abierto && (
          <div className="entrada" style={{ margin: '10px 0 0 40px', background: 'var(--bg3)', borderRadius: '10px', padding: '6px 12px', maxHeight: '240px', overflowY: 'auto' }}>
            {detalle.map(x => {
              const c = accionConfig[x.accion] ?? configPorDefecto
              return (
                <div key={x.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '6px 0', borderTop: '1px solid var(--border)', fontSize: '12px' }}>
                  <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: c.color, flexShrink: 0 }} />
                  <span style={{ fontWeight: 600, color: 'var(--text1)', minWidth: '92px' }}>{diaCorto(x.detalle?.fecha)}</span>
                  <span style={{ color: 'var(--text2)', flex: 1 }}>{texto(x)}</span>
                  <span style={{ color: 'var(--text3)' }}>{horaDe(x.creado_en)}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

export default function Logs() {
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const [filtroAccion, setFiltroAccion] = useState('Todas')
  const [filtroEntidad, setFiltroEntidad] = useState('Todas')
  const [limite, setLimite] = useState(POR_PAGINA)
  const [abiertos, setAbiertos] = useState(() => new Set()) // bloques de cambios del tablero con el detalle desplegado

  useEffect(() => { fetchLogs() }, [])

  async function fetchLogs() {
    setLoading(true)
    const { data } = await supabase
      .from('logs')
      .select('*')
      .order('creado_en', { ascending: false })
      .limit(200)
    setLogs(data ?? [])
    setLoading(false)
  }

  const acciones = ['Todas', ...Object.keys(accionConfig)]
  const entidades = ['Todas', ...Object.keys(entidadChip)]

  const coincideBusqueda = (l, q) => !q ||
    (l.usuario_nombre ?? '').toLowerCase().includes(q) ||
    (l.accion ?? '').toLowerCase().includes(q) ||
    (l.entidad ?? '').toLowerCase().includes(q) ||
    JSON.stringify(l.detalle ?? {}).toLowerCase().includes(q)

  const q = busqueda.toLowerCase()
  const logsFiltrados = useMemo(() => logs.filter(l =>
    coincideBusqueda(l, q) &&
    (filtroAccion === 'Todas' || l.accion === filtroAccion) &&
    (filtroEntidad === 'Todas' || l.entidad === filtroEntidad)
  ), [logs, q, filtroAccion, filtroEntidad])

  // Los contadores de cada chip respetan los demás filtros
  const cuenta = (campo, valor) => logs.filter(l =>
    coincideBusqueda(l, q) &&
    (campo === 'accion' || filtroAccion === 'Todas' || l.accion === filtroAccion) &&
    (campo === 'entidad' || filtroEntidad === 'Todas' || l.entidad === filtroEntidad) &&
    (valor === 'Todas' || l[campo] === valor)
  ).length

  const resumen = useMemo(() => {
    const hoy = diaDe(new Date().toISOString())
    const personas = new Set(logsFiltrados.map(l => l.usuario_nombre).filter(Boolean))
    const porAccion = {}
    logsFiltrados.forEach(l => { porAccion[l.accion] = (porAccion[l.accion] ?? 0) + 1 })
    const top = Object.entries(porAccion).sort((a, b) => b[1] - a[1])[0]
    return {
      total: logsFiltrados.length,
      personas: personas.size,
      hoy: logsFiltrados.filter(l => diaDe(l.creado_en) === hoy).length,
      top: top ? { nombre: (accionConfig[top[0]] ?? configPorDefecto).nombre, n: top[1], icono: (accionConfig[top[0]] ?? configPorDefecto).icono } : null,
    }
  }, [logsFiltrados])

  const bloques = useMemo(() => agruparPlanificacion(logsFiltrados), [logsFiltrados])
  const visibles = bloques.slice(0, limite)
  const alternar = (id) => setAbiertos(prev => { const s = new Set(prev); if (s.has(id)) s.delete(id); else s.add(id); return s })
  const eventosDe = (items) => items.reduce((t, b) => t + (b.grupo ? b.items.length : 1), 0)
  const porDia = visibles.reduce((acc, l) => {
    const dia = diaDe(l.creado_en)
    ;(acc[dia] ??= []).push(l)
    return acc
  }, {})
  const hayFiltro = busqueda !== '' || filtroAccion !== 'Todas' || filtroEntidad !== 'Todas'
  const limpiar = () => { setBusqueda(''); setFiltroAccion('Todas'); setFiltroEntidad('Todas'); setLimite(POR_PAGINA) }
  const elegirAccion = (a) => { setFiltroAccion(a); setLimite(POR_PAGINA) }
  const elegirEntidad = (e) => { setFiltroEntidad(e); setLimite(POR_PAGINA) }
  const idMasReciente = logs[0]?.id

  return (
    <div style={{ color: 'var(--text1)' }}>
      {/* Encabezado */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ fontSize: '22px', fontWeight: '700', marginBottom: '2px' }}>Registro de actividad</h2>
          <p style={{ fontSize: '13px', color: 'var(--text3)' }}>Todo lo que ocurre en la tienda, en orden: quién hizo qué y cuándo</p>
        </div>
        <button onClick={fetchLogs} disabled={loading}
          style={{ background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--text2)', borderRadius: '99px', padding: '8px 16px', fontSize: '13px', fontWeight: 600 }}>
          <span className={loading ? 'girando' : ''}>↻</span> {loading ? 'Actualizando...' : 'Actualizar'}
        </button>
      </div>

      {/* Resumen */}
      <div className="stat-grid">
        <div className="stat-card" style={{ '--c': 'var(--primary)', '--cs': 'var(--primary-soft)' }}>
          <div className="stat-icono">📋</div>
          <div>
            <p className="stat-valor"><NumeroAnimado valor={resumen.total} /></p>
            <p className="stat-titulo">Eventos</p>
            <p className="stat-detalle">{hayFiltro ? 'con los filtros actuales' : 'últimos registrados'}</p>
          </div>
        </div>
        <div className="stat-card" style={{ '--c': 'var(--info)', '--cs': 'var(--info-soft)' }}>
          <div className="stat-icono">👥</div>
          <div>
            <p className="stat-valor"><NumeroAnimado valor={resumen.personas} /></p>
            <p className="stat-titulo">Personas activas</p>
            <p className="stat-detalle">con movimientos</p>
          </div>
        </div>
        <div className="stat-card" style={{ '--c': 'var(--green)', '--cs': 'var(--green-soft)' }}>
          <div className="stat-icono">📅</div>
          <div>
            <p className="stat-valor"><NumeroAnimado valor={resumen.hoy} /></p>
            <p className="stat-titulo">Hoy</p>
            <p className="stat-detalle">eventos del día</p>
          </div>
        </div>
        <div className="stat-card" style={{ '--c': 'var(--amber)', '--cs': 'var(--amber-soft)' }}>
          <div className="stat-icono">{resumen.top?.icono ?? '⭐'}</div>
          <div>
            <p className="stat-valor texto">{resumen.top ? resumen.top.nombre : '—'}</p>
            <p className="stat-titulo">Acción más frecuente</p>
            <p className="stat-detalle">{resumen.top ? `${resumen.top.n} veces` : 'sin datos'}</p>
          </div>
        </div>
      </div>

      {/* Búsqueda y filtros */}
      <div style={{ display: 'flex', gap: '10px', marginBottom: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="buscador">
          <span className="lupa">🔍</span>
          <input type="text" placeholder="Buscar por persona, acción o detalle..."
            value={busqueda} onChange={e => { setBusqueda(e.target.value); setLimite(POR_PAGINA) }} />
        </div>
        {hayFiltro && (
          <button onClick={limpiar}
            style={{ background: 'transparent', border: 'none', color: 'var(--primary)', fontSize: '13px', fontWeight: 600 }}>✕ Limpiar filtros</button>
        )}
      </div>
      <div className="chip-fila" style={{ marginBottom: '10px' }}>
        {acciones.map(a => {
          const c = accionConfig[a]
          return (
            <button key={a} className={`chip-x${filtroAccion === a ? ' activo' : ''}`} style={{ '--c': c?.color ?? 'var(--primary)' }} onClick={() => elegirAccion(a)}>
              {c ? `${c.icono} ${c.nombre}` : 'Todas las acciones'} <span className="n">{cuenta('accion', a)}</span>
            </button>
          )
        })}
      </div>
      <div className="chip-fila" style={{ marginBottom: '26px' }}>
        {entidades.map(e => {
          const c = entidadChip[e]
          return (
            <button key={e} className={`chip-x${filtroEntidad === e ? ' activo' : ''}`} style={{ '--c': 'var(--info)' }} onClick={() => elegirEntidad(e)}>
              {c ? `${c.icono} ${c.nombre}` : 'Todas las áreas'} <span className="n">{cuenta('entidad', e)}</span>
            </button>
          )
        })}
      </div>

      {loading ? (
        <p style={{ color: 'var(--text3)', fontSize: '13px' }}>Cargando actividad...</p>
      ) : logsFiltrados.length === 0 ? (
        <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '16px', padding: '48px', textAlign: 'center' }}>
          <p className="rebote" style={{ fontSize: '38px', marginBottom: '8px' }}>🕊️</p>
          <p style={{ color: 'var(--text2)', fontWeight: 600 }}>{hayFiltro ? 'Nada coincide con esos filtros' : 'Todavía no hay actividad registrada'}</p>
          {hayFiltro && <button onClick={limpiar} style={{ marginTop: '10px', background: 'transparent', border: 'none', color: 'var(--primary)', fontWeight: 600, fontSize: '13px' }}>Limpiar filtros</button>}
        </div>
      ) : (
        <div>
          {Object.entries(porDia).map(([dia, items]) => (
            <div key={dia}>
              <div className="act-dia">
                <span className="act-dia-pildora">📅 <span className="t">{etiquetaDia(dia)}</span> <span className="n">{eventosDe(items)} evento{eventosDe(items) === 1 ? '' : 's'}</span></span>
                <span className="act-dia-linea" />
              </div>

              <div className="act-lista">
                {items.map((l, i) => {
                  if (l.grupo) {
                    return <GrupoPlanificacion key={l.id} b={l} i={i} abierto={abiertos.has(l.id)} alternar={alternar} nuevo={l.id === idMasReciente} />
                  }
                  const cfg = accionConfig[l.accion] ?? configPorDefecto
                  const desc = descripcionLegible(l.accion, l.entidad, l.detalle)
                  const ent = entidadChip[l.entidad]
                  const rel = tiempoRelativo(l.creado_en)
                  return (
                    <div key={l.id} className={`act-item${l.id === idMasReciente ? ' nuevo' : ''}`} style={{ '--c': cfg.color, '--cs': cfg.bg, '--i': i }}>
                      <div className="act-nodo" aria-hidden="true">{cfg.icono}</div>
                      <div className="act-tarjeta">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                          <Avatar nombre={l.usuario_nombre} tamano={30} />
                          <p style={{ flex: 1, minWidth: '180px', fontSize: '14px', lineHeight: 1.4 }}>
                            <span style={{ fontWeight: 700 }}>{l.usuario_nombre}</span>
                            {' '}{cfg.texto}{' '}
                            <span style={{ color: cfg.color, fontWeight: 600 }}>{entidadTexto[l.entidad] ?? l.entidad}</span>
                          </p>
                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text2)' }}>{horaDe(l.creado_en)}</p>
                            {rel && <p style={{ fontSize: '11px', color: 'var(--text3)' }}>{rel}</p>}
                          </div>
                        </div>
                        {desc && <p style={{ fontSize: '13px', color: 'var(--text2)', margin: '8px 0 0 40px', lineHeight: 1.45, wordBreak: 'break-word' }}>{desc}</p>}
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', margin: '9px 0 0 40px' }}>
                          <span className="etiqueta" style={{ background: cfg.bg, color: cfg.color }}>{l.accion}</span>
                          {ent && <span className="etiqueta neutra">{ent.icono} {ent.nombre}</span>}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}

          {bloques.length > limite && (
            <div style={{ textAlign: 'center' }}>
              <button onClick={() => setLimite(l => l + POR_PAGINA)}
                style={{ background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--text1)', borderRadius: '99px', padding: '10px 22px', fontSize: '13px', fontWeight: 600 }}>
                Mostrar {Math.min(POR_PAGINA, bloques.length - limite)} más ({bloques.length - limite} restantes)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
