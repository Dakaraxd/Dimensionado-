// Teléfonos de celular chilenos para el aviso por WhatsApp.
// Acepta "+56 9 1234 5678", "56912345678", "9 1234 5678" o "912345678" y lo deja como +56912345678.

// Devuelve el número en formato internacional (+569XXXXXXXX) o null si no es un celular chileno válido
export function normalizarTelefono(texto) {
  let d = String(texto ?? '').replace(/\D/g, '')
  if (d.startsWith('56')) d = d.slice(2)
  if (!/^9\d{8}$/.test(d)) return null
  return `+56${d}`
}

// "+56 9 1234 5678", para mostrarlo en pantalla
export function formatearTelefono(internacional) {
  const m = /^\+56(9)(\d{4})(\d{4})$/.exec(internacional ?? '')
  return m ? `+56 ${m[1]} ${m[2]} ${m[3]}` : (internacional ?? '')
}
