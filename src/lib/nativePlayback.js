// Native (Capacitor) playback bridge: foreground media service + back button.
// No-ops on web. Dynamic import keeps Capacitor out of the web bundle path.
export function isNative() {
  return typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.()
}
export async function nativePlaybackStart(title) {
  if (!isNative()) return false
  try {
    const { registerPlugin } = await import('@capacitor/core')
    await registerPlugin('NandhaPlayback').start({ title: title || 'Nandha Music' })
    return true
  } catch { return false }
}
export async function nativePlaybackStop() {
  if (!isNative()) return false
  try {
    const { registerPlugin } = await import('@capacitor/core')
    await registerPlugin('NandhaPlayback').stop()
    return true
  } catch { return false }
}
export async function installNativeBackButton() {
  if (!isNative()) return false
  try {
    const { App } = await import('@capacitor/app')
    await App.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack || window.history.length > 1) window.history.back()
      else App.exitApp()
    })
    return true
  } catch { return false }
}
