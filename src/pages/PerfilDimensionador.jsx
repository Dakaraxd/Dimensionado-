import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { leerError } from '../lib/cuentas'
import { hoyChile } from '../lib/fechas'
import NumeroAnimado from '../components/NumeroAnimado'
import HistorialDimensionador from './HistorialDimensionador'
import Tablero from './Tablero'

// Perfil del dimensionador: una sola pantalla, sin menú. Ve cuántas planchas se vendieron hoy, las órdenes con cortes
// que le toca preparar y, cuando las termina, avisa al cliente con un botón. No ve teléfonos ni RUT completos.

const card = { background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '14px', padding: '18px' }
const btnGrande = { background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: '10px', padding: '12px 20px', fontSize: '15px', fontWeight: 600 }
// Las órdenes se acomodan una al lado de la otra (en el celular, de a una)
const rejilla = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '12px', alignItems: 'start' }
const btnSec = { background: 'var(--bg3)', color: 'var(--text1)', border: '1px solid var(--border)', borderRadius: '10px', padding: '12px 20px', fontSize: '15px', fontWeight: 500 }

const fechaCorta = (ymd) => {
  if (!ymd) return ''
  const [a, m, d] = ymd.split('-')
  return `${d}/${m}/${a}`
}
const hora = (iso) => new Date(iso).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Santiago' })

// "a las 06:24 p. m." si fue hoy; si no, con la fecha ("el 04/12/2026 a las 09:23 p. m.")
const diaChile = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' })
const cuando = (iso, hoy) => (diaChile(iso) === hoy ? `a las ${hora(iso)}` : `el ${fechaCorta(diaChile(iso))} a las ${hora(iso)}`)

function etiquetaDia(ymd, hoy) {
  if (ymd === hoy) return { texto: 'Hoy', color: 'var(--green)' }
  if (ymd < hoy) return { texto: `Atrasada · ${fechaCorta(ymd)}`, color: 'var(--red)' }
  return { texto: fechaCorta(ymd), color: 'var(--text3)' }
}

export default function PerfilDimensionador() {
  const { profile, signOut } = useAuth()
  const [resumen, setResumen] = useState(null)
  const [ordenes, setOrdenes] = useState(null)
  const [retiradas, setRetiradas] = useState([]) // retiradas de los últimos 3 días (se pueden deshacer)
  const [verRetiradas, setVerRetiradas] = useState(false)
  const [vista, setVista] = useState('ordenes') // 'ordenes' (lo de siempre) | 'planificador' | 'historial' (ambos solo consulta)
  const [errorCarga, setErrorCarga] = useState('')
  const [accion, setAccion] = useState(null) // { id, tipo: 'avisar' | 'retirar' | 'deshacer', fase: 'confirmar' | 'enviando' }
  const [mensajes, setMensajes] = useState({}) // resultado de la última acción por orden
  const hoy = hoyChile()

  const cargar = useCallback(async () => {
    const [r, o, rt] = await Promise.all([supabase.rpc('resumen_dimensionador'), supabase.rpc('ordenes_dimensionador'), supabase.rpc('ordenes_retiradas_dimensionador')])
    if (r.error || o.error) { setErrorCarga('No se pudieron cargar tus órdenes. Revisa tu conexión e intenta de nuevo.'); return }
    setErrorCarga('')
    setResumen(r.data?.[0] ?? { planchas_vendidas_hoy: 0, ordenes_en_espera: 0, ordenes_avisadas_hoy: 0 })
    setOrdenes(o.data ?? [])
    setRetiradas(rt.error ? [] : (rt.data ?? [])) // si falla, solo se oculta la lista de retiradas
  }, [])

  // Se actualiza sola cada minuto y al volver a la pestaña
  useEffect(() => {
    const inicio = setTimeout(cargar, 0)
    const cada = setInterval(cargar, 60000)
    const alVolver = () => { if (document.visibilityState === 'visible') cargar() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearTimeout(inicio); clearInterval(cada); document.removeEventListener('visibilitychange', alVolver) }
  }, [cargar])

  async function avisar(o) {
    setAccion({ id: o.id, tipo: 'avisar', fase: 'enviando' })
    setMensajes(m => ({ ...m, [o.id]: null }))
    const { data, error } = await supabase.functions.invoke('avisar-orden', { body: { orden_id: o.id } })
    if (error) {
      const e = await leerError(error, 'No se pudo avisar al cliente. Intenta de nuevo.')
      setMensajes(m => ({ ...m, [o.id]: { tipo: 'error', texto: e.error } }))
    } else {
      setMensajes(m => ({ ...m, [o.id]: { tipo: 'ok', texto: data?.avisado ? 'Aviso enviado por WhatsApp ✅' : 'Orden marcada como lista ✅' } }))
    }
    setAccion(null)
    cargar()
  }

  async function retirar(o) {
    setAccion({ id: o.id, tipo: 'retirar', fase: 'enviando' })
    const { error } = await supabase.rpc('marcar_orden_retirada', { p_orden: o.id })
    setMensajes(m => ({ ...m, [o.id]: error ? { tipo: 'error', texto: 'No se pudo marcar como retirada. Intenta de nuevo.' } : null }))
    setAccion(null)
    cargar()
  }

  async function deshacer(o) {
    setAccion({ id: o.id, tipo: 'deshacer', fase: 'enviando' })
    const { error } = await supabase.rpc('deshacer_retiro', { p_orden: o.id })
    setMensajes(m => ({ ...m, [o.id]: error ? { tipo: 'error', texto: 'No se pudo deshacer el retiro. Intenta de nuevo.' } : { tipo: 'ok', texto: 'La orden volvió a la lista ✅' } }))
    setAccion(null)
    cargar()
  }

  const porPreparar = (ordenes ?? []).filter(o => !o.lista_en)
  const listas = (ordenes ?? []).filter(o => o.lista_en)

  // Una orden lista cuyo aviso falló (acepta el aviso pero no salió) se puede reintentar
  const avisoPendiente = (o) => o.acepta_aviso && !o.avisado_en
  // Días (calendario de Chile) desde que quedó lista, para recordar que hay que marcarla como retirada
  const diasEnEspera = (o) => {
    const dia = new Date(o.lista_en).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' })
    return Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${dia}T12:00:00Z`)) / 86400000)
  }

  function Detalle({ o }) {
    const dia = etiquetaDia(o.fecha_agendada, hoy)
    return (
      <div style={{ minWidth: 0 }}>
        <p style={{ fontSize: '16px', fontWeight: 600 }}>{o.cliente_nombre}</p>
        <p style={{ fontSize: '13px', color: 'var(--text3)' }}>RUT {o.cliente_rut_enmascarado ?? '—'}{o.nro_boleta ? ` · Boleta ${o.nro_boleta}` : ''}</p>
        <p style={{ fontSize: '14px', marginTop: '6px' }}>
          🟫 {o.cantidad} × {o.plancha} {o.medida ?? ''}
        </p>
        {o.aprobado_en && <p style={{ fontSize: '12px', color: 'var(--text3)', marginTop: '3px' }}>🧾 Aprobada {cuando(o.aprobado_en, hoy)}</p>}
        <p style={{ fontSize: '12px', marginTop: '4px' }}>
          <span style={{ color: dia.color, fontWeight: 600 }}>📅 {dia.texto}</span>
          <span style={{ color: 'var(--text3)' }}> · {o.acepta_aviso ? '📲 Aceptó aviso por WhatsApp' : 'Sin aviso por WhatsApp'}</span>
        </p>
      </div>
    )
  }

  function Mensaje({ id }) {
    const m = mensajes[id]
    if (!m) return null
    return <p style={{ fontSize: '13px', marginTop: '10px', color: m.tipo === 'ok' ? 'var(--green)' : 'var(--red)' }} role="status">{m.texto}</p>
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', color: 'var(--text1)' }}>
      <header style={{ background: 'var(--bg2)', borderBottom: '1px solid var(--border)', padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <img src="/logo-sodimac.png" alt="Sodimac" style={{ height: '36px', width: 'auto' }} />
          <div>
            <p style={{ fontSize: '15px', fontWeight: 700, lineHeight: 1.2 }}>Hola, {profile?.nombre}</p>
            <p style={{ fontSize: '12px', color: 'var(--text3)' }}>Perfil dimensionador</p>
          </div>
        </div>
        <button onClick={signOut} style={{ background: 'transparent', border: '1px solid var(--border)', color: 'var(--red)', borderRadius: '8px', padding: '8px 14px', fontSize: '13px', fontWeight: 500 }}>
          Cerrar sesión
        </button>
      </header>

      <nav className="chip-fila" aria-label="Vistas" style={{ maxWidth: '1120px', margin: '0 auto', padding: '16px 16px 0' }}>
        <button className={`chip-x${vista === 'ordenes' ? ' activo' : ''}`} style={{ '--c': 'var(--primary)' }} onClick={() => setVista('ordenes')}>
          ✂️ Mis órdenes
        </button>
        <button className={`chip-x${vista === 'historial' ? ' activo' : ''}`} style={{ '--c': 'var(--info)' }} onClick={() => setVista('historial')}>
          📊 Historial de entregas
        </button>
        <button className={`chip-x${vista === 'planificador' ? ' activo' : ''}`} style={{ '--c': 'var(--green)' }} onClick={() => setVista('planificador')}>
          📅 Planificador
        </button>
      </nav>

      {vista === 'planificador' ? <main style={{ maxWidth: '1120px', margin: '0 auto', padding: '20px 16px 48px' }}><Tablero /></main> : vista === 'historial' ? <HistorialDimensionador /> : <main style={{ maxWidth: '1120px', margin: '0 auto', padding: '20px 16px 48px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {errorCarga && (
          <div style={{ ...card, borderColor: 'var(--red)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
            <p style={{ fontSize: '13px', color: 'var(--red)' }}>{errorCarga}</p>
            <button onClick={cargar} style={btnSec}>Reintentar</button>
          </div>
        )}

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px' }} aria-label="Resumen del día">
          <div style={card}>
            <p style={{ fontSize: '12px', color: 'var(--text3)' }}>🟫 Planchas vendidas hoy</p>
            <p style={{ fontSize: '36px', fontWeight: 700, color: 'var(--primary)' }}><NumeroAnimado valor={Number(resumen?.planchas_vendidas_hoy ?? 0)} /></p>
          </div>
          <div style={card}>
            <p style={{ fontSize: '12px', color: 'var(--text3)' }}>✂️ Por preparar</p>
            <p style={{ fontSize: '36px', fontWeight: 700 }}><NumeroAnimado valor={Number(resumen?.ordenes_en_espera ?? 0)} /></p>
          </div>
          <div style={card}>
            <p style={{ fontSize: '12px', color: 'var(--text3)' }}>✅ Listas hoy</p>
            <p style={{ fontSize: '36px', fontWeight: 700, color: 'var(--green)' }}><NumeroAnimado valor={Number(resumen?.ordenes_avisadas_hoy ?? 0)} /></p>
          </div>
        </section>

        <section aria-label="Órdenes por preparar">
          <h2 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '4px' }}>Órdenes por preparar</h2>
          <p style={{ fontSize: '13px', color: 'var(--text3)', marginBottom: '12px' }}>
            Corta las planchas, compara tu hoja con estos datos y, cuando coincidan, avisa al cliente.
          </p>
          {ordenes === null && !errorCarga && <p style={{ fontSize: '13px', color: 'var(--text3)' }}>Cargando…</p>}
          {ordenes !== null && porPreparar.length === 0 && (
            <div style={{ ...card, textAlign: 'center', color: 'var(--text3)', fontSize: '14px' }}>No tienes órdenes pendientes. 🎉</div>
          )}
          <div style={rejilla}>
            {porPreparar.map(o => {
              const activa = accion?.id === o.id
              return (
                <div key={o.id} style={card}>
                  <Detalle o={o} />
                  {activa && accion.fase === 'confirmar' && accion.tipo === 'avisar' ? (
                    <div style={{ marginTop: '14px', background: 'var(--bg3)', borderRadius: '10px', padding: '14px' }}>
                      <p style={{ fontSize: '14px', fontWeight: 600, marginBottom: '10px' }}>
                        {o.acepta_aviso ? `¿Los datos de tu hoja coinciden? Se le enviará el WhatsApp a ${o.cliente_nombre}.` : '¿Los datos de tu hoja coinciden? La orden quedará lista (no se envía mensaje).'}
                      </p>
                      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                        <button onClick={() => avisar(o)} style={btnGrande}>{o.acepta_aviso ? 'Sí, avisar' : 'Sí, dejar lista'}</button>
                        <button onClick={() => setAccion(null)} style={btnSec}>Cancelar</button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => setAccion({ id: o.id, tipo: 'avisar', fase: 'confirmar' })}
                      disabled={!!accion}
                      style={{ ...btnGrande, marginTop: '14px', width: '100%', opacity: accion ? 0.6 : 1 }}>
                      {activa && accion.fase === 'enviando' ? 'Enviando…' : o.acepta_aviso ? '📲 Avisar por WhatsApp' : '✅ Marcar como lista'}
                    </button>
                  )}
                  <Mensaje id={o.id} />
                </div>
              )
            })}
          </div>
        </section>

        {listas.length > 0 && (
          <section aria-label="Listas para retirar">
            <h2 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '4px' }}>Listas para retirar ({listas.length})</h2>
            <p style={{ fontSize: '13px', color: 'var(--text3)', marginBottom: '12px' }}>
              Cuando el cliente venga a buscar sus planchas, márcala como retirada. Con eso se borra su teléfono.
            </p>
            <div style={rejilla}>
              {listas.map(o => {
                const activa = accion?.id === o.id
                return (
                  <div key={o.id} style={card}>
                    <Detalle o={o} />
                    <p style={{ fontSize: '12px', marginTop: '8px', color: avisoPendiente(o) ? 'var(--amber)' : 'var(--green)', fontWeight: 600 }}>
                      {o.avisado_en ? `📲 Aviso enviado a las ${hora(o.avisado_en)}` : avisoPendiente(o) ? '⚠️ El aviso no salió: reintenta' : `✅ Lista a las ${hora(o.lista_en)}`}
                    </p>
                    {diasEnEspera(o) >= 7 && (
                      <p style={{ fontSize: '12px', marginTop: '6px', color: 'var(--amber)', fontWeight: 600 }}>
                        ⏳ Lleva {diasEnEspera(o)} días lista. Si ya la retiraron, márcala como retirada.
                      </p>
                    )}
                    <div style={{ display: 'flex', gap: '10px', marginTop: '12px', flexWrap: 'wrap' }}>
                      {avisoPendiente(o) && (
                        <button onClick={() => avisar(o)} disabled={!!accion} style={{ ...btnGrande, opacity: accion ? 0.6 : 1 }}>
                          {activa && accion.tipo === 'avisar' ? 'Enviando…' : '📲 Reintentar aviso'}
                        </button>
                      )}
                      {activa && accion.fase === 'confirmar' && accion.tipo === 'retirar' ? (
                        <>
                          <button onClick={() => retirar(o)} style={btnGrande}>Sí, la retiró</button>
                          <button onClick={() => setAccion(null)} style={btnSec}>Cancelar</button>
                        </>
                      ) : (
                        <button onClick={() => setAccion({ id: o.id, tipo: 'retirar', fase: 'confirmar' })} disabled={!!accion} style={{ ...btnSec, opacity: accion ? 0.6 : 1 }}>
                          {activa && accion.tipo === 'retirar' ? 'Guardando…' : '📦 Marcar como retirada'}
                        </button>
                      )}
                    </div>
                    <Mensaje id={o.id} />
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {retiradas.length > 0 && (
          <section aria-label="Retiradas recientes">
            <button onClick={() => setVerRetiradas(v => !v)} aria-expanded={verRetiradas}
              style={{ ...btnSec, width: '100%', textAlign: 'left', display: 'flex', justifyContent: 'space-between' }}>
              <span>📦 Retiradas recientes ({retiradas.length})</span><span>{verRetiradas ? '▴' : '▾'}</span>
            </button>
            {verRetiradas && (
              <div className="entrada" style={{ marginTop: '12px' }}>
                <p style={{ fontSize: '13px', color: 'var(--text3)', marginBottom: '12px' }}>
                  Si marcaste una por error, puedes deshacerlo durante 3 días. El teléfono del cliente ya se borró, así que no recibirá aviso por WhatsApp.
                </p>
                <div style={rejilla}>
                  {retiradas.map(o => {
                    const activa = accion?.id === o.id
                    return (
                      <div key={o.id} style={card}>
                        <p style={{ fontSize: '15px', fontWeight: 600 }}>{o.cliente_nombre}</p>
                        <p style={{ fontSize: '13px', color: 'var(--text3)' }}>
                          🟫 {o.cantidad} × {o.plancha} {o.medida ?? ''}{o.nro_boleta ? ` · Boleta ${o.nro_boleta}` : ''}
                        </p>
                        <p style={{ fontSize: '12px', color: 'var(--text3)', marginTop: '3px' }}>
                          📦 Retirada {cuando(o.retirada_en, hoy)}{o.aprobado_en ? ` · 🧾 Aprobada ${cuando(o.aprobado_en, hoy)}` : ''}
                        </p>
                        <div style={{ display: 'flex', gap: '10px', marginTop: '10px', flexWrap: 'wrap' }}>
                          {activa && accion.fase === 'confirmar' ? (
                            <>
                              <button onClick={() => deshacer(o)} style={btnGrande}>Sí, deshacer</button>
                              <button onClick={() => setAccion(null)} style={btnSec}>Cancelar</button>
                            </>
                          ) : (
                            <button onClick={() => setAccion({ id: o.id, tipo: 'deshacer', fase: 'confirmar' })} disabled={!!accion} style={{ ...btnSec, opacity: accion ? 0.6 : 1 }}>
                              {activa && accion.fase === 'enviando' ? 'Guardando…' : '↩ Deshacer retiro'}
                            </button>
                          )}
                        </div>
                        <Mensaje id={o.id} />
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </section>
        )}
      </main>}
    </div>
  )
}
