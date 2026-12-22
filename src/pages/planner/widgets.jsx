import { useEffect, useRef, useState } from 'react'
import { SOURCES, INGREDIENT_CATEGORIES } from '../../lib/plannerCalc'

export function Field({ label, className = '', children }) {
  return (
    <label className={`flex flex-col gap-1 text-xs text-faint ${className}`}>
      {label}
      {children}
    </label>
  )
}

// Keeps its own text while focused so partial input ("1.", "") isn't
// clobbered by re-renders; commits a number whenever the text parses.
export function NumField({ value, onChange, blankZero = false, className = '', ...rest }) {
  const show = (v) => (blankZero && !Number(v) ? '' : String(v ?? ''))
  const [text, setText] = useState(show(value))
  const focused = useRef(false)

  useEffect(() => {
    if (!focused.current) setText(show(value))
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <input
      type="number"
      className={`input font-mono ${className}`}
      value={text}
      onFocus={() => { focused.current = true }}
      onBlur={() => { focused.current = false; setText(show(value)) }}
      onChange={(e) => {
        const t = e.target.value
        setText(t)
        if (t === '') { if (blankZero) onChange(0); return }
        const n = Number(t)
        if (Number.isFinite(n)) onChange(n)
      }}
      {...rest}
    />
  )
}

// Two-click inline confirm: first click arms for 3 seconds.
export function ConfirmButton({ onConfirm, children, prompt = 'Confirm remove?' }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 3000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <button
      type="button"
      className={`btn btn-sm ${armed ? '' : 'btn-danger'}`}
      style={armed ? { background: 'var(--coral)', color: '#fff', borderColor: 'var(--coral)' } : undefined}
      onClick={() => {
        if (armed) { setArmed(false); onConfirm() } else setArmed(true)
      }}
    >
      {armed ? prompt : children}
    </button>
  )
}

export function SourceBadge({ source }) {
  const s = SOURCES[source]
  const color = s?.color ?? '#7a8795'
  return (
    <span
      className="chip whitespace-nowrap"
      style={{ background: `${color}26`, color, border: `1px solid ${color}4d` }}
    >
      {s?.label ?? source}
    </span>
  )
}

export function SourceSelect({ value, onChange, className = '' }) {
  return (
    <select className={`input ${className}`} value={value} onChange={(e) => onChange(e.target.value)}>
      {Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
    </select>
  )
}

// Ingredient name box with a dropdown of known ingredients grouped by category.
// Typing filters the list; any text is still accepted as a new ingredient.
// Picking one calls onPick(item) so the caller can fill in its source too.
export function IngredientPicker({ value, catalog, onChange, onPick }) {
  const [open, setOpen] = useState(false)
  const [filtering, setFiltering] = useState(false) // filter only once they type
  const [hi, setHi] = useState(-1)
  const listRef = useRef(null)
  const q = filtering ? String(value ?? '').trim().toLowerCase() : ''
  const groups = [{ key: 'mix', label: 'Pre-made mixes' }, ...INGREDIENT_CATEGORIES]
    .map((c) => ({
      ...c,
      // While typing, the half-typed name itself (saved as you type) isn't offered back.
      items: catalog.filter((it) => it.category === c.key && (!q || (it.name.toLowerCase().includes(q) && (it.inInventory || it.name.toLowerCase() !== q)))),
    }))
    .filter((g) => g.items.length)
  const flat = groups.flatMap((g) => g.items)

  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${hi}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [hi])

  function pick(it) {
    onPick(it)
    setOpen(false)
    setFiltering(false)
    setHi(-1)
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(flat.length - 1, h + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(-1, h - 1)) }
    else if (e.key === 'Enter' && open && hi >= 0 && flat[hi]) { e.preventDefault(); pick(flat[hi]) }
    else if (e.key === 'Escape') setOpen(false)
  }

  let i = -1
  return (
    <div className="relative">
      <input
        className="input"
        value={value}
        placeholder="Ingredient — pick or type a new one"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        onFocus={() => { setOpen(true); setFiltering(false); setHi(-1) }}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setFiltering(true); setHi(-1) }}
      />
      {open && flat.length > 0 && (
        <div
          ref={listRef}
          role="listbox"
          className="absolute z-30 left-0 right-0 mt-1 max-h-72 overflow-auto rounded-md border border-bdr bg-card shadow-lg print:hidden"
        >
          {groups.map((g) => (
            <div key={g.key}>
              <div className="sticky top-0 bg-card2 px-2.5 py-1 text-[10px] uppercase tracking-wider text-faint">{g.label}</div>
              {g.items.map((it) => {
                i += 1
                const n = i
                return (
                  <div
                    key={it.name}
                    data-i={n}
                    role="option"
                    aria-selected={n === hi}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-sm cursor-pointer ${n === hi ? 'bg-card2 text-gold' : 'hover:bg-card2'}`}
                    onMouseDown={(e) => { e.preventDefault(); pick(it) }}
                    onMouseEnter={() => setHi(n)}
                  >
                    <span className="truncate">{it.name}</span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {!it.inInventory && !it.isMix && <span className="text-faint text-[10px]" title="Used in a drink, not on the Inventory tab">not in inventory</span>}
                      {it.isMix ? <span className="chip chip-gold whitespace-nowrap">Mix</span> : <SourceBadge source={it.source} />}
                    </span>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function JumpChips({ items, prefix }) {
  if (items.length < 2) return null
  return (
    <div className="flex gap-1.5 flex-wrap print:hidden">
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          className="btn btn-sm"
          style={it.dim ? { opacity: 0.5 } : undefined}
          onClick={() => document.getElementById(`${prefix}-${it.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        >
          {it.name || '(unnamed)'}
        </button>
      ))}
    </div>
  )
}
