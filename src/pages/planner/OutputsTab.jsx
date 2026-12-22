import { useState } from 'react'
import { SOURCES, TAP_EQUIPMENT, hasTaps, calcShoppingList, calcByBar, calcServingsAtBar, findInventory, calcPrep, mixContainers, categoryOf } from '../../lib/plannerCalc'
import { SourceBadge } from './widgets'
import { fmtInt } from '../../lib/format'

const OUTPUTS = [
  { key: 'beam', label: 'Beam-Suntory Order' },
  { key: 'shopping', label: 'Shopping List' },
  { key: 'distribution', label: 'Distribution' },
  { key: 'preplist', label: 'Prep List' },
  { key: 'barsheet', label: 'Bar Sheets' },
  { key: 'menubrief', label: 'Menu Brief' },
]

const Empty = ({ children }) => <div className="card text-faint text-sm text-center py-8">{children}</div>

const byOzDesc = (a, b) => b.oz - a.oz

// The bar's assigned drinks that are switched on (inactive ones are hidden everywhere).
const activeDrinks = (state, bar) => bar.drinks
  .map((a) => ({ a, d: state.drinks.find((x) => x.id === a.drinkId) }))
  .filter(({ d }) => d?.active)

// Every tap on a bar, in order, with the keg's name (or null if it's empty).
function tapList(state, bar) {
  if (!hasTaps(bar.equipment) || !bar.tapCount) return []
  return Array.from({ length: bar.tapCount }, (_, i) => {
    const t = bar.taps.find((x) => x.tap === i + 1)
    return { tap: i + 1, name: state.inventory.find((it) => it.id === t?.inventoryId)?.name || null }
  })
}

function TapLines({ taps }) {
  if (!taps.length) return null
  return (
    <div className="mb-3">
      <div className="text-faint text-[10px] uppercase tracking-widest font-semibold mb-1">On tap</div>
      <div className="flex flex-col gap-0.5 text-sm">
        {taps.map((t) => (
          <div key={t.tap}><span className="text-faint font-mono text-xs mr-2">{t.tap}</span>{t.name ?? <span className="text-faint italic">empty</span>}</div>
        ))}
      </div>
    </div>
  )
}

function BeamOrder({ state }) {
  const items = Object.values(calcShoppingList(state).beam || {}).sort(byOzDesc)
  const { bottleOz, attendees, drinksPer, overageSpirits, name } = state.event
  if (!items.length) return <Empty>No Beam-Suntory items found. Tag ingredients with the "Beam-Suntory" source.</Empty>
  return (
    <div className="card">
      <div className="mb-3">
        <div className="font-display text-lg">{name} — Beam-Suntory Sponsorship Request</div>
        <div className="text-faint text-xs">Based on {attendees} attendees × {drinksPer} drinks, {overageSpirits}% overage buffer</div>
      </div>
      <table className="tbl">
        <thead>
          <tr><th>Spirit / product</th><th className="td-num">Total oz needed</th><th className="td-num">750ml bottles</th><th className="td-num">Cases (12-pk)</th><th>Notes</th></tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const bottles = Math.ceil(item.oz / bottleOz)
            const inv = findInventory(state, item.name)
            const inHand = inv ? inv.inHand : 0
            const stillNeed = Math.max(0, bottles - inHand)
            return (
              <tr key={item.name}>
                <td className="font-semibold">{item.name}</td>
                <td className="td-num">{fmtInt(item.oz)}</td>
                <td className="td-num">{bottles} <span className="text-faint text-xs">({inHand} on hand)</span></td>
                <td className={`td-num font-semibold ${stillNeed > 0 ? 'text-gold' : 'text-grn'}`}>
                  {stillNeed > 0 ? `${Math.ceil(stillNeed / 12)} cases` : '✓ covered'}
                </td>
                <td className="text-faint text-xs">{inv?.notes || ''}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

const SHOPPING_SECTIONS = [
  { key: 'you', label: 'You Buy (BG Reynolds + specialty)' },
  { key: 'rd', label: 'Restaurant Depot' },
  { key: 'nick', label: 'Bar Manager (Nick) supplies' },
  { key: 'sponsor', label: 'Sponsored / Provided' },
]

function ShoppingList({ state }) {
  const list = calcShoppingList(state)
  const { bottleOz, snpOz } = state.event
  const sections = SHOPPING_SECTIONS
    .map((sec) => ({ ...sec, items: Object.values(list[sec.key] || {}).sort(byOzDesc) }))
    .filter((sec) => sec.items.length)
  const venue = Object.values(list.venue || {}).filter((it) => it.oz > 0).sort(byOzDesc)
  if (!sections.length && !venue.length) return <Empty>Add drinks with ingredients to generate a shopping list.</Empty>
  return <>{sections.map((sec) => (
    <div key={sec.key} className="card">
      <div className="flex items-baseline justify-between mb-2">
        <span className="font-semibold" style={{ color: SOURCES[sec.key].color }}>{sec.label}</span>
        <span className="text-faint text-xs">{sec.items.length} items</span>
      </div>
      <table className="tbl">
        <thead>
          <tr><th>Item</th><th className="td-num">oz needed</th><th className="td-num">Bottles / containers</th><th className="td-num">Stor'n Pours ({snpOz} oz)</th><th>Notes</th></tr>
        </thead>
        <tbody>
          {sec.items.map((item) => (
            <tr key={item.name}>
              <td className="font-semibold">{item.name}</td>
              <td className="td-num">{fmtInt(item.oz)}</td>
              <td className="td-num">{Math.ceil(item.oz / bottleOz)}</td>
              <td className="td-num">{Math.ceil(item.oz / snpOz)}</td>
              <td className="text-faint text-xs">{findInventory(state, item.name)?.notes || ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ))}
    {venue.length > 0 && (
      <div className="card">
        <div className="flex items-baseline justify-between mb-2">
          <span className="font-semibold" style={{ color: SOURCES.venue.color }}>From the venue's taps — unlimited, nothing to buy</span>
          <span className="text-faint text-xs">{venue.length} items</span>
        </div>
        <div className="text-sm text-muted">{venue.map((it) => `${it.name} (about ${fmtInt(it.oz)} oz)`).join(' · ')}</div>
      </div>
    )}
  </>
}

// Every mix to make: its ingredients for the whole event and the containers
// to fill: one Stor'n Pour per bar it goes to, the rest in backup gallon jugs.
const gal = (oz) => (oz / 128).toFixed(oz >= 1280 ? 0 : 1)
const ozGal = (oz) => (oz >= 64 ? `${fmtInt(oz)} oz · ${gal(oz)} gal` : `${(Math.round(oz * 10) / 10).toLocaleString('en-US')} oz`)
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
const containerText = ({ snp, gallons }) => [snp ? plural(snp, "Stor'n Pour", "Stor'n Pours") : '', gallons ? plural(gallons, 'gallon jug', 'gallon jugs') : ''].filter(Boolean).join(' + ')

// A plain sheet: one row per ingredient, the mix's name, gallons and
// containers on its first row; no borders, alternate mixes lightly shaded.
const oz1 = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US')
function PrepList({ state }) {
  const mixes = calcPrep(state).filter((m) => m.totalOz > 0)
  if (!mixes.length) return <Empty>No mixes to make yet. Add mixes on the Prep tab and pick them as an ingredient in active drinks.</Empty>
  const all = { snp: mixes.reduce((s, m) => s + m.snp, 0), gallons: mixes.reduce((s, m) => s + m.gallons, 0) }
  const totalOz = mixes.reduce((s, m) => s + m.totalOz, 0)
  const th = 'px-3 py-1.5 text-left text-[11px] uppercase tracking-wider text-faint font-semibold whitespace-nowrap'
  const td = 'px-3 py-1 whitespace-nowrap'
  const num = `${td} text-right font-mono tabular-nums`
  return (
    <div className="bg-card rounded-lg p-4 print:p-0 overflow-x-auto">
      <div className="mb-3">
        <div className="font-display text-lg">{state.event.name} — Prep List</div>
        <div className="text-faint text-sm">Totals include the {state.event.overageMix}% mix overage. Containers: one Stor'n Pour ({fmtInt(state.event.snpOz)} oz) per bar per mix, the rest in backup gallon jugs.</div>
      </div>
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr>
            <th className={th}>Mix</th><th className={`${th} text-right`}>Make</th><th className={th}>Ingredient</th><th className={th}>Source</th>
            <th className={`${th} text-right`}>Per gallon</th><th className={`${th} text-right`}>Total</th><th className={`${th} text-right`}>Total (gal)</th><th className={th}>Containers</th>
          </tr>
        </thead>
        {mixes.map((m, g) => {
          const rows = m.hasRecipe ? m.ingredients : [null]
          return (
            <tbody key={m.mix.id} className={`break-inside-avoid ${g % 2 ? '' : 'bg-card2'}`}>
              {rows.map((ing, i) => (
                <tr key={i}>
                  <td className={`${td} font-semibold ${i ? '' : 'pt-2.5'}`}>{i ? '' : m.mix.name.trim() || '(unnamed mix)'}</td>
                  <td className={`${num} ${i ? '' : 'pt-2.5 font-semibold'}`}>{i ? '' : `${gal(m.totalOz)} gal`}</td>
                  {ing ? (
                    <>
                      <td className={`${td} ${i ? '' : 'pt-2.5'}`}>{ing.name}</td>
                      <td className={`${td} text-muted ${i ? '' : 'pt-2.5'}`}>{SOURCES[ing.source]?.label ?? ing.source}</td>
                      <td className={`${num} ${i ? '' : 'pt-2.5'}`}>{oz1(ing.perGallon)} oz</td>
                      <td className={`${num} ${i ? '' : 'pt-2.5'}`}>{fmtInt(ing.totalOz)} oz</td>
                      <td className={`${num} text-muted ${i ? '' : 'pt-2.5'}`}>{gal(ing.totalOz)}</td>
                    </>
                  ) : (
                    <td colSpan={5} className={`${td} pt-2.5 text-amber`}>No recipe yet (Prep tab)</td>
                  )}
                  <td className={`${td} ${i ? '' : 'pt-2.5'}`}>
                    {i ? '' : m.bars.length ? containerText(m) : <span className="text-faint">not on a bar</span>}
                  </td>
                </tr>
              ))}
              <tr aria-hidden="true"><td colSpan={8} className="h-2" /></tr>
            </tbody>
          )
        })}
        <tfoot>
          <tr className="font-semibold">
            <td className={`${td} pt-3`}>All mixes</td>
            <td className={`${num} pt-3`}>{gal(totalOz)} gal</td>
            <td colSpan={5} />
            <td className={`${td} pt-3`}>{containerText(all)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

// What each bar gets, spirits first, then mixes, then everything else (each
// group largest first). Venue items aren't sent, so they're left off.
function distributionOrder(state, ing) {
  if (ing.isMix || /\bmix\b/i.test(ing.name)) return 1 // prepped mixes, and bottled ones like Hurricane Mix
  return categoryOf(findInventory(state, ing.name) ?? { name: ing.name }) === 'spirits' ? 0 : 2
}
function Distribution({ state }) {
  const rows = calcByBar(state)
    .map((b) => ({ ...b, ingredients: b.ingredients.filter((i) => i.source !== 'venue') }))
    .filter((b) => b.ingredients.length)
  const { bottleOz, snpOz, galOz } = state.event
  if (!rows.length) return <Empty>Assign drinks to bars (Bars tab) to generate a distribution list. Servings are calculated automatically from attendee count.</Empty>
  return rows.map(({ bar, ingredients }) => (
    <div key={bar.id} className="card">
      <div className="flex items-baseline justify-between mb-2">
        <span className="font-display text-lg">{bar.name}</span>
        <span className="text-faint text-sm">{bar.location}</span>
      </div>
      <div className="flex gap-1.5 flex-wrap mb-2">
        {activeDrinks(state, bar).map(({ a, d }) => {
          const srv = a.override > 0 ? a.override : Math.round(calcServingsAtBar(state, a.drinkId, bar.id))
          return <span key={a.id} className="chip chip-green">{d.name}: {srv} srv</span>
        })}
      </div>
      <table className="tbl">
        <thead>
          <tr><th>Ingredient</th><th>Source</th><th className="td-num">oz total</th><th className="td-num">Bottles</th><th className="td-num">Stor'n Pours</th><th className="td-num">Backup gallons</th></tr>
        </thead>
        <tbody>
          {[...ingredients].sort((a, b) => distributionOrder(state, a) - distributionOrder(state, b) || byOzDesc(a, b)).map((ing) => {
            if (ing.isMix) {
              const c = mixContainers(state.event, ing.oz)
              return (
                <tr key={ing.name}>
                  <td className="font-semibold">{ing.name}</td>
                  <td><span className="chip chip-gold whitespace-nowrap" title="Made ahead (Prep tab)">Pre-made mix</span></td>
                  <td className="td-num">{fmtInt(ing.oz)}</td>
                  <td className="td-num">—</td>
                  <td className="td-num">{c.snp}</td>
                  <td className="td-num text-faint">{c.gallons}</td>
                </tr>
              )
            }
            const isLiquid = !['beam', 'nick'].includes(ing.source) || ing.name.toLowerCase().includes('mix')
            return (
              <tr key={ing.name}>
                <td className="font-semibold">{ing.name}</td>
                <td><SourceBadge source={ing.source} /></td>
                <td className="td-num">{fmtInt(ing.oz)}</td>
                <td className="td-num">{isLiquid ? '—' : Math.ceil(ing.oz / bottleOz)}</td>
                <td className="td-num">{isLiquid ? Math.ceil(ing.oz / snpOz) : '—'}</td>
                <td className="td-num text-faint">{isLiquid ? Math.ceil(ing.oz / galOz) : '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {bar.notes && <div className="text-faint text-xs mt-2 pt-2 border-t border-bdr">📌 {bar.notes}</div>}
    </div>
  ))
}

function BarSheets({ state }) {
  if (!state.bars.length) return <Empty>No bars yet.</Empty>
  return state.bars.map((bar) => {
    const drinks = activeDrinks(state, bar).map(({ d }) => d)
    return (
      <div key={bar.id} className="card break-inside-avoid">
        <div className="flex justify-between items-baseline mb-3 gap-4">
          <div>
            <div className="font-display text-xl">{bar.name}</div>
            <div className="text-faint text-sm">{bar.location}</div>
          </div>
          <div className="text-right text-xs text-muted">
            <div>Shift 1: {bar.shift1}</div>
            <div>Shift 2: {bar.shift2}</div>
          </div>
        </div>
        {bar.equipment.length > 0 && (
          <div className="flex gap-1.5 flex-wrap mb-3">
            {bar.equipment.map((e) => <span key={e} className="chip chip-muted">{e}{TAP_EQUIPMENT.includes(e) ? ` (${bar.tapCount})` : ''}</span>)}
          </div>
        )}
        <TapLines taps={tapList(state, bar)} />
        {drinks.length ? (
          <>
            <div className="text-faint text-[10px] uppercase tracking-widest font-semibold mb-1">Menu</div>
            {drinks.map((d, i) => (
              <div key={`${d.id}-${i}`} className="py-2 border-b border-bdr">
                <div className="flex justify-between items-baseline gap-3">
                  <div className="font-semibold">{d.name}</div>
                  <div className="text-xs text-muted">{d.servingOz} oz serving · {d.garnish || 'no garnish'}</div>
                </div>
                {d.description && <div className="text-sm text-muted mt-0.5">{d.description}</div>}
                <div className="flex gap-1.5 flex-wrap mt-1.5">
                  {d.ingredients.map((ing, j) => (
                    <span key={j} className="chip chip-muted font-normal">{ing.oz} oz {ing.name}</span>
                  ))}
                </div>
              </div>
            ))}
          </>
        ) : <div className="text-faint text-sm">No drinks assigned</div>}
        {bar.notes && <div className="mt-3 p-2 rounded bg-card2 text-sm text-muted">📌 {bar.notes}</div>}
      </div>
    )
  })
}

// One menu page per bar: the drinks it pours, with their descriptions, and
// what's on tap. Each bar prints on its own page.
function MenuBrief({ state }) {
  const bars = state.bars
    .map((bar) => {
      const seen = new Set()
      const drinks = activeDrinks(state, bar).map(({ d }) => d).filter((d) => !seen.has(d.id) && seen.add(d.id))
      const onTap = [...new Set(tapList(state, bar).map((t) => t.name).filter(Boolean))]
      return { bar, drinks, onTap }
    })
    .filter((b) => b.drinks.length || b.onTap.length)
  if (!bars.length) return <Empty>Assign drinks or kegs to bars to make their menus.</Empty>
  return bars.map(({ bar, drinks, onTap }) => (
    <div key={bar.id} className="rounded-lg border border-bdr bg-card px-8 py-10 text-center break-inside-avoid print:border-0 print:px-0 print:py-6 print:break-after-page print:last:break-after-auto">
      <div className="text-faint text-xs uppercase tracking-[0.3em]">{state.event.name}</div>
      <div className="font-display text-4xl mt-2">{bar.name}</div>
      {bar.location && <div className="text-faint text-sm mt-1">{bar.location}</div>}
      <div className="mx-auto my-6 w-16 border-t border-gold" />
      <div className="flex flex-col gap-6 max-w-xl mx-auto">
        {drinks.map((d) => (
          <div key={d.id}>
            <div className="font-display text-2xl">
              {d.name.trim()}
              {d.type === 'na' && <span className="ml-2 align-middle text-xs uppercase tracking-wider text-faint font-sans">non-alcoholic</span>}
            </div>
            {d.description && <div className="text-muted mt-1 leading-relaxed">{d.description}</div>}
          </div>
        ))}
      </div>
      {onTap.length > 0 && (
        <div className="max-w-xl mx-auto mt-8">
          <div className="text-faint text-xs uppercase tracking-[0.3em] mb-2">On tap</div>
          <div className="font-display text-xl">{onTap.join(' · ')}</div>
        </div>
      )}
    </div>
  ))
}

const VIEWS = { beam: BeamOrder, shopping: ShoppingList, distribution: Distribution, preplist: PrepList, barsheet: BarSheets, menubrief: MenuBrief }

export default function OutputsTab({ state }) {
  const [which, setWhich] = useState('beam')
  const View = VIEWS[which]
  return (
    <>
      <div className="flex items-center justify-between gap-3 flex-wrap print:hidden">
        <div className="flex gap-1 flex-wrap">
          {OUTPUTS.map((o) => (
            <button key={o.key} className={`btn btn-sm ${which === o.key ? 'btn-primary' : ''}`} onClick={() => setWhich(o.key)}>
              {o.label}
            </button>
          ))}
        </div>
        <button className="btn" onClick={() => window.print()}>Print</button>
      </div>
      <View state={state} />
    </>
  )
}
