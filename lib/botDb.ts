import fs from 'fs'
import path from 'path'
import Redis from 'ioredis'

export interface BotConfig {
  enabled: boolean
  linea1Name: string
  linea1Enabled: boolean
  linea2Name: string
  linea2Enabled: boolean
  secretKey: string
  businessName: string
  address: string
  mapsUrl: string
  phone: string
  schedule: string
  paymentMethods: string
  servicesInfo: string
  welcomeMessage: string
  handoffMessage: string
  pauseHoursOnHandoff: number
  ignoreGroups: boolean
  aiEnabled: boolean
  geminiApiKey: string
  aiSystemInstructions: string
  replyDelaySeconds: number
}

export interface BotSession {
  senderKey: string
  senderDisplay: string
  linea: string
  pausedUntil: number | null // epoch ms
  awaitingReceiptQuery: boolean
  lastInteraction: number
  lastMessage: string
  lastReply: string
  history: Array<{ role: 'user' | 'bot'; text: string; ts: number }>
}

export interface BotLogItem {
  id: string
  timestamp: number
  linea: string
  sender: string
  message: string
  reply: string
  intent: string
  paused?: boolean
}

export interface BotState {
  sessions: Record<string, BotSession>
  logs: BotLogItem[]
}

const BOT_CONFIG_KEY = 'elvestier_bot_config'
const BOT_STATE_KEY = 'elvestier_bot_state'

const localConfigPath = path.join(process.cwd(), 'data', 'bot-config.json')
const localStatePath = path.join(process.cwd(), 'data', 'bot-state.json')

export const defaultBotConfig: BotConfig = {
  enabled: true,
  linea1Name: 'Línea 1 (Principal)',
  linea1Enabled: true,
  linea2Name: 'Línea 2 (Secundaria)',
  linea2Enabled: true,
  secretKey: 'elvestier2026',
  businessName: 'El Vestier - Clínica de Ropa',
  address: 'Calle 27 No. 33-57, Tuluá - Valle del Cauca',
  mapsUrl: '',
  phone: '3163464571',
  schedule: 'Lunes a Viernes: 8:00 AM a 6:00 PM (jornada continua)\nSábados: 8:00 AM a 2:00 PM\nDomingos y festivos: Cerrado',
  paymentMethods: 'Aceptamos Efectivo y Transferencia por Nequi / Daviplata al número 316 346 4571.',
  servicesInfo:
    '• Ruedos de pantalón y jean (original o sencillo)\n• Entalles y ajustes de vestidos, blusas, camisas y pantalones\n• Cambio de cierres y cremalleras\n• Arreglos de chaquetas, faldas y ropa formal\n• Confección y arreglos especiales\n\n💡 Los precios exactos dependen de la tela y el tipo de arreglo; si deseas, puedes enviarnos una foto de la prenda o visitarnos en el local para valorarla sin compromiso.',
  welcomeMessage:
    '¡Hola! Bienvenido(a) a *El Vestier - Clínica de Ropa* 👗🧵✨\n\nSoy tu asistente virtual. ¿En qué te puedo ayudar hoy? Responde con el número de la opción:\n\n*1.* 📦 Consultar el estado y entrega de mi pedido\n*2.* 🕐 Horarios de atención y ubicación\n*3.* 🧵 Servicios, arreglos y precios\n*4.* 💳 Métodos de pago (Nequi / Efectivo)\n*5.* 👩‍💼 Hablar con una asesora\n\n_También puedes escribirme directamente tu número de recibo (ej: 4085) o tu pregunta._',
  handoffMessage:
    '¡Con mucho gusto! 👩‍💼✨ He notificado a nuestro equipo y pausado las respuestas automáticas en este chat para que una asesora te atienda personalmente lo antes posible.\n\n_(Si más adelante deseas volver al menú automático, solo escribe la palabra *MENU*)_',
  pauseHoursOnHandoff: 4,
  ignoreGroups: true,
  aiEnabled: false,
  geminiApiKey: '',
  aiSystemInstructions:
    'Eres la asistente virtual amable y cálida de El Vestier - Clínica de Ropa en Tuluá, Valle del Cauca (Colombia). Responde en español colombiano natural, cordial, breve y claro (ideal para WhatsApp, usando máximo 1-2 párrafos cortos y emojis moderados). Nunca inventes precios exactos ni estados de pedidos que no estén en los datos proporcionados. Si el cliente necesita una cotización exacta de un arreglo complejo o tiene un reclamo, indícale que con gusto una asesora le atenderá.',
  replyDelaySeconds: 2,
}

let botRedisClient: Redis | null = null

function getBotRedisClient(url: string) {
  if (!botRedisClient || botRedisClient.status === 'end') {
    botRedisClient = new Redis(url, {
      connectTimeout: 8000,
      maxRetriesPerRequest: 2,
      enableOfflineQueue: true,
      retryStrategy: (times) => (times > 2 ? null : Math.min(times * 200, 800)),
    })
    botRedisClient.on('error', (err) => {
      console.error('Bot Redis error:', err)
    })
  }
  return botRedisClient
}

async function readKey<T>(key: string, localPath: string, fallback: T): Promise<T> {
  const kvUrl = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
  const kvToken = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
  const redisUrl = process.env.REDIS_URL

  if (kvUrl && kvToken) {
    try {
      const response = await fetch(`${kvUrl}/get/${key}`, {
        headers: { Authorization: `Bearer ${kvToken}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      })
      if (response.ok) {
        const resJson = await response.json()
        if (resJson.result) {
          return typeof resJson.result === 'string' ? JSON.parse(resJson.result) : resJson.result
        }
      }
    } catch (e) {
      console.error(`Error reading ${key} from KV:`, e)
    }
  }

  if (redisUrl) {
    try {
      const redis = getBotRedisClient(redisUrl)
      const raw = await redis.get(key)
      if (raw) {
        return JSON.parse(raw)
      }
    } catch (e) {
      botRedisClient = null
      console.error(`Error reading ${key} from Redis:`, e)
    }
  }

  try {
    if (fs.existsSync(localPath)) {
      return JSON.parse(fs.readFileSync(localPath, 'utf-8'))
    }
  } catch {
    // ignore local read errors on serverless
  }

  return fallback
}

async function writeKey<T>(key: string, localPath: string, value: T): Promise<void> {
  const kvUrl = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
  const kvToken = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
  const redisUrl = process.env.REDIS_URL

  const serialized = JSON.stringify(value)

  if (kvUrl && kvToken) {
    try {
      await fetch(`${kvUrl}/set/${key}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${kvToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(serialized),
        signal: AbortSignal.timeout(4000),
      })
    } catch (e) {
      console.error(`Error writing ${key} to KV:`, e)
    }
  }

  if (redisUrl) {
    try {
      const redis = getBotRedisClient(redisUrl)
      await redis.set(key, serialized)
    } catch (e) {
      botRedisClient = null
      console.error(`Error writing ${key} to Redis:`, e)
    }
  }

  try {
    fs.mkdirSync(path.dirname(localPath), { recursive: true })
    fs.writeFileSync(localPath, JSON.stringify(value, null, 2), 'utf-8')
  } catch {
    // readonly filesystem in Vercel serverless
  }
}

export async function getBotConfig(): Promise<BotConfig> {
  const stored = await readKey<Partial<BotConfig>>(BOT_CONFIG_KEY, localConfigPath, {})
  return {
    ...defaultBotConfig,
    ...stored,
  }
}

export async function saveBotConfig(partial: Partial<BotConfig>): Promise<BotConfig> {
  const current = await getBotConfig()
  const merged: BotConfig = {
    ...current,
    ...partial,
  }
  await writeKey(BOT_CONFIG_KEY, localConfigPath, merged)
  return merged
}

export async function getBotState(): Promise<BotState> {
  const stored = await readKey<Partial<BotState>>(BOT_STATE_KEY, localStatePath, {})
  return {
    sessions: stored.sessions || {},
    logs: Array.isArray(stored.logs) ? stored.logs : [],
  }
}

export async function saveBotState(state: BotState): Promise<void> {
  // Keep state compact: max 100 logs and max 200 most recent sessions
  const trimmedLogs = (state.logs || []).slice(0, 100)
  const sessionEntries = Object.entries(state.sessions || {})
    .sort((a, b) => (b[1].lastInteraction || 0) - (a[1].lastInteraction || 0))
    .slice(0, 200)

  const compactState: BotState = {
    sessions: Object.fromEntries(sessionEntries),
    logs: trimmedLogs,
  }

  await writeKey(BOT_STATE_KEY, localStatePath, compactState)
}
