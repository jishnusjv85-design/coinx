import { useEffect, useRef, useState } from 'react'

// Sell-rate history drawn at real pixel size (re-measured on resize)
export default function RateChart({ data }) {
  const box = useRef(null)
  const [w, setW] = useState(600)
  const [hover, setHover] = useState(null)
  const H = 200
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, e.contentRect.width)))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  if (!data.length) return null
  const m = { l: 44, r: 16, t: 16, b: 26 }
  const rates = data.map((d) => d.rate)
  const lo = Math.floor(Math.min(...rates) - 0.3), hi = Math.ceil(Math.max(...rates) + 0.3)
  const x = (i) => m.l + (i / (data.length - 1 || 1)) * (w - m.l - m.r)
  const y = (v) => m.t + (1 - (v - lo) / (hi - lo || 1)) * (H - m.t - m.b)
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.rate).toFixed(1)}`).join('')
  const area = `${line}L${x(data.length - 1)},${H - m.b}L${x(0)},${H - m.b}Z`
  const ticks = []
  const step = hi - lo > 4 ? 2 : 1
  for (let v = lo; v <= hi; v += step) ticks.push(v)
  const narrow = w < 520
  const xl = [0, Math.floor((data.length - 1) / 2), data.length - 1]
  const fmt = (t) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  const last = data.length - 1
  const hv = hover ?? last
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - r.left - m.l) / (w - m.l - m.r)) * last)
    setHover(Math.min(last, Math.max(0, i)))
  }
  return (
    <div ref={box} className="chart">
      <svg width={w} height={H} onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label="Sell rate over the last 30 days">
        <defs>
          <linearGradient id="ra" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--teal)" stopOpacity=".28" /><stop offset="1" stopColor="var(--teal)" stopOpacity="0" /></linearGradient>
        </defs>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={w - m.r} y1={y(v)} y2={y(v)} className="grid" />
            <text x={m.l - 8} y={y(v) + 4} textAnchor="end" className="tick">₹{v}</text>
          </g>
        ))}
        {(narrow ? [0, last] : xl).map((i) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'} className="tick">{fmt(data[i].at)}</text>
        ))}
        <path className="fill" d={area} fill="url(#ra)" />
        <path className="draw" pathLength="1" d={line} fill="none" stroke="var(--teal)" strokeWidth="2.5" strokeLinejoin="round" />
        <line x1={x(hv)} x2={x(hv)} y1={m.t} y2={H - m.b} className="cross" />
        <circle cx={x(hv)} cy={y(data[hv].rate)} r="5" fill="var(--bg2)" stroke="var(--teal)" strokeWidth="2.5" />
        <text x={Math.min(Math.max(x(hv), m.l + 40), w - m.r - 40)} y={Math.max(y(data[hv].rate) - 14, 14)} textAnchor="middle" className="tip">₹{data[hv].rate.toFixed(2)} · {fmt(data[hv].at)}</text>
      </svg>
    </div>
  )
}
