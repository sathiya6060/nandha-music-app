import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = resolve(projectRoot, 'assets/splash-system-icon.png')
const destination = resolve(
  projectRoot,
  'android/app/src/main/res/drawable-nodpi/splash_icon.png',
)

await mkdir(dirname(destination), { recursive: true })
await copyFile(source, destination)
console.log('Synced Android 12+ splash icon.')
