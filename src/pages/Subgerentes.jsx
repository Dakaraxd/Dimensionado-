import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { registrarLog } from '../lib/logger'
import { Avatar } from '../components/CuentasRapidas'
import NumeroAnimado from '../components/NumeroAnimado'
import { ROL_NOMBRE as ROLES, ROL_ICONO as ICONO_ROL, ROL_COLOR as rolColor } from '../lib/roles'
import { listarCuentasSubgerente, cambiarEstadoSubgerente, cambiarEstadoCuenta } from '../lib/autorizacion'

const label = { display: 'block', fontSize: '12px', color: 'var(--text3)', marginBottom: '6px' }

// Solo para subgerentes: crean las cuentas de subgerente y activan/desactivan las cuentas de cualquier rol.
// Mismo diseño que la pantalla de Usuarios del administrador.
export default function Subgerentes() {
  const { user } = useAuth()
  const [cuentas, setCuentas] = useState([])
  const [clavesCreadas, setClavesCreadas] = useState(new Set()) // subgerentes que ya crearon su clave de stock
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [exito, setExito] = useState('')
  const [mostrarForm, setMostrarForm] = useState(false)
  const [form, setForm] = useState({ nombre: '', email: '', password: '' })
  const [creando, setCreando] = useState(false)
  const [errorForm, setErrorForm] = useState('')

  async function cargar() {
    const [r, todas] = await Promise.all([
      listarCuentasSubgerente(),
      supabase.from('profiles').select('id, nombre, email, rol, activo, creado_en').order('creado_en', { ascending: false }),
    ])
    setClavesCreadas(new Set(r.subgerentes.filter(s => s.tiene_clave).map(s => s.id)))
    setCuentas(todas.data ?? [])
    if (r.error) setError(r.error)
    else if (todas.error) setError('No se pudieron cargar las cuentas.')
    setCargando(false)
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { cargar() }, [])

  async function crear(e) {
    e.preventDefault()
    setErrorForm('')
    setExito('')
    if (form.password.length < 8) { setErrorForm('La contraseña debe tener al menos 8 caracteres'); return }
    setCreando(true)
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) { setErrorForm('Tu sesión expiró. Vuelve a iniciar sesión.'); setCreando(false); return }
    let resultado
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/crear-usuario`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ ...form, rol: 'subgerente' }),
      })
      resultado = res.ok ? await res.json() : { ok: false, error: `Error del servidor (${res.status})` }
    } catch {
      resultado = { ok: false, error: 'No se pudo conectar con el servidor' }
    }
    setCreando(false)
    if (!resultado.ok) { setErrorForm(resultado.error ?? 'Error al crear la cuenta'); return }
    await registrarLog({ accion: 'CREAR', entidad: 'usuario', detalle: { nombre: form.nombre, email: form.email, rol: 'subgerente' } })
    setExito(`Cuenta de ${form.nombre} creada. Debe iniciar sesión y crear su clave de stock.`)
    setForm({ nombre: '', email: '', password: '' })
    setMostrarForm(false)
    cargar()
  }

  async function cambiarEstado(c) {
    const activa = c.activo !== false
    if (activa && !confirm(`¿Desactivar la cuenta de ${c.nombre}? Perderá el acceso a los datos de inmediato y no podrá volver a entrar hasta que la actives de nuevo.`)) return
    setError('')
    setExito('')
    const res = c.rol === 'subgerente' ? await cambiarEstadoSubgerente(c.id, !activa) : await cambiarEstadoCuenta(c.id, !activa)
    if (res.error) { setError(res.error); return }
    setExito(`Cuenta de ${c.nombre} ${activa ? 'desactivada' : 'activada'}`)
    cargar()
  }

  const totalActivas = cuentas.filter(c => c.activo !== false).length
  const porRol = (r) => cuentas.filter(c => c.rol === r).length

  return (
    <div style={{ color: 'var(--text1)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ fontSize: '22px', fontWeight: '700', marginBottom: '2px' }}>Cuentas</h2>
          <p style={{ fontSize: '13px', color: 'var(--text3)' }}>{cuentas.length} cuentas registradas. Solo un subgerente crea cuentas de subgerente, y puedes activar o desactivar las de todos los roles.</p>
        </div>
        <button onClick={() => { setMostrarForm(!mostrarForm); setErrorForm(''); setExito('') }}
          style={{ background: mostrarForm ? 'var(--bg3)' : 'var(--primary)', color: mostrarForm ? 'var(--text2)' : '#fff', border: 'none', borderRadius: '8px', padding: '8px 16px', fontSize: '13px', fontWeight: '500' }}>
          {mostrarForm ? 'Cancelar' : '+ Nuevo subgerente'}
        </button>
      </div>

      <div className="stat-grid">
        {[
          { icono: '👥', titulo: 'Cuentas', valor: cuentas.length, detalle: `${totalActivas} activas`, color: 'var(--primary)', soft: 'var(--primary-soft)' },
          { icono: '🛡️', titulo: 'Administradores', valor: porRol('administrador'), detalle: 'gestionan la tienda', color: 'var(--purple)', soft: 'var(--purple-soft)' },
          { icono: '🛒', titulo: 'Trabajadores', valor: porRol('vendedor'), detalle: 'atienden y venden', color: 'var(--primary)', soft: 'var(--primary-soft)' },
          { icono: '🔑', titulo: 'Subgerentes', valor: porRol('subgerente'), detalle: 'autorizan el stock', color: 'var(--info)', soft: 'var(--info-soft)' },
        ].map(t => (
          <div key={t.titulo} className="stat-card" style={{ '--c': t.color, '--cs': t.soft }}>
            <div className="stat-icono">{t.icono}</div>
            <div>
              <p className="stat-valor"><NumeroAnimado valor={t.valor} /></p>
              <p className="stat-titulo">{t.titulo}</p>
              <p className="stat-detalle">{t.detalle}</p>
            </div>
          </div>
        ))}
      </div>

      {exito && (
        <div style={{ background: 'var(--green-soft)', border: '1px solid rgba(16,185,129,0.3)', borderRadius: '10px', padding: '10px 16px', marginBottom: '16px' }}>
          <p style={{ fontSize: '13px', color: 'var(--green)' }}>✓ {exito}</p>
        </div>
      )}
      {error && <p style={{ fontSize: '13px', color: 'var(--red)', background: 'var(--red-soft)', padding: '10px 14px', borderRadius: '8px', marginBottom: '14px' }}>{error}</p>}

      {mostrarForm && (
        <form className="entrada" onSubmit={crear} style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '14px', padding: '20px', marginBottom: '20px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: '500', marginBottom: '16px' }}>Nuevo subgerente</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
            <div>
              <label style={label}>Nombre</label>
              <input type="text" required value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} placeholder="Nombre y apellido" />
            </div>
            <div>
              <label style={label}>Correo</label>
              <input type="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="correo@ejemplo.com" />
            </div>
            <div>
              <label style={label}>Contraseña de acceso (temporal)</label>
              <input type="password" required minLength={8} autoComplete="new-password" value={form.password}
                onChange={e => setForm({ ...form, password: e.target.value })} placeholder="Mínimo 8 caracteres" />
            </div>
          </div>
          {errorForm && <p style={{ fontSize: '13px', color: 'var(--red)', background: 'var(--red-soft)', padding: '8px 12px', borderRadius: '8px', marginTop: '12px' }}>{errorForm}</p>}
          <button type="submit" disabled={creando}
            style={{ background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 20px', fontSize: '13px', fontWeight: '500', marginTop: '16px', opacity: creando ? 0.7 : 1 }}>
            {creando ? 'Creando...' : 'Crear cuenta'}
          </button>
        </form>
      )}

      {cargando ? (
        <p style={{ color: 'var(--text3)', fontSize: '13px' }}>Cargando cuentas...</p>
      ) : (
        <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '14px', overflowX: 'auto' }}>
          <table style={{ width: '100%', fontSize: '13px', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--bg3)' }}>
                {['Nombre', 'Correo', 'Rol', 'Estado', 'Desde', ''].map(h => (
                  <th key={h} style={{ padding: '10px 16px', textAlign: 'left', fontSize: '11px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.04em' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cuentas.map((c, idx) => {
                const activa = c.activo !== false
                const esYo = c.id === user?.id
                return (
                  <tr key={c.id} className="fila-hover fila-entra" style={{ '--i': idx, borderTop: '1px solid var(--border)', opacity: activa ? 1 : 0.6 }}>
                    <td style={{ padding: '10px 16px', fontWeight: '600', color: 'var(--text1)' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
                        <Avatar nombre={c.nombre} tamano={32} />{c.nombre}{esYo ? ' (tú)' : ''}
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px', color: 'var(--text3)' }}>{c.email}</td>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{
                        background: rolColor[c.rol]?.bg ?? 'var(--bg3)', color: rolColor[c.rol]?.color ?? 'var(--text3)',
                        fontSize: '11px', padding: '3px 10px', borderRadius: '99px', fontWeight: '600', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center'
                      }}>
                        {ICONO_ROL[c.rol] ?? ''} {ROLES[c.rol] ?? c.rol}
                      </span>
                      {c.rol === 'subgerente' && (
                        <span title="Clave con la que autoriza los cambios de stock"
                          style={{ marginLeft: '6px', fontSize: '11px', padding: '3px 10px', borderRadius: '99px', fontWeight: '600', whiteSpace: 'nowrap',
                            background: clavesCreadas.has(c.id) ? 'var(--green-soft)' : 'var(--amber-soft)', color: clavesCreadas.has(c.id) ? 'var(--green)' : 'var(--amber)' }}>
                          {clavesCreadas.has(c.id) ? 'Clave creada' : 'Clave pendiente'}
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{
                        background: activa ? 'var(--green-soft)' : 'var(--red-soft)', color: activa ? 'var(--green)' : 'var(--red)',
                        fontSize: '11px', padding: '3px 10px', borderRadius: '99px', fontWeight: '600', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center'
                      }}><span className={`punto${activa ? ' vivo' : ''}`} style={{ '--c': activa ? 'var(--green)' : 'var(--red)' }} />{activa ? 'Activo' : 'Inactivo'}</span>
                    </td>
                    <td style={{ padding: '12px 16px', color: 'var(--text3)' }}>
                      <span style={{ whiteSpace: 'nowrap' }}>{c.creado_en ? new Date(c.creado_en).toLocaleDateString('es-CL') : '—'}</span>
                    </td>
                    <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>
                      {!esYo && (
                        <button onClick={() => cambiarEstado(c)}
                          className="btn-mini" style={activa ? { '--c': 'var(--red)', '--cs': 'var(--red-soft)' } : { '--c': 'var(--green)', '--cs': 'var(--green-soft)' }}>
                          {activa ? '⭕ Desactivar' : '🟢 Activar'}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
