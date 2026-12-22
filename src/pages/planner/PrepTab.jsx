import { VESSELS, calcPrep, sourceOf } from '../../lib/plannerCalc'
import { SourceBadge } from './widgets'
import { fmtInt } from '../../lib/format'

// Prep sheet for the pre-made mixes: what to make ahead, how much, and which
// containers go to which bar. The liquor (and anything else marked "On site"
// on the Drinks tab) is poured at the bar and isn't in the mix.

const oz1 = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US')
const gal = (oz) => (oz / 128).toFixed(oz >= 1280 ? 0 : 1)
// Big amounts read better in gallons as well.
const amount = (oz) => (oz >= 64 ? `${fmtInt(oz)} oz · ${gal(oz)} gal` : `${oz1(oz)} oz`)

function Batch({ b, state }) {
  const single = b.ingredients.length === 1
  return (
    <div className="card break-inside-avoid flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <div>
          <div className="font-display text-xl">{b.drinks.map((d) => d.drink.name.trim() || '(unnamed)').join(' + ')}</div>
          <div className="text-faint text-sm">
            {fmtInt(b.servings)} servings{b.drinks.length > 1 ? ' between them — same mix' : ''}
            {single ? ' · ready-made, just fill the containers' : ''}
          </div>
        </div>
        <div className="text-right">
          <div className="text-faint text-xs">Make</div>
          <div className="font-mono text-lg">{gal(b.totalOz)} gal</div>
          <div className="text-faint text-xs">{fmtInt(b.totalOz)} oz</div>
        </div>
      </div>

      {!single && (
        <table className="tbl">
          <thead>
            <tr><th>Mix ingredient</th><th>Source</th><th className="td-num">Per gallon of mix</th><th className="td-num">Total for the event</th></tr>
          </thead>
          <tbody>
            {b.ingredients.map((ing) => (
              <tr key={ing.name}>
                <td className="font-semibold">{ing.name}</td>
                <td><SourceBadge source={ing.source} /></td>
                <td className="td-num">{oz1(ing.perGallon)} oz</td>
                <td className="td-num">{amount(ing.oz)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div>
        <div className="text-faint text-[10px] uppercase tracking-widest font-semibold mb-1">At the bar, per serving</div>
        <div className="flex flex-col gap-0.5 text-sm">
          {b.drinks.map(({ drink, mixOz, site }) => (
            <div key={drink.id}>
              <span className="font-semibold">{drink.name.trim() || '(unnamed)'}:</span>{' '}
              {oz1(mixOz)} oz mix
              {site.map((ing, i) => (
                <span key={i}>
                  {' + '}{oz1(Number(ing.oz))} oz {ing.name.trim()}
                  {sourceOf(state, ing) === 'venue' && <span className="text-faint"> (venue tap)</span>}
                </span>
              ))}
              {drink.garnish ? <span className="text-faint"> · {drink.garnish}</span> : null}
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="text-faint text-[10px] uppercase tracking-widest font-semibold mb-1">Containers to fill</div>
        {b.bars.length ? (
          <table className="tbl">
            <thead>
              <tr><th>Bar</th><th>Container</th><th className="td-num">How many</th><th className="td-num">Mix</th></tr>
            </thead>
            <tbody>
              {b.bars.map((r) => (
                <tr key={`${r.bar.id}:${r.vessel}`}>
                  <td className="font-semibold">{r.bar.name}</td>
                  <td>{VESSELS[r.vessel] ?? r.vessel} <span className="text-faint text-xs">({fmtInt(r.vesselOz)} oz)</span></td>
                  <td className="td-num font-semibold">{r.containers}</td>
                  <td className="td-num text-muted">{amount(r.oz)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="text-faint text-sm">Not on a bar yet — the total above is its full share of servings.</div>
        )}
      </div>
    </div>
  )
}

export default function PrepTab({ state }) {
  const { batches, noPrep } = calcPrep(state)
  const totalOz = batches.reduce((s, b) => s + b.totalOz, 0)
  return (
    <>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-faint text-sm max-w-3xl">
          The pre-made mixes: juices, syrups and anything else marked "Pre-mix" on the Drinks tab. Liquor, soda,
          beer and the venue's taps are poured at the bar. Totals include the {state.event.overageMix}% mix overage;
          drinks with the same mix share one batch.
        </p>
        <button className="btn print:hidden" onClick={() => window.print()}>Print</button>
      </div>

      {batches.length > 0 ? (
        <div className="card flex gap-6 flex-wrap">
          <div><div className="text-faint text-xs">Mixes to make</div><div className="font-mono text-lg">{batches.length}</div></div>
          <div><div className="text-faint text-xs">All mixes together</div><div className="font-mono text-lg">{gal(totalOz)} gal</div></div>
        </div>
      ) : (
        <div className="card text-faint text-sm text-center py-8">Nothing to pre-mix yet. Active drinks with juices or syrups show up here.</div>
      )}

      {batches.map((b) => <Batch key={b.key} b={b} state={state} />)}

      {noPrep.length > 0 && (
        <div className="card break-inside-avoid">
          <div className="text-faint text-[10px] uppercase tracking-widest font-semibold mb-1">Nothing to pre-mix — poured at the bar</div>
          <div className="text-sm text-muted">{noPrep.map((d) => d.name.trim() || '(unnamed)').join(' · ')}</div>
        </div>
      )}
    </>
  )
}
