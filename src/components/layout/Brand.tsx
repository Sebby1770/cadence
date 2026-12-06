import { Link } from 'react-router-dom'

export function Brand() {
  return (
    <Link to="/" aria-label="Cadence dashboard" className="inline-flex items-center gap-2.5 rounded-lg focus-ring">
      <img src="/favicon.svg" alt="" className="h-8 w-8 lg:h-9 lg:w-9" />
      <span className="hidden min-[380px]:inline max-[424px]:[[data-large-text]_&]:hidden text-[1.35rem] font-bold leading-none tracking-[-0.045em] lg:text-[1.65rem]">Cadence</span>
    </Link>
  )
}
