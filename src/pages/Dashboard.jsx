import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext'
import { cuentaDe } from '../lib/cuentas'
import CambiarUsuario from '../components/CambiarUsuario'
import { ConfigurarPin } from '../components/CuentasRapidas'
import { consultarPin, activarEquipo, guardarCuenta, actualizarRol } from '../lib/cuentas'
import { nombreRol } from '../lib/roles'
import { consultarClave } from '../lib/autorizacion'
import ClaveSubgerente from '../components/ClaveSubgerente'
import Inicio from './Inicio'
import Usuarios from './Usuarios'
import Subgerentes from './Subgerentes'
import Stock from './Stock'
import Planchas from './Planchas'
import Ordenes from './Ordenes'
import Reportes from './Reportes'
import Tablero from './Tablero'
import Actividad from './Actividad'
import NuevaVenta from './NuevaVenta'
import { activarRevelado } from '../lib/revelar'

// Los módulos se agrupan siguiendo el flujo de trabajo: stock → orden → salida → seguimiento.
const GRUPOS = [
  { titulo: null, items: [{ key: 'inicio', icon: '🏠', label: 'Inicio' }] },
  {
    titulo: 'Venta',
    items: [
      { key: 'stock', icon: '📦', label: 'Stock' },
      { key: 'venta', icon: '🛒', label: 'Nueva orden', soloOperar: true },
      { key: 'ordenes', icon: '🕐', label: 'Registro de salida' },
    ],
  },
  {
    titulo: 'Seguimiento',
    items: [
      { key: 'tablero', icon: '📅', label: 'Planificador' },
      { key: 'reportes', icon: '📊', label: 'Reportes' },
    ],
  },
  {
    titulo: 'Administración',
    soloAdmin: true,
    items: [
      { key: 'planchas', icon: '🟫', label: 'Planchas' },
      { key: 'usuarios', icon: '👥', label: 'Usuarios' },
      { key: 'logs', icon: '🔍', label: 'Actividad' },
    ],
  },
  {
    titulo: 'Subgerencia',
    soloSubgerente: true,
    items: [
      { key: 'logs', icon: '🔍', label: 'Actividad' },
      { key: 'subgerentes', icon: '🔑', label: 'Cuentas' },
    ],
  },
]

export default function Dashboard() {
  const { user, profile, signOut } = useAuth()
  const [pagina, setPagina] = useState('inicio')
  const paginaRef = useRef(null) // contenedor de la pantalla actual: sus secciones se revelan al hacer scroll
  useLayoutEffect(() => activarRevelado(paginaRef.current), [])
  const [menuAbierto, setMenuAbierto] = useState(false)
  const [selectorAbierto, setSelectorAbierto] = useState(false)
  const [subReportes, setSubReportes] = useState('ventas')
  const [pinAbierto, setPinAbierto] = useState(false)
  const [, refrescar] = useState(0)
  const [pinEnServidor, setPinEnServidor] = useState(null) // null = aún no se sabe
  const [activando, setActivando] = useState(false)
  const [errorPin, setErrorPin] = useState('')
  const [invitacionOculta, setInvitacionOculta] = useState(() => sessionStorage.getItem('dimensionado.pin.omitido') === '1')

  const usuario = { id: user?.id, nombre: profile?.nombre ?? user?.email, email: profile?.email ?? user?.email, rol: profile?.rol }
  const tienePin = !!user && !!cuentaDe(user.id)

  // El selector de cuentas muestra el rol: se mantiene al día con el de la sesión actual
  useEffect(() => { if (user?.id && profile?.rol) actualizarRol(user.id, profile.rol) }, [user?.id, profile?.rol])

  // Si este equipo no está vinculado, se consulta si la persona ya tiene un PIN para ofrecer "activar" en vez de "crear"
  useEffect(() => {
    if (!user?.id || cuentaDe(user.id)) return
    let cancelado = false
    consultarPin().then(r => { if (!cancelado) setPinEnServidor(r.tiene) })
    return () => { cancelado = true }
  }, [user?.id, tienePin])

  // Subgerente: ¿ya creó la clave con la que autoriza los cambios de stock?
  const esSubgerente = profile?.rol === 'subgerente'
  const [claveAbierta, setClaveAbierta] = useState(false)
  const [tieneClave, setTieneClave] = useState(null) // null = aún no se sabe
  useEffect(() => {
    if (!esSubgerente) return
    let cancelado = false
    consultarClave().then(r => { if (!cancelado) setTieneClave(r.tiene) })
    return () => { cancelado = true }
  }, [esSubgerente])

  async function activarAqui() {
    setActivando(true)
    setErrorPin('')
    const res = await activarEquipo({ secreto: cuentaDe(usuario.id)?.secreto })
    setActivando(false)
    if (res.error) { setErrorPin(res.error); return }
    guardarCuenta({ user_id: usuario.id, nombre: usuario.nombre, email: usuario.email, rol: usuario.rol, secreto: res.secreto })
    refrescar(n => n + 1)
  }
  const accionPin = () => (!tienePin && pinEnServidor ? activarAqui() : setPinAbierto(true))

  const esAdmin = profile?.rol === 'administrador'
  const puedeOperar = esAdmin || profile?.rol === 'vendedor'
  const grupos = GRUPOS
    .filter(g => (!g.soloAdmin || esAdmin) && (!g.soloSubgerente || esSubgerente))
    .map(g => ({ ...g, items: g.items.filter(i => !i.soloOperar || puedeOperar) }))
  const itemActual = grupos.flatMap(g => g.items).find(i => i.key === pagina)

  function navegar(key, sub) {
    if (key === 'reportes') setSubReportes(sub ?? 'ventas')
    setPagina(key)
    setMenuAbierto(false)
  }

  return (
    <div className="app-shell">
      <div className={`sidebar-backdrop${menuAbierto ? ' visible' : ''}`} onClick={() => setMenuAbierto(false)} />

      <aside className={`sidebar${menuAbierto ? ' abierta' : ''}`}>
        <div className="sidebar-brand">
          <img src="/logo-sodimac.png" alt="Sodimac" style={{ height: '44px', width: 'auto', flexShrink: 0 }} />
          <div>
            <h1 style={{ fontSize: '15px', fontWeight: '700', color: 'var(--text1)', lineHeight: 1.2 }}>Dimensionado</h1>
            <p style={{ fontSize: '11px', color: 'var(--text3)' }}>Sodimac</p>
          </div>
        </div>

        <nav className="sidebar-nav">
          {grupos.map((g, gi) => (
            <div key={gi}>
              {g.titulo && <p className="nav-group-title">{g.titulo}</p>}
              {g.items.map(m => (
                <button key={m.key} className={`nav-item${pagina === m.key ? ' activo' : ''}`} onClick={() => navegar(m.key)}>
                  <span style={{ fontSize: '17px', width: '22px', textAlign: 'center' }}>{m.icon}</span>
                  {m.label}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <p style={{ fontSize: '13px', fontWeight: '600', color: 'var(--text1)' }}>{profile?.nombre}</p>
          <p style={{ fontSize: '11px', color: 'var(--text3)', textTransform: 'capitalize', marginBottom: '8px' }}>
            {nombreRol(profile?.rol)}
          </p>
          <button onClick={() => setSelectorAbierto(true)}
            style={{
              width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', color: 'var(--text1)',
              borderRadius: '8px', padding: '7px', fontSize: '13px', fontWeight: '500', marginBottom: '6px'
            }}>
            ⇄ Cambiar de usuario
          </button>
          <button onClick={accionPin} disabled={activando}
            style={{ width: '100%', background: 'transparent', border: 'none', color: 'var(--text3)', padding: '4px', fontSize: '12px', marginBottom: '4px' }}>
            🔐 {tienePin ? 'Cambiar mi PIN' : pinEnServidor ? (activando ? 'Activando...' : 'Activar acceso rápido aquí') : 'Crear mi PIN'}
          </button>
          {errorPin && <p style={{ fontSize: '11px', color: 'var(--red)', marginBottom: '4px' }}>{errorPin}</p>}
          {esSubgerente && (
            <button onClick={() => setClaveAbierta(true)}
              style={{ width: '100%', background: 'transparent', border: 'none', color: 'var(--text3)', padding: '4px', fontSize: '12px', marginBottom: '4px' }}>
              🔑 {tieneClave ? 'Cambiar mi clave de stock' : 'Crear mi clave de stock'}
            </button>
          )}
          <button onClick={signOut}
            style={{
              width: '100%', background: 'transparent', border: '1px solid var(--border)', color: 'var(--red)',
              borderRadius: '8px', padding: '7px', fontSize: '13px', fontWeight: '500'
            }}>
            Cerrar sesión
          </button>
        </div>
      </aside>

      <div className="main-col">
        <div className="topbar-mobile">
          <button onClick={() => setMenuAbierto(true)} aria-label="Abrir menú"
            style={{ background: 'var(--bg3)', border: 'none', borderRadius: '8px', width: '38px', height: '38px', fontSize: '20px', color: 'var(--text1)' }}>
            ☰
          </button>
          <p style={{ fontSize: '15px', fontWeight: '600', color: 'var(--text1)' }}>
            {itemActual ? `${itemActual.icon} ${itemActual.label}` : 'Dimensionado'}
          </p>
        </div>

        <main className="main-content">
          {esSubgerente && tieneClave === false && (
            <div style={{ background: 'var(--info-soft)', border: '1px solid rgba(0,75,155,0.3)', borderRadius: '12px', padding: '12px 16px', marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <p style={{ flex: 1, minWidth: '200px', fontSize: '13px', color: 'var(--text1)' }}>
                🔑 <strong>Falta tu clave de autorización:</strong> sin ella no puedes autorizar cambios de stock.
              </p>
              <button onClick={() => setClaveAbierta(true)}
                style={{ background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: '8px', padding: '7px 14px', fontSize: '13px', fontWeight: 600 }}>Crear mi clave</button>
            </div>
          )}
          {!tienePin && pinEnServidor === false && !invitacionOculta && user && (
            <div style={{ background: 'var(--primary-soft)', border: '1px solid rgba(227,6,19,0.3)', borderRadius: '12px', padding: '12px 16px', marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <p style={{ flex: 1, minWidth: '200px', fontSize: '13px', color: 'var(--text1)' }}>
                🔐 <strong>Acceso rápido:</strong> crea un PIN para cambiar de usuario en este equipo sin escribir tu contraseña.
                {errorPin && <span style={{ display: 'block', color: 'var(--red)', marginTop: '4px' }}>{errorPin}</span>}
              </p>
              <button onClick={accionPin} disabled={activando}
                style={{ background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: '8px', padding: '7px 14px', fontSize: '13px', fontWeight: 600, opacity: activando ? 0.7 : 1 }}>Crear PIN</button>
              <button onClick={() => { sessionStorage.setItem('dimensionado.pin.omitido', '1'); setInvitacionOculta(true) }}
                style={{ background: 'transparent', border: 'none', color: 'var(--text3)', fontSize: '12px' }}>Ahora no</button>
            </div>
          )}
          <div className="pagina" ref={paginaRef}>
          {pagina === 'inicio' && <Inicio onNavegar={navegar} />}
          {pagina === 'venta' && puedeOperar && <NuevaVenta onNavegar={navegar} />}
          {pagina === 'stock' && <Stock />}
          {pagina === 'ordenes' && <Ordenes onNuevaVenta={() => navegar('venta')} />}
          {pagina === 'tablero' && <Tablero />}
          {pagina === 'reportes' && <Reportes key={subReportes} tabInicial={subReportes} onNuevaOrden={() => navegar('venta')} />}
          {pagina === 'planchas' && esAdmin && <Planchas />}
          {pagina === 'usuarios' && esAdmin && <Usuarios />}
          {pagina === 'logs' && (esAdmin || esSubgerente) && <Actividad />}
          {pagina === 'subgerentes' && esSubgerente && <Subgerentes />}
          </div>
        </main>
      </div>

      {selectorAbierto && (
        <CambiarUsuario usuario={usuario}
          onCerrar={() => setSelectorAbierto(false)}
          onAgregarOtra={() => { setSelectorAbierto(false); signOut() }}
          onConfigurarPin={() => { setSelectorAbierto(false); setPinAbierto(true) }} />
      )}
      {claveAbierta && <ClaveSubgerente tieneClave={!!tieneClave} onCerrar={() => setClaveAbierta(false)} onListo={() => setTieneClave(true)} />}
      {pinAbierto && <ConfigurarPin usuario={usuario} requierePinActual={tienePin || pinEnServidor === true} onCerrar={() => setPinAbierto(false)} onListo={() => refrescar(n => n + 1)} />}
    </div>
  )
}
