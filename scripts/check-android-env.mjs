import { loadEnv } from 'vite'

const env = loadEnv('production', process.cwd(), 'VITE_')
const required = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']
const missing = required.filter((name) => !env[name]?.trim())

if (missing.length) {
  console.error(`Android build blocked: missing ${missing.join(', ')}.`)
  console.error('Add the project URL and public anon/publishable key to .env.local or the build environment.')
  process.exit(1)
}

let projectUrl
try {
  projectUrl = new URL(env.VITE_SUPABASE_URL.trim())
} catch {
  console.error('Android build blocked: VITE_SUPABASE_URL is not a valid URL.')
  process.exit(1)
}

if (projectUrl.protocol !== 'https:') {
  console.error('Android build blocked: VITE_SUPABASE_URL must use HTTPS.')
  process.exit(1)
}

const publicKey = env.VITE_SUPABASE_ANON_KEY.trim()
if (/service[_-]?role|^sb_secret_/i.test(publicKey)) {
  console.error('Android build blocked: a Supabase service-role/secret key cannot be embedded in a client app.')
  process.exit(1)
}

console.log('Android Supabase build configuration is present.')
