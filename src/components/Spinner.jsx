// Loading spinner (28 Nov 2026).
//
// The Play button shows this while the player is minting the signed
// audio URL, so a tap reads as instant instead of dead (the first
// Play click looked ignored for ~10s while the mint was in flight).
// Transform-only rotation (60fps); inherits currentColor so each
// surface sets its own colour (slate on the gold play button, white
// on the dark card scrim). Respects prefers-reduced-motion (static
// ring) via the .nm-spinner rule in theme.css.
export default function Spinner({ size = 22, className = '' }) {
  return (
    <span
      className={`nm-spinner${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  )
}
