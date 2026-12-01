// Colores y títulos de las etapas del plan de corte (los mismos en el plano, el listado y los PDF)
export const COLOR_ETAPA = ['#111827', '#111827', '#b91c1c', '#1d4ed8', '#7c3aed']
export const colorEtapa = (etapa) => COLOR_ETAPA[Math.min(etapa, COLOR_ETAPA.length - 1)]

const TITULOS = {
  1: 'Cortes de lado a lado del tablero',
  2: 'Cortes sobre cada tira o pedazo',
  3: 'Cortes sobre cada columna o pedazo',
}
export const tituloEtapa = (etapa) => TITULOS[etapa] ?? 'Cortes finales de cada pedazo'
