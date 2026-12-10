import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { diaDe, horaDe } from '../lib/periodos'
import NumeroAnimado from './NumeroAnimado'

// Inicio del trabajador (vendedor): avance de la meta del año en versión sutil (solo el porcentaje, nunca cifras),
// un resumen de su propia actividad y sus últimas órdenes. `medio` son los accesos rápidos, que van entre ambos bloques.

const card = { background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '14px', padding: '14px 16px' }

const ESTADO = {
  pendiente: { texto: 'En espera', fondo: 'var(--amber-soft)', color: 'var(--amber)' },
  aprobada: { texto: 'Aprobada', fondo: 'var(--green-soft)', color: 'var(--green)' },
  cancelada: { texto: 'Cancelada', fondo: 'var(--bg3)', color: 'var(--text3)' },
}

const fechaCorta = (iso) => { const [a, m, d] = diaDe(iso).split('-'); return `${d}/${m}/${a}` }

function MetaSutil({ pct }) {
  const barra = Math.min(100, Math.max(0, pct))
  return (
    <div className="entrada" style={{ ...card, marginBottom: '14px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px', marginBottom: '8px', flexWrap: 'wrap' }}>
        <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text2)' }}>🎯 Meta del año</p>
        <p style={{ fontSize: '12px', color: 'var(--text3)' }}>{pct >= 100 ? '¡Meta cumplida, gracias equipo! 🏆' : `El equipo lleva un ${pct}%`}</p>
      </div>
      <div style={{ background: 'var(--bg3)', borderRadius: '99px', height: '6px', overflow: 'hidden' }}>
        <div className="meta-barra" role="progressbar" aria-label="Avance de la meta del año" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
          style={{ height: '100%', width: `${barra}%`, borderRadius: '99px', background: pct >= 100 ? 'var(--green)' : 'var(--primary)', opacity: 0.75 }} />
      </div>
    </div>
  )
}

function Mini({ icono, titulo, valor, color }) {
  return (
    <div style={card}>
      <p style={{ fontSize: '12px', color: 'var(--text3)' }}>{icono} {titulo}</p>
      <p style={{ fontSize: '28px', fontWeight: 700, color: color ?? 'var(--text1)', lineHeight: 1.2 }}><NumeroAnimado valor={valor} /></p>
    </div>
  )
}

export default function PanelTrabajador({ pendientes, medio }) {
  const { profile } = useAuth()
  const [pct, setPct] = useState(null)
  const [recientes, setRecientes] = useState(null)
  const [mesPropio, setMesPropio] = useState([])

  useEffect(() => {
    if (!profile?.id) return
    let vivo = true
    ;(async () => {
      const ahora = new Date()
      // Desde un día antes del 1 para cubrir la diferencia horaria; se afina abajo por fecha de Chile
      const desde = new Date(ahora.getFullYear(), ahora.getMonth(), 1 - 1).toISOString()
      const [m, r, a] = await Promise.all([
        supabase.rpc('meta_avance_porcentaje'),
        supabase.from('ordenes')
          .select('id, cantidad, estado, creado_en, nro_boleta, cliente_nombre, tipo:tipos_plancha!tipo_plancha_id(nombre, medida)')
          .eq('vendedor_id', profile.id).order('creado_en', { ascending: false }).limit(5),
        supabase.from('ordenes').select('cantidad, aprobado_en')
          .eq('vendedor_id', profile.id).eq('estado', 'aprobada').gte('aprobado_en', desde),
      ])
      if (!vivo) return
      // Si algo no está disponible (por ejemplo la base aún no tiene la función), ese bloque simplemente no se muestra
      setPct(m.error ? null : (m.data?.avance_pct ?? null))
      setRecientes(r.error ? [] : (r.data ?? []))
      setMesPropio(a.error ? [] : (a.data ?? []))
    })()
    return () => { vivo = false }
  }, [profile?.id])

  const hoy = diaDe(new Date().toISOString())
  const mes = hoy.slice(0, 7)
  const delMes = mesPropio.filter(o => o.aprobado_en && diaDe(o.aprobado_en).slice(0, 7) === mes)
  const planchasMes = delMes.reduce((s, o) => s + (o.cantidad ?? 0), 0)
  const planchasHoy = delMes.filter(o => diaDe(o.aprobado_en) === hoy).reduce((s, o) => s + (o.cantidad ?? 0), 0)

  return (
    <div>
      {pct !== null && <MetaSutil pct={pct} />}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', marginBottom: '20px' }} aria-label="Tu actividad">
        <Mini icono="🕐" titulo="Órdenes en espera" valor={pendientes} color={pendientes > 0 ? 'var(--amber)' : undefined} />
        <Mini icono="🟫" titulo="Tus planchas hoy" valor={planchasHoy} color="var(--primary)" />
        <Mini icono="📆" titulo="Tus planchas este mes" valor={planchasMes} />
      </div>

      {medio}

      <div style={{ marginTop: '24px' }}>
        <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text2)', marginBottom: '10px' }}>Tus últimas órdenes</p>
        {recientes === null && <p style={{ fontSize: '13px', color: 'var(--text3)' }}>Cargando…</p>}
        {recientes !== null && recientes.length === 0 && (
          <div style={{ ...card, textAlign: 'center', color: 'var(--text3)', fontSize: '13px' }}>Todavía no has hecho órdenes. Cuando hagas una, aparecerá aquí.</div>
        )}
        {recientes !== null && recientes.length > 0 && (
          <div style={{ ...card, padding: '4px 16px' }}>
            {recientes.map((o, i) => {
              const e = ESTADO[o.estado] ?? ESTADO.cancelada
              return (
                <div key={o.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', padding: '10px 0', borderTop: i === 0 ? 'none' : '1px solid var(--border)' }}>
                  <div style={{ minWidth: 0 }}>
                    <p style={{ fontSize: '14px', fontWeight: 600 }}>{o.cliente_nombre || 'Sin nombre'}</p>
                    <p style={{ fontSize: '12px', color: 'var(--text3)' }}>
                      🟫 {o.cantidad} × {o.tipo?.nombre} {o.tipo?.medida ?? ''}{o.nro_boleta ? ` · Boleta ${o.nro_boleta}` : ''}
                    </p>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className="etiqueta" style={{ background: e.fondo, color: e.color }}>{e.texto}</span>
                    <p style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '3px' }}>{fechaCorta(o.creado_en)} · {horaDe(o.creado_en)}</p>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
