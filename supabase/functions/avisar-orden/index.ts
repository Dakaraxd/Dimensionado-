import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { cors, json } from '../_shared/http.ts'
import { type Enviar, manejar } from './handler.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')

// Secretos de Supabase (se cargan con `supabase secrets set`, nunca en el código):
//   WHATSAPP_TOKEN      token de acceso de la API de WhatsApp
//   WHATSAPP_PHONE_ID   Phone number ID del número que envía
// Opcionales: WHATSAPP_PLANTILLA (planchas_listas), WHATSAPP_IDIOMA (es_CL), WHATSAPP_API_VERSION (v23.0)
const TOKEN = Deno.env.get('WHATSAPP_TOKEN') ?? ''
const PHONE_ID = Deno.env.get('WHATSAPP_PHONE_ID') ?? ''
const PLANTILLA = Deno.env.get('WHATSAPP_PLANTILLA') || 'planchas_listas'
const IDIOMA = Deno.env.get('WHATSAPP_IDIOMA') || 'es_CL'
const VERSION = Deno.env.get('WHATSAPP_API_VERSION') || 'v23.0'

const enviar: Enviar = async ({ telefono, nombre }) => {
  if (!TOKEN || !PHONE_ID) return { ok: false, error: 'WhatsApp no está configurado en el servidor' }
  try {
    const res = await fetch(`https://graph.facebook.com/${VERSION}/${PHONE_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: telefono,
        type: 'template',
        template: {
          name: PLANTILLA,
          language: { code: IDIOMA },
          components: [{ type: 'body', parameters: [{ type: 'text', text: nombre }] }],
        },
      }),
    })
    if (res.ok) return { ok: true }
    const cuerpo = await res.json().catch(() => null)
    console.error('WhatsApp rechazó el envío:', res.status, cuerpo?.error?.code, cuerpo?.error?.message)
    return { ok: false, error: cuerpo?.error?.message ?? `HTTP ${res.status}`, codigo: cuerpo?.error?.code }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'sin conexión con WhatsApp' }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'No autenticado' }, 401)
  const sesion = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', { global: { headers: { Authorization: authHeader } } })
  const { data: { user } } = await sesion.auth.getUser()
  if (!user) return json({ error: 'No autenticado' }, 401)

  return manejar(req, admin, user.id, enviar)
})
