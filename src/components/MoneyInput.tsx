import { useState } from 'react'
import { cn } from '../lib/utils'

interface MoneyInputProps {
  /** Accessible name; leave out when a <label> wraps the input */
  label?: string
  value: number | null
  onChange: (value: number) => void
  /** An amount taken off: shown green with a minus sign. The value itself stays positive. */
  negative?: boolean
  /** Accept 0 (default true) */
  allowZero?: boolean
  autoFocus?: boolean
  size?: 'sm' | 'lg'
}

/** Dollar amount that reports every valid keystroke, rounded to cents, and ignores the rest. */
export function MoneyInput({ label, value, onChange, negative, allowZero = true, autoFocus, size = 'sm' }: MoneyInputProps) {
  // Text being typed; null when not focused, so the field then shows the actual
  // value. Reformatting mid-typing would turn "300" into "3.00" at the first digit.
  const [draft, setDraft] = useState<string | null>(null)
  const text = value != null ? value.toFixed(2) : ''

  function handleChange(next: string) {
    setDraft(next)
    const v = Math.round(parseFloat(next.replace(/,/g, '')) * 100) / 100
    if (v > 0 || (allowZero && v === 0)) onChange(v)
  }

  return (
    <span className={cn(
      'inline-flex items-center border border-gray-200 overflow-hidden bg-white focus-within:border-blue-400',
      size === 'lg' ? 'rounded-xl' : 'rounded-lg',
    )}>
      <span className={cn(
        'bg-gray-50 border-r border-gray-200 text-sm font-mono select-none whitespace-nowrap',
        size === 'lg' ? 'px-3 py-3' : 'px-2 py-1.5',
        negative ? 'text-emerald-600' : 'text-gray-400',
      )}>
        {negative ? '−$' : '$'}
      </span>
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        autoFocus={autoFocus}
        value={draft ?? text}
        onFocus={e => { setDraft(text); e.target.select() }}
        onChange={e => handleChange(e.target.value)}
        onBlur={() => setDraft(null)}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
        className={cn(
          'font-mono text-right bg-white outline-none tabular-nums',
          size === 'lg' ? 'w-24 px-3 py-3 text-base font-medium' : 'w-20 px-2 py-1.5 text-sm',
          negative && 'text-emerald-700',
        )}
        placeholder="0.00"
      />
    </span>
  )
}
