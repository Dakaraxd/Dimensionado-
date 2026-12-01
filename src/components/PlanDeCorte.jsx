import { describirPaso } from '../lib/etapas'
import { colorEtapa, tituloEtapa } from '../lib/coloresPlan'

// Listado del plan de corte de un tablero: cada corte numerado, en el orden en que se hace
export default function PlanDeCorte({ pasos }) {
  if (!pasos?.length) return <p style={{ fontSize: '12px', color: 'var(--text3)' }}>Este tablero no necesita cortes: la pieza ocupa todo el tablero.</p>
  const etapas = [...new Set(pasos.map(p => p.etapa))]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {etapas.map(e => {
        const delaEtapa = pasos.filter(p => p.etapa === e)
        return (
          <div key={e}>
            <p style={{ fontSize: '12px', fontWeight: 700, color: colorEtapa(e), marginBottom: '6px' }}>
              Etapa {e} · {tituloEtapa(e)} <span style={{ fontWeight: 500, color: 'var(--text3)' }}>({delaEtapa.length} corte{delaEtapa.length === 1 ? '' : 's'})</span>
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {delaEtapa.map(p => {
                const d = describirPaso(p)
                return (
                  <div key={p.n} style={{ display: 'flex', alignItems: 'baseline', gap: '10px', fontSize: '12.5px', lineHeight: 1.4 }}>
                    <span style={{ minWidth: '24px', height: '20px', padding: '0 6px', borderRadius: '99px', background: colorEtapa(p.etapa), color: '#fff', fontSize: '11px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{p.n}</span>
                    <span>
                      <strong>{d.corte}</strong> a {d.medida}
                      <span style={{ color: 'var(--text3)' }}> · en un pedazo de {d.sobre}{d.nota ? ` · ${d.nota}` : ''}</span>
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
