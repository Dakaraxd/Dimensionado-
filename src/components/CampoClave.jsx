import { useState } from 'react'

// Campo de contraseña con un "ojito" para mostrarla u ocultarla y un aviso cuando están activadas las mayúsculas.
// El aviso se calcula solo con el teclado (no se guarda ni se envía nada).

// Con key={tachado} el dibujo se vuelve a montar en cada cambio y repite el parpadeo
const Ojo = ({ tachado }) => (
  <svg key={String(tachado)} className="ojo-icono" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path className="ojo-parpado" d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
    <circle className="ojo-pupila" cx="12" cy="12" r="3" />
    {tachado && <line className="ojo-raya" x1="3" y1="3" x2="21" y2="21" />}
  </svg>
)

export default function CampoClave({ value, onChange, placeholder = '••••••••', autoComplete = 'current-password', ...resto }) {
  const [visible, setVisible] = useState(false)
  const [mayusculas, setMayusculas] = useState(false)

  const revisar = (e) => { if (typeof e.getModifierState === 'function') setMayusculas(e.getModifierState('CapsLock')) }

  return (
    <div>
      <div style={{ position: 'relative' }}>
        <input
          {...resto}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          onKeyDown={revisar}
          onKeyUp={revisar}
          onBlur={() => setMayusculas(false)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          style={{ paddingRight: '44px' }}
        />
        <button
          type="button"
          onClick={() => setVisible(v => !v)}
          aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          aria-pressed={visible}
          title={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          className="ojo-btn"
          style={{ position: 'absolute', right: '6px', top: '50%', marginTop: '-17px', width: '34px', height: '34px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', borderRadius: '8px', color: visible ? 'var(--primary)' : 'var(--text3)', padding: 0 }}
        >
          <Ojo tachado={visible} />
        </button>
      </div>
      {mayusculas && (
        <p className="entrada" role="alert" style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--amber)', background: 'var(--amber-soft)', padding: '6px 10px', borderRadius: '8px', marginTop: '8px' }}>
          <span aria-hidden="true">⚠️</span> Tienes las mayúsculas activadas
        </p>
      )}
    </div>
  )
}
