import { memo } from 'react'

export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3.5">
      <circle cx="15" cy="15" r="11" />
      <path d="M16 16 29 29" />
    </svg>
  )
}

// Decorative voice waveform. It doesn't represent price data.
export const Signal = memo(function Signal() {
  return (
    <svg className="q-signal" viewBox="0 0 250 70" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="q-wave">
          <stop stopColor="#007e6c" stopOpacity="0" />
          <stop offset=".37" stopColor="#00a489" />
          <stop offset=".72" stopColor="#248993" />
          <stop offset="1" stopColor="#237878" stopOpacity="0" />
        </linearGradient>
      </defs>
      {Array.from({ length: 30 }, (_, i) => {
        const t = i / 29
        return (
          <path
            key={i}
            d={[
              'M0 35 C 59',
              16 + t * 25,
              ', 65',
              75 - t * 78,
              ', 114',
              27 + t * 33,
              'S 157',
              60 - t * 108,
              ', 196',
              34 + t * 13,
              'S 231',
              41 - t * 10,
              ', 250 33'
            ].join(' ')}
            stroke="url(#q-wave)"
            opacity={0.3 + Math.cos(i / 4) * 0.089}
            strokeWidth=".82"
          />
        )
      })}
    </svg>
  )
})
