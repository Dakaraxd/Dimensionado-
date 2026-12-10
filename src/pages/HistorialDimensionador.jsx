import { useState, useEffect, useCallback, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { diaDe, horaDe, etiquetaDia } from '../lib/periodos'
import NumeroAnimado from '../components/NumeroAnimado'

// Historial del dimensionador: solo las órdenes que ya se entregaron (retiradas). Es solo lectura:
// no se puede cambiar nada desde aquí. Sin teléfonos y con el RUT parcial, igual que la pantalla principal.

const card = { background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '14px', padding: '18px' }
const btnSec = { background: 'var(--bg3)', color: 'var(--text1)', border: '1px solid var(--border)', borderRadius: '10px', padding: '12px 20px', fontSize: '15px', fontWeight: 500 }
const rejilla = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '12px', alignItems: 'start' }

const PERIODOS = [
  { dias: 7, label: 'Últimos 7 días' },
  { dias: 30, label: 'Últimos 30 días' },
  { dias: 90, label: 'Últimos 90 días' },
]

const fechaCorta = (ymd) => { const [a, m, d] = ymd.split('-'); return `${d}/${m}/${a}` }
// "a las 06:24 p. m." si fue ese día; si no, con la fecha
const cuando = (iso, base) => (diaDe(iso) === base ? `a las ${horaDe(iso)}` : `el ${fechaCorta(diaDe(iso))} a las ${horaDe(iso)}`)

export default function HistorialDimensionador() {
  const [dias, setDias] = useState(30)
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [soloMias, setSoloMias] = useState(false)
  const [busqueda, setBusqueda] = useState('')
  const [ahora] = useState(() => Date.now()) // hora fija al abrir la vista

  const cargar = useCallback(async (d) => {
    setError('')
    const { data, error: e } = await supabase.rpc('historial_entregadas_dimensionador', { p_dias: d })
    if (e) { setError('No se pudo cargar el historial. Revisa tu conexión e intenta de nuevo.'); return }
    setDatos(data ?? [])
  }, [])

  useEffect(() => {
    const t = setTimeout(() => cargar(dias), 0)
    return () => clearTimeout(t)
  }, [dias, cargar])

  const q = busqueda.trim().toLowerCase()
  const filtradas = useMemo(() => (datos ?? []).filter(o =>
    (!soloMias || o.es_mia) &&
    (!q || [o.cliente_nombre, o.nro_boleta, o.plancha, o.medida].some(v => (v ?? '').toLowerCase().includes(q)))
  ), [datos, soloMias, q])

  const resumen = useMemo(() => {
    const lista = datos ?? []
    const hoy = diaDe(new Date(ahora).toISOString())
    const hace7 = ahora - 7 * 86400000
    return {
      hoy: lista.filter(o => diaDe(o.retirada_en) === hoy).length,
      semana: lista.filter(o => new Date(o.retirada_en).getTime() >= hace7).length,
      planchas: lista.reduce((s, o) => s + (o.cantidad ?? 0), 0),
      mias: lista.filter(o => o.es_mia).length,
    }
  }, [datos, ahora])

  const porDia = useMemo(() => {
    const g = {}
    for (const o of filtradas) (g[diaDe(o.retirada_en)] ??= []).push(o)
    return Object.entries(g)
  }, [filtradas])

  const hayFiltro = soloMias || q !== ''

  return (
    <main style={{ maxWidth: '1120px', margin: '0 auto', padding: '20px 16px 48px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {error && (
        <div style={{ ...card, borderColor: 'var(--red)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <p style={{ fontSize: '13px', color: 'var(--red)' }}>{error}</p>
          <button onClick={() => cargar(dias)} style={btnSec}>Reintentar</button>
        </div>
      )}

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px' }} aria-label="Resumen de entregas">
        <div style={card}>
          <p style={{ fontSize: '12px', color: 'var(--text3)' }}>📦 Entregadas hoy</p>
          <p style={{ fontSize: '36px', fontWeight: 700, color: 'var(--green)' }}><NumeroAnimado valor={resumen.hoy} /></p>
        </div>
        <div style={card}>
          <p style={{ fontSize: '12px', color: 'var(--text3)' }}>🗓️ Últimos 7 días</p>
          <p style={{ fontSize: '36px', fontWeight: 700 }}><NumeroAnimado valor={resumen.semana} /></p>
        </div>
        <div style={card}>
          <p style={{ fontSize: '12px', color: 'var(--text3)' }}>🟫 Planchas entregadas</p>
          <p style={{ fontSize: '36px', fontWeight: 700, color: 'var(--primary)' }}><NumeroAnimado valor={resumen.planchas} /></p>
          <p style={{ fontSize: '11px', color: 'var(--text3)' }}>en los {dias} días</p>
        </div>
      </section>

      <section aria-label="Historial de entregas">
        <h2 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '4px' }}>Historial de entregas</h2>
        <p style={{ fontSize: '13px', color: 'var(--text3)', marginBottom: '14px' }}>
          Las órdenes que ya se entregaron al cliente. Aquí solo se consulta: no se puede cambiar nada.
        </p>

        <div style={{ display: 'flex', gap: '10px', marginBottom: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="buscador">
            <span className="lupa">🔍</span>
            <input type="text" placeholder="Buscar por cliente, boleta o plancha..." value={busqueda} onChange={e => setBusqueda(e.target.value)} />
          </div>
          {hayFiltro && (
            <button onClick={() => { setBusqueda(''); setSoloMias(false) }}
              style={{ background: 'transparent', border: 'none', color: 'var(--primary)', fontSize: '13px', fontWeight: 600 }}>✕ Limpiar filtros</button>
          )}
        </div>
        <div className="chip-fila" style={{ marginBottom: '8px' }}>
          {PERIODOS.map(p => (
            <button key={p.dias} className={`chip-x${dias === p.dias ? ' activo' : ''}`} style={{ '--c': 'var(--info)' }} onClick={() => { setDatos(null); setDias(p.dias) }}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="chip-fila" style={{ marginBottom: '22px' }}>
          <button className={`chip-x${!soloMias ? ' activo' : ''}`} style={{ '--c': 'var(--primary)' }} onClick={() => setSoloMias(false)}>
            Todas <span className="n">{(datos ?? []).length}</span>
          </button>
          <button className={`chip-x${soloMias ? ' activo' : ''}`} style={{ '--c': 'var(--green)' }} onClick={() => setSoloMias(true)}>
            ✅ Las que preparé yo <span className="n">{resumen.mias}</span>
          </button>
        </div>

        {datos === null && !error && <p style={{ fontSize: '13px', color: 'var(--text3)' }}>Cargando…</p>}
        {datos !== null && filtradas.length === 0 && (
          <div style={{ ...card, textAlign: 'center', padding: '40px' }}>
            <p className="rebote" style={{ fontSize: '34px', marginBottom: '8px' }}>📦</p>
            <p style={{ color: 'var(--text2)', fontWeight: 600 }}>
              {hayFiltro ? 'Nada coincide con esos filtros' : `Todavía no hay entregas en los últimos ${dias} días`}
            </p>
          </div>
        )}

        {porDia.map(([dia, ordenes]) => (
          <div key={dia}>
            <div className="act-dia">
              <span className="act-dia-pildora">📅 <span className="t">{etiquetaDia(dia)}</span> <span className="n">{ordenes.length} entrega{ordenes.length === 1 ? '' : 's'}</span></span>
              <span className="act-dia-linea" />
            </div>
            <div style={{ ...rejilla, marginBottom: '22px' }}>
              {ordenes.map(o => (
                <div key={o.id} className="entrada" style={card}>
                  <p style={{ fontSize: '16px', fontWeight: 600 }}>{o.cliente_nombre}</p>
                  <p style={{ fontSize: '13px', color: 'var(--text3)' }}>RUT {o.cliente_rut_enmascarado ?? '—'}{o.nro_boleta ? ` · Boleta ${o.nro_boleta}` : ''}</p>
                  <p style={{ fontSize: '14px', marginTop: '6px' }}>🟫 {o.cantidad} × {o.plancha} {o.medida ?? ''}</p>
                  <div style={{ fontSize: '12px', color: 'var(--text3)', marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    {o.aprobado_en && <span>🧾 Aprobada {cuando(o.aprobado_en, dia)}</span>}
                    {o.lista_en && <span>✅ Lista {cuando(o.lista_en, dia)}</span>}
                    <span style={{ color: 'var(--green)', fontWeight: 600 }}>📦 Entregada {cuando(o.retirada_en, dia)}</span>
                  </div>
                  {o.preparado_por && (
                    <p style={{ fontSize: '11px', marginTop: '10px' }}>
                      <span className="etiqueta" style={{ background: o.es_mia ? 'var(--green-soft)' : 'var(--bg3)', color: o.es_mia ? 'var(--green)' : 'var(--text3)' }}>
                        ✂️ {o.es_mia ? 'La preparaste tú' : `Preparó ${o.preparado_por}`}
                      </span>
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>
    </main>
  )
}
