import { Link } from 'react-router-dom'

export function Brand() {
  return (
    <Link to="/" aria-label="Cadence dashboard" className="inline-flex items-center gap-1.5 min-[380px]:gap-2.5 rounded-md focus-ring">
      <img src="/favicon.svg" alt="" className="max-[379px]:h-7 max-[379px]:w-7" width="35" height="35" />
      <span className="font-display text-[23px] min-[380px]:text-[29px] font-medium leading-none tracking-[-0.055em]">Cadence</span>
    </Link>
  )
}
