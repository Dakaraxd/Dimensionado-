import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { hoyChile, aYMD } from '../lib/fechas'

export default function Tablero() {
  const { profile } = useAuth()
  const [dias, setDias] = useState([])
  const [ordenesPorFecha, setOrdenesPorFecha] = useState({})
  const [loading, setLoading] = useState(true)
  const [mes, setMes] = useState(() => {
    const hoy = new Date()
    return { year: hoy.getFullYear(), month: hoy.getMonth() }
  })
  const [editando, setEditando] = useState(null)
  const [expandido, setExpandido] = useState(null)
  const [guardando, setGuardando] = useState(false)

  const esAdmin = profile?.rol === 'administrador'
  // El dimensionador no puede leer las órdenes directamente: recibe el calendario por una función de solo lectura
  const esDimensionador = profile?.rol === 'dimensionador'
  // Los datos de contacto de clientes solo los ve quien opera órdenes
  const puedeVerContacto = esAdmin || profile?.rol === 'vendedor'
  const hoy = hoyChile()

  useEffect(() => { fetchDias(); fetchOrdenes() }, [mes, esDimensionador])

  async function fetchDias() {
    setLoading(true)
    // Número de días del mes (lectura puntual de Date, no hay acumulación de drift)
    const diasEnMes = new Date(mes.year, mes.month + 1, 0).getDate()
    const mesStr = String(mes.month + 1).padStart(2, '0')
    const desde = `${mes.year}-${mesStr}-01`
    const hasta = `${mes.year}-${mesStr}-${String(diasEnMes).padStart(2, '0')}`

    let data
    if (esDimensionador) {
      const r = await supabase.rpc('tablero_dimensionador', { p_desde: desde, p_hasta: hasta })
      if (r.error) console.error('Error tablero dimensionador:', r.error)
      data = r.data?.dias ?? []
      agruparOrdenes(r.data?.ordenes ?? [])
    } else {
      data = (await supabase
        .from('vista_dias_mes')
        .select('*')
        .gte('fecha', desde)
        .lte('fecha', hasta)
        .order('fecha')).data
    }

    // Se arma la lista de días por aritmética de enteros (no por setDate() repetido),
    // así ningún cambio de horario de verano puede saltarse el último día del mes.
    const todosDias = []
    for (let dia = 1; dia <= diasEnMes; dia++) {
      const fechaStr = `${mes.year}-${mesStr}-${String(dia).padStart(2, '0')}`
      const planificado = data?.find(p => p.fecha === fechaStr)
      todosDias.push({
        fecha: fechaStr,
        dia,
        dimensionadores: planificado?.dimensionadores ?? null,
        cuota: planificado?.cuota ?? null,
        agendadas: planificado?.agendadas ?? 0,
        cupo_disponible: planificado?.cupo_disponible ?? null,
        id: planificado?.id ?? null
      })
    }
    setDias(todosDias)
    setLoading(false)
  }

  async function fetchOrdenes() {
    if (esDimensionador) return // sus órdenes llegan junto con los días (fetchDias)
    const primerDia = aYMD(new Date(mes.year, mes.month, 1))
    const ultimoDia = aYMD(new Date(mes.year, mes.month + 1, 0))

    const { data, error } = await supabase
      .from('ordenes')
      .select(`
        id,
        cantidad,
        fecha_agendada,
        aprobado_en,
        avisos_whatsapp,
        nota,
        estado,
        nro_boleta,
        vendedor:profiles!vendedor_id(nombre),
        tipo:tipos_plancha!tipo_plancha_id(nombre, medida, categoria)
      `)
      .in('estado', ['pendiente', 'aprobada'])
      .or(`fecha_agendada.gte.${primerDia},aprobado_en.gte.${primerDia}T00:00:00`)
      .lte('fecha_agendada', ultimoDia)
      .order('creado_en', { ascending: true })

    if (error) {
      console.error('Error fetchOrdenes tablero:', error)
      return
    }

    agruparOrdenes(data ?? [])
  }

  function agruparOrdenes(lista) {
    const agrupadas = lista.reduce((acc, o) => {
      const key = o.fecha_agendada
      if (!key) return acc
      if (!acc[key]) acc[key] = []
      acc[key].push(o)
      return acc
    }, {})
    setOrdenesPorFecha(agrupadas)
  }

  async function handleGuardarDim(fecha, dimensionadores) {
    setGuardando(true)
    const { data: existente } = await supabase
      .from('planificacion_dias')
      .select('id')
      .eq('fecha', fecha)
      .maybeSingle()

    if (existente) {
      await supabase.from('planificacion_dias').update({ dimensionadores }).eq('fecha', fecha)
    } else {
      await supabase.from('planificacion_dias').insert({ fecha, dimensionadores, creado_por: profile.id })
    }

    setEditando(null)
    setGuardando(false)
    fetchDias()
  }

  // Quita la planificación de un día (por ejemplo si se agregó por error). Con órdenes agendadas no se permite.
  async function handleQuitarDim(d) {
    if (d.agendadas > 0) {
      alert(`Este día ya tiene ${d.agendadas} planchas agendadas. Mueve o cancela esas órdenes antes de quitar los cupos.`)
      return
    }
    if (!confirm(`¿Quitar los cupos del ${d.dia} (${d.dimensionadores} dimensionador${d.dimensionadores === 1 ? '' : 'es'})? El día quedará sin planificar.`)) return
    setGuardando(true)
    const { error } = await supabase.from('planificacion_dias').delete().eq('fecha', d.fecha)
    setGuardando(false)
    if (error) { alert('No se pudieron quitar los cupos. Intenta de nuevo.'); return }
    setEditando(null)
    fetchDias()
  }

  const nombreMes = new Date(mes.year, mes.month).toLocaleDateString('es-CL', { month: 'long', year: 'numeric' })

  const colorCupo = (d) => {
    if (!d.cuota) return { bg: 'var(--bg3)', border: 'var(--border)', text: 'var(--text3)' }
    if (d.agendadas === 0) return { bg: 'rgba(16,185,129,0.08)', border: 'rgba(16,185,129,0.25)', text: 'var(--green)' }
    if (d.cupo_disponible > 0) return { bg: 'rgba(37,99,235,0.08)', border: 'rgba(37,99,235,0.25)', text: 'var(--info)' }
    if (d.cupo_disponible === 0) return { bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.25)', text: 'var(--amber)' }
    return { bg: 'rgba(239,68,68,0.08)', border: 'rgba(239,68,68,0.25)', text: 'var(--red)' }
  }

  const esPasado = (fecha) => fecha < hoy
  const esHoyFn = (fecha) => fecha === hoy

  return (
    <div style={{ color: 'var(--text1)' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ fontSize: '20px', fontWeight: '500', marginBottom: '4px', textTransform: 'capitalize' }}>
            Planificador — {nombreMes}
          </h2>
          <p style={{ fontSize: '13px', color: 'var(--text3)' }}>Planificación de dimensionadores y órdenes agendadas</p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button onClick={() => setMes(m => { const d = new Date(m.year, m.month - 1); return { year: d.getFullYear(), month: d.getMonth() } })}
            style={{ background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--text2)', borderRadius: '8px', padding: '7px 14px', fontSize: '13px' }}>
            ← Anterior
          </button>
          <button onClick={() => { const hoyD = new Date(); setMes({ year: hoyD.getFullYear(), month: hoyD.getMonth() }) }}
            style={{ background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--primary)', borderRadius: '8px', padding: '7px 14px', fontSize: '13px' }}>
            Hoy
          </button>
          <button onClick={() => setMes(m => { const d = new Date(m.year, m.month + 1); return { year: d.getFullYear(), month: d.getMonth() } })}
            style={{ background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--text2)', borderRadius: '8px', padding: '7px 14px', fontSize: '13px' }}>
            Siguiente →
          </button>
        </div>
      </div>

      {/* Leyenda */}
      <div style={{ display: 'flex', gap: '16px', marginBottom: '16px', flexWrap: 'wrap' }}>
        {[
          { color: 'var(--green)', label: 'Sin órdenes' },
          { color: 'var(--info)', label: 'Con cupo' },
          { color: 'var(--amber)', label: 'Cuota llena' },
          { color: 'var(--red)', label: 'Excedido' },
          { color: 'var(--text3)', label: 'Sin planificar' },
        ].map(l => (
          <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: l.color }} />
            <span style={{ fontSize: '12px', color: 'var(--text3)' }}>{l.label}</span>
          </div>
        ))}
        {/* Leyenda órdenes */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: 'var(--amber)' }} />
          <span style={{ fontSize: '12px', color: 'var(--text3)' }}>Orden pendiente</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: 'var(--green)' }} />
          <span style={{ fontSize: '12px', color: 'var(--text3)' }}>Orden aprobada</span>
        </div>
      </div>

      {/* Días semana header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '6px', marginBottom: '6px' }}>
        {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(d => (
          <div key={d} style={{ textAlign: 'center', fontSize: '11px', color: 'var(--text3)', padding: '4px', fontWeight: '500', textTransform: 'uppercase', letterSpacing: '.04em' }}>
            {d}
          </div>
        ))}
      </div>

      {/* Grilla */}
      {loading ? (
        <p style={{ color: 'var(--text3)', fontSize: '13px' }}>Cargando planificador...</p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '6px' }}>
          {Array.from({ length: (new Date(mes.year, mes.month, 1).getDay() + 6) % 7 }).map((_, i) => (
            <div key={`empty-${i}`} />
          ))}

          {dias.map(d => {
            const colores = colorCupo(d)
            const pasado = esPasado(d.fecha)
            const esHoyDia = esHoyFn(d.fecha)
            const ordenesDelDia = ordenesPorFecha[d.fecha] ?? []
            const pendientes = ordenesDelDia.filter(o => o.estado === 'pendiente')
            const aprobadas = ordenesDelDia.filter(o => o.estado === 'aprobada')
            const tieneOrdenes = ordenesDelDia.length > 0
            const estaExpandido = expandido === d.fecha

            return (
              <div key={d.fecha} className="elevar" style={{
                background: esHoyDia ? 'rgba(227,6,19,0.12)' : pasado ? 'var(--bg3)' : colores.bg,
                border: `1px solid ${esHoyDia ? 'var(--primary)' : tieneOrdenes ? 'rgba(227,6,19,0.35)' : colores.border}`,
                borderRadius: '10px',
                padding: '8px',
                minHeight: '90px',
                opacity: pasado && !esHoyDia ? 0.6 : 1,
                display: 'flex',
                flexDirection: 'column',
                gap: '4px'
              }}>
                {/* Número día */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{
                    fontSize: '14px', fontWeight: '500',
                    color: esHoyDia ? 'var(--primary)' : pasado ? 'var(--text3)' : 'var(--text1)',
                    background: esHoyDia ? 'var(--primary-soft)' : 'transparent',
                    borderRadius: '6px', padding: esHoyDia ? '1px 6px' : '0'
                  }}>
                    {d.dia}
                  </span>
                  {d.dimensionadores && (
                    <span style={{ fontSize: '10px', color: 'var(--text3)' }}>👤×{d.dimensionadores}</span>
                  )}
                </div>

                {/* Cuota */}
                {d.cuota ? (
                  <>
                    <div style={{ fontSize: '11px', color: colores.text, fontWeight: '500' }}>
                      {d.agendadas}/{d.cuota}
                    </div>
                    <div style={{ background: 'var(--bg3)', borderRadius: '99px', height: '3px' }}>
                      <div style={{
                        height: '3px', borderRadius: '99px', background: colores.text,
                        width: `${Math.min(100, (d.agendadas / d.cuota) * 100)}%`
                      }} />
                    </div>
                    <div style={{ fontSize: '10px', color: 'var(--text3)' }}>
                      {d.cupo_disponible > 0 ? `${d.cupo_disponible} libre` : d.cupo_disponible === 0 ? 'Lleno' : `+${Math.abs(d.cupo_disponible)} exceso`}
                    </div>
                  </>
                ) : (
                  !pasado && <span style={{ fontSize: '10px', color: 'var(--text3)' }}>Sin planificar</span>
                )}

                {/* Órdenes del día */}
                {tieneOrdenes && (
                  <div style={{ marginTop: '2px' }}>
                    <button onClick={() => setExpandido(estaExpandido ? null : d.fecha)}
                      style={{
                        background: 'var(--primary-soft)', border: 'none', borderRadius: '6px',
                        padding: '3px 6px', fontSize: '10px', color: 'var(--primary)',
                        cursor: 'pointer', width: '100%', textAlign: 'left', fontWeight: '500'
                      }}>
                      {pendientes.length > 0 && `🕐 ${pendientes.length} pend.`}
                      {pendientes.length > 0 && aprobadas.length > 0 && ' · '}
                      {aprobadas.length > 0 && `✓ ${aprobadas.length} apr.`}
                      {' '}{estaExpandido ? '▲' : '▼'}
                    </button>

                    {estaExpandido && (
                      <div className="entrada" style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        {/* Pendientes */}
                        {pendientes.map(o => (
                          <div key={o.id} style={{
                            background: 'rgba(245,158,11,0.1)',
                            border: '1px solid rgba(245,158,11,0.25)',
                            borderRadius: '6px', padding: '6px 8px',
                            fontSize: '11px'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '2px' }}>
                              <span style={{ background: 'var(--amber-soft)', color: 'var(--amber)', fontSize: '9px', fontWeight: '500', padding: '1px 5px', borderRadius: '99px' }}>Pendiente</span>
                            </div>
                            <div style={{ fontWeight: '500', color: 'var(--text1)', marginBottom: '2px' }}>
                              {o.tipo?.nombre} {o.tipo?.medida}
                            </div>
                            <div style={{ color: 'var(--amber)' }}>{o.cantidad} planchas</div>
                            {puedeVerContacto && o.avisos_whatsapp && <div style={{ color: 'var(--text3)', marginTop: '2px' }}>📲 Aviso por WhatsApp</div>}
                            {o.nota && <div style={{ color: 'var(--text3)' }}>📝 {o.nota}</div>}
                            <div style={{ color: 'var(--text3)', marginTop: '2px' }}>👤 {o.vendedor?.nombre}</div>
                          </div>
                        ))}

                        {/* Aprobadas */}
                        {aprobadas.map(o => (
                          <div key={o.id} style={{
                            background: 'rgba(16,185,129,0.08)',
                            border: '1px solid rgba(16,185,129,0.25)',
                            borderRadius: '6px', padding: '6px 8px',
                            fontSize: '11px'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '2px' }}>
                              <span style={{ background: 'var(--green-soft)', color: 'var(--green)', fontSize: '9px', fontWeight: '500', padding: '1px 5px', borderRadius: '99px' }}>✓ Aprobada</span>
                              {o.nro_boleta && <span style={{ fontSize: '9px', color: 'var(--text3)' }}>#{o.nro_boleta}</span>}
                            </div>
                            <div style={{ fontWeight: '500', color: 'var(--text1)', marginBottom: '2px' }}>
                              {o.tipo?.nombre} {o.tipo?.medida}
                            </div>
                            <div style={{ color: 'var(--green)' }}>{o.cantidad} planchas</div>
                            {puedeVerContacto && o.avisos_whatsapp && <div style={{ color: 'var(--text3)', marginTop: '2px' }}>📲 Aviso por WhatsApp</div>}
                            {o.nota && <div style={{ color: 'var(--text3)' }}>📝 {o.nota}</div>}
                            <div style={{ color: 'var(--text3)', marginTop: '2px' }}>👤 {o.vendedor?.nombre}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Botón asignar dimensionadores */}
                {esAdmin && !pasado && (
                  editando === d.fecha ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px' }}>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        {[1, 2, 3].map(n => (
                          <button key={n} onClick={() => handleGuardarDim(d.fecha, n)} disabled={guardando}
                            style={{
                              flex: 1,
                              background: d.dimensionadores === n ? 'var(--primary)' : 'var(--bg3)',
                              color: d.dimensionadores === n ? '#fff' : 'var(--text2)',
                              border: '1px solid var(--border)', borderRadius: '6px',
                              padding: '3px', fontSize: '12px', fontWeight: '500'
                            }}>
                            {n}
                          </button>
                        ))}
                      </div>
                      {d.id && (
                        <button onClick={() => handleQuitarDim(d)} disabled={guardando}
                          style={{ background: 'transparent', border: '1px solid var(--red)', color: 'var(--red)', borderRadius: '6px', padding: '3px', fontSize: '10px' }}>
                          🗑️ Quitar cupos
                        </button>
                      )}
                      <button onClick={() => setEditando(null)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text3)', fontSize: '10px' }}>
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button onClick={() => setEditando(d.fecha)}
                      style={{
                        background: 'transparent', border: '1px dashed var(--border)',
                        color: 'var(--text3)', borderRadius: '6px', padding: '3px',
                        fontSize: '10px', marginTop: 'auto', cursor: 'pointer'
                      }}>
                      {d.dimensionadores ? 'Editar' : '+ Asignar'}
                    </button>
                  )
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}