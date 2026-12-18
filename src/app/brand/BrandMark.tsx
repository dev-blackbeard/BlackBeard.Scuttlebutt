// The BlackBeard mark, drawn inline so it takes the colour of the text around it.
import { BRAND } from '../../shared/brand'

export function BrandMark({ className, label }: { className?: string; label?: string }) {
  const { width, height, path } = BRAND.mark
  return (
    <svg className={className} viewBox={`0 0 ${width} ${height}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <path fill="currentColor" fillRule="evenodd" d={path} />
    </svg>
  )
}
