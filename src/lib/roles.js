// Nombres de los roles tal como se muestran en pantalla.
// En la base de datos el rol de quien atiende y vende se sigue llamando "vendedor"; solo cambia el texto.
export const ROL_NOMBRE = {
  vendedor: 'Trabajador',
  administrador: 'Administrador',
  subgerente: 'Subgerente',
  solo_lectura: 'Solo lectura',
  dimensionador: 'Dimensionador',
}

export const ROL_ICONO = { administrador: '🛡️', subgerente: '🔑', vendedor: '🛒', solo_lectura: '👁️', dimensionador: '✂️' }

export const ROL_COLOR = {
  subgerente: { bg: 'var(--info-soft)', color: 'var(--info)' },
  administrador: { bg: 'var(--purple-soft)', color: 'var(--purple)' },
  vendedor: { bg: 'var(--primary-soft)', color: 'var(--primary)' },
  solo_lectura: { bg: 'var(--bg3)', color: 'var(--text3)' },
  dimensionador: { bg: 'var(--amber-soft)', color: 'var(--amber)' },
}

export const nombreRol = (rol) => ROL_NOMBRE[rol] ?? (rol ? String(rol).replace('_', ' ') : '')
