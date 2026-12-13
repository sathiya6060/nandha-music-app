import { useState } from 'react'

/**
 * Nandha Music logo.
 * Uses /assets/nandha-logo-192.png (v1.2.17 speed: the 1080px file is favicon-only) with a styled gold "N" lettermark fallback
 * if the image is missing or fails to load.
 * Props: { size } — pixel size of the square mark (default 40).
 */
export default function Logo({ size = 40 }) {
  const [imgFailed, setImgFailed] = useState(false)

  if (imgFailed) {
    return (
      <span
        aria-label="Nandha Music"
        role="img"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: size,
          height: size,
          flexShrink: 0,
          borderRadius: 10,
          background: 'var(--gold)',
          color: 'var(--white)',
          fontWeight: 800,
          fontSize: Math.round(size * 0.55),
          lineHeight: 1,
          fontFamily: 'var(--font)',
        }}
      >
        N
      </span>
    )
  }

  return (
    <img
      src="/assets/nandha-logo-192.png"
      alt="Nandha Music"
      width={size}
      height={size}
      onError={() => setImgFailed(true)}
      style={{ width: size, height: size, objectFit: 'contain', flexShrink: 0, borderRadius: 10 }}
    />
  )
}
