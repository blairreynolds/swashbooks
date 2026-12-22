// Pre-made mixes (a mix with sub-ingredients, used by drinks as an
// ingredient), the venue's taps, shot drinks and inactive drinks — the pure
// calc, plus migrations 015–016 on the real chain and the year copy (PGlite).
// Made-up recipes. Run: npm run test:db
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { rowsToState, stateToPayload } from '../../src/lib/plannerModel.js'
import {
  calcPrep, expandIngredient, findMix, ingredientCatalog, calcTotalMixOz, sourceOf, setIngredientSource,
  calcShoppingList, calcByBar, calcNeededIngredients, effectiveServings, getServingsPerCocktail, mixContainers, splitPremix,
} from '../../src/lib/plannerCalc.js'

let pass = 0, fails = 0
const out = []
const check = (label, cond, detail = '') => { cond ? pass++ : fails++; out.push(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  [' + detail + ']' : ''}`) }
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol

const I = (name, oz, source) => ({ name, oz, source })
const drink = (id, type, name, ingredients, active = true) => ({ id, event_year_id: 'y', type, name, active, serving_oz: 5, description: '', garnish: '', notes: '', ingredients, sort_order: 0 })
const plan = {
  settings: { event_year_id: 'y', attendees: 100, drinks_per: 2, snp_oz: 32, gal_oz: 128, bucket_oz: 512, bottle_oz: 25.4, overage_spirits: 10, overage_mix: 10, overage_garnish: 20 },
  bars: [
    { id: 'a', name: 'Alpha', volume_weight: 1, equipment: [], sort_order: 0, tap_count: 0 },
    { id: 'b', name: 'Bravo', volume_weight: 1, equipment: [], sort_order: 1, tap_count: 0 },
  ],
  drinks: [
    // Grog Mix: 2 parts orange juice to 1 part honey syrup, in a batch of 6 oz
    drink('gmix', 'mix', 'Grog Mix', [I('Orange Juice', 4, 'rd'), I('Honey Syrup', 2, 'you')]),
    drink('tmix', 'mix', 'Toddy Mix', []), // no recipe yet
    drink('grog', 'cocktail', 'Grog', [I('Grog Mix', 3, 'you'), I('Dark Rum', 1.5, 'beam')]),
    drink('grogna', 'na', 'Grog N/A', [I(' grog mix', 3, 'you'), I('Soda Water', 2, 'you')]),
    drink('cola', 'cocktail', 'Rum & Cola', [I('Dark Rum', 1.5, 'beam'), I('Cola', 4, 'nick')]),
    drink('shot', 'shot', 'Rum shot', [I('White Rum', 1.5, 'sponsor')]),
    drink('off', 'cocktail', 'Retired', [I('Lime Juice', 1, 'rd'), I('Gin', 1.5, 'beam')], false),
    drink('loose', 'cocktail', 'Not on a bar', [I('Lime Juice', 1, 'rd'), I('Gin', 1.5, 'beam')]),
    drink('toddy', 'cocktail', 'Toddy', [I('Toddy Mix', 1, 'you'), I('Whiskey', 1.5, 'beam'), I('Hot Water', 2, 'venue')]),
  ],
  assignments: [
    { id: 'a1', bar_id: 'a', drink_id: 'grog', vessel: 'snp', override_servings: 0, sort_order: 0 },
    { id: 'a2', bar_id: 'b', drink_id: 'grog', vessel: 'snp', override_servings: 0, sort_order: 0 },
    { id: 'a3', bar_id: 'a', drink_id: 'grogna', vessel: 'snp', override_servings: 20, sort_order: 1 },
    { id: 'a4', bar_id: 'a', drink_id: 'cola', vessel: 'snp', override_servings: 0, sort_order: 2 },
    { id: 'a5', bar_id: 'b', drink_id: 'shot', vessel: 'bottle', override_servings: 0, sort_order: 1 },
    { id: 'a6', bar_id: 'b', drink_id: 'off', vessel: 'snp', override_servings: 99, sort_order: 2 },
    { id: 'a7', bar_id: 'b', drink_id: 'toddy', vessel: 'can', override_servings: 10, sort_order: 3 },
  ],
  inventory: [
    { id: 'i1', name: 'Dark Rum', source: 'beam', unit: 'bottles', category: null, sort_order: 0 },
    { id: 'i2', name: 'Cola', source: 'venue', unit: 'oz', category: null, sort_order: 1 },
    { id: 'i3', name: 'Honey Syrup', source: 'you', unit: 'oz', category: 'syrups', sort_order: 2 },
    { id: 'i4', name: 'Grog Mix', source: 'you', unit: 'oz', category: null, sort_order: 3 },
  ],
  taps: [],
}
const state = rowsToState(plan, { label: 'Test' })

// ── Inactive drinks and shots ──
const perCocktail = getServingsPerCocktail(state) // grog, cola, loose, toddy = 4 active cocktails
check('A shot, an N/A drink and a mix don\'t take a share of the cocktail split', near(perCocktail, 200 / 4), perCocktail)
check('An inactive drink serves nothing, even with an override', effectiveServings(state, { drinkId: 'off', override: 99 }, 'b') === 0)
check('An inactive drink adds nothing to what\'s needed', !calcNeededIngredients(state)['gin'] || near(calcNeededIngredients(state)['gin'], 1.5 * 50 * 1.1), JSON.stringify(calcNeededIngredients(state)['gin']))
check('An inactive drink leaves no 0 oz rows on a bar\'s list', !calcByBar(state).find((r) => r.bar.id === 'b').ingredients.some((i) => i.name === 'Lime Juice'))

// ── The venue's taps ──
check('An Inventory row on the venue\'s taps makes the ingredient venue in every drink', sourceOf(state, { name: 'cola', source: 'nick' }) === 'venue')
check('Otherwise an ingredient keeps its own source', sourceOf(state, { name: 'Dark Rum', source: 'you' }) === 'you' && sourceOf(state, { name: 'Hot Water', source: 'venue' }) === 'venue')
const shop = calcShoppingList(state)
check('Venue items are listed apart, not under who buys them', shop.venue.Cola && !shop.nick.Cola && shop.venue['Hot Water'], Object.keys(shop.venue).join())
check('Distribution marks venue items as venue', calcByBar(state).find((r) => r.bar.id === 'a').ingredients.find((i) => i.name === 'Cola').source === 'venue')
const marked = setIngredientSource(plan, 'COLA ', 'venue')
check('Marking an Inventory item venue marks it in the drinks that use it, and only those', marked.map((c) => c.id).join() === 'cola' && marked[0].ingredients[1].source === 'venue' && marked[0].ingredients[0].source === 'beam')
check('Nothing to change when the drinks already match', setIngredientSource({ drinks: [{ id: 'x', ingredients: [{ name: 'Cola', source: 'venue' }] }] }, 'Cola', 'venue').length === 0)

// ── Mixes: the bars get the mix, buying counts what's in it ──
check('A drink ingredient naming a mix (any case/spacing) is that mix', findMix(state, ' GROG mix ')?.id === 'gmix' && !findMix(state, 'Orange Juice'))
const ex = expandIngredient(state, { name: 'Grog Mix', oz: 3, source: 'you' })
check('A mix breaks down into its sub-ingredients, scaled to the amount used', ex.length === 2 && near(ex[0].oz, 2) && near(ex[1].oz, 1) && ex[0].source === 'rd')
check('A mix with no recipe yet counts as itself', expandIngredient(state, { name: 'Toddy Mix', oz: 1 })[0].name === 'Toddy Mix')
const grogSrv = 50 + 20 // Grog at the even split over two bars; the N/A has an override of 20
const shop2 = calcShoppingList(state)
check('Shopping counts what\'s in the mix (Grog + N/A), with mix overage', near(shop2.rd['Orange Juice'].oz, grogSrv * 2 * 1.1) && near(shop2.you['Honey Syrup'].oz, grogSrv * 1 * 1.1), shop2.rd['Orange Juice']?.oz)
check('…and never the mix itself', !Object.values(shop2).some((g) => g['Grog Mix'] || g[' grog mix']))
check('…except a mix with no recipe yet', shop2.you['Toddy Mix'] && near(shop2.you['Toddy Mix'].oz, 10 * 1.1))
const alphaOut = calcByBar(state).find((r) => r.bar.id === 'a').ingredients
check('The bar gets the mix whole, marked as a mix, not its juices', alphaOut.find((i) => i.name === 'Grog Mix')?.isMix && !alphaOut.some((i) => i.name === 'Orange Juice'))
const need = calcNeededIngredients(state)
check('Inventory needs both the made mix (for a row counting it) and what goes in it', near(need['grog mix'], grogSrv * 3 * 1.1) && near(need['orange juice'], grogSrv * 2 * 1.1), `${need['grog mix']} ${need['orange juice']}`)
const cat2 = ingredientCatalog(plan)
check('The ingredient picker lists mixes as their own group', cat2.find((c) => c.name === 'Grog Mix')?.category === 'mix' && cat2.find((c) => c.name === 'Grog Mix').isMix)
check('A mix\'s own picker offers no mixes', !ingredientCatalog(plan, { mixes: false }).some((c) => c.isMix || c.name === 'Grog Mix'))

const prep = calcPrep(state)
check('One entry per mix, in order', prep.map((m) => m.mix.id).join() === 'gmix,tmix')
const grog = prep[0]
check('A mix used by a drink and its N/A version', grog.uses.map((u) => u.drink.id).sort().join() === 'grog,grogna')
check('Mix servings come from the bar assignments', near(grog.servings, grogSrv), grog.servings)
check('Mix to make = servings x mix per serving x mix overage', near(grog.totalOz, grogSrv * 3 * 1.1), grog.totalOz)
check('Recipe per gallon keeps the proportions', near(grog.ingredients[0].perGallon, 128 * 2 / 3) && near(grog.ingredients[1].perGallon, 128 / 3))
check('Recipe totals for the event add up to the mix', near(grog.ingredients.reduce((s, i) => s + i.totalOz, 0), grog.totalOz))
check('Per serving: the mix plus what\'s poured at the bar', grog.uses.find((u) => u.drink.id === 'grog').others.map((i) => i.name).join() === 'Dark Rum')
const alpha = grog.bars.find((r) => r.bar.id === 'a')
check('Per bar: both drinks\' mix together, one Stor\'n Pour + backup gallon jugs for the rest', alpha && near(alpha.oz, (25 + 20) * 3 * 1.1) && alpha.snp === 1 && alpha.gallons === Math.ceil((148.5 - 32) / 128), alpha && `${alpha.oz} ${alpha.snp} ${alpha.gallons}`)
const ev = { snpOz: 32, galOz: 128 }
const mc = (oz) => { const c = mixContainers(ev, oz); return `${c.snp}+${c.gallons}` }
const sizes = [0, 20, 32, 33, 160, 161, 1000]
check('Containers: a Stor\'n Pour holds the first 32 oz, then whole gallon jugs', sizes.map(mc).join() === '0+0,1+0,1+0,1+1,1+1,1+2,1+8', sizes.map(mc).join())
check('A mix\'s totals add up its bars', grog.snp === grog.bars.length && grog.gallons === grog.bars.reduce((t, r) => t + r.gallons, 0))
const toddy = prep[1]
check('A mix with no recipe still shows how much to make', !toddy.hasRecipe && near(toddy.totalOz, 10 * 1.1) && !toddy.ingredients.length)
check('A bar whose serving vessel is cans still gets one Stor\'n Pour of the mix', toddy.bars[0].snp === 1 && toddy.bars[0].gallons === 0)
check('Setup\'s total mix volume is all the mixes to make', near(calcTotalMixOz(state), grog.totalOz + toddy.totalOz))
const off = calcPrep({ ...state, drinks: state.drinks.map((d) => (d.id === 'grog' ? { ...d, active: false } : d)) })[0]
check('An inactive drink makes no mix', off.uses.map((u) => u.drink.id).join() === 'grogna' && near(off.totalOz, 20 * 3 * 1.1))

// ── New-drink pop-up: ticked ingredients become a pre-mix ──
const rowsIn = [
  { name: 'Dark Rum', oz: 1.5, source: 'beam' },
  { name: ' Lime Juice ', oz: 0.75, source: 'rd', premix: true },
  { name: 'Honey Syrup', oz: 0.5, source: 'you', premix: true, touched: true },
  { name: 'Soda Water', oz: 3, source: 'venue' },
  { name: '', oz: 1, source: 'you', premix: true },
  { name: 'Mint', oz: 0, source: 'you', premix: true },
]
const sp = splitPremix(state, rowsIn, '  Pirate Mix ')
check('Ticked ingredients become the mix\'s sub-ingredients (trimmed, only name/oz/source)',
  JSON.stringify(sp.mixIngredients) === JSON.stringify([{ name: 'Lime Juice', oz: 0.75, source: 'rd' }, { name: 'Honey Syrup', oz: 0.5, source: 'you' }]))
check('The drink gets one line of the mix where the first ticked row was, the rest as they were',
  sp.ingredients.map((i) => `${i.oz} ${i.name}`).join(', ') === '1.5 Dark Rum, 1.25 Pirate Mix, 3 Soda Water', sp.ingredients.map((i) => `${i.oz} ${i.name}`).join(', '))
check('Blank rows and rows with no amount are dropped', !sp.ingredients.some((i) => !i.name || i.name === 'Mint'))
const none = splitPremix(state, rowsIn.map((r) => ({ ...r, premix: false })), 'x')
check('Nothing ticked: no mix, the drink keeps its ingredients', none.mixIngredients === null && none.ingredients.length === 4)
const reuse = splitPremix(state, [{ name: 'grog mix', oz: 3, source: 'you', premix: true }, { name: 'Dark Rum', oz: 1.5, source: 'beam' }], 'New')
check('An existing mix picked as an ingredient stays a plain line (no mix inside a mix)', reuse.mixIngredients === null && reuse.ingredients[0].name === 'grog mix')

// ── Database: shots, venue and prep survive saving and the year copy ──
const REPO = fileURLToPath(new URL('../..', import.meta.url))
const read = (p) => readFileSync(`${REPO}${p}`, 'utf8').replace(/\r/g, '')
const db = new PGlite()
await db.exec(`
  create role authenticated nologin; create role anon nologin; create role service_role nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
`)
for (const m of ['001_init', '002_import_presets', '003_planner', '004_crew_budget_lines', '005_sponsors', '006_tab_permissions',
  '007_function_hardening', '008_sponsor_stage_follow_ups', '009_sponsor_email', '011_pitch_voice', '012_planner_taps',
  '013_one_tap_per_keg', '014_inventory_category', '015_shot_drinks', '016_mix_drinks']) await db.exec(read(`supabase/migrations/${m}.sql`))
await db.exec(read('supabase/migrations/016_mix_drinks.sql')) // re-runnable
await db.exec(`grant usage on schema public, auth, storage to authenticated, anon;
  grant all on all tables in schema public to authenticated, anon;`)
const PLANNER = 'b0000000-0000-0000-0000-000000000002'
await db.exec(`insert into auth.users (id, email) values ('a0000000-0000-0000-0000-000000000001', 'admin@x'), ('${PLANNER}', 'p@x');
  update profiles set tabs = '{planner}' where id = '${PLANNER}';
  insert into event_years (label, event_date) values ('Ball 2027', '2027-01-16'), ('Ball 2028', '2028-01-15');`)
const Y27 = (await db.query(`select id from event_years where label = 'Ball 2027'`)).rows[0].id
const Y28 = (await db.query(`select id from event_years where label = 'Ball 2028'`)).rows[0].id
async function as(who, sql, params) {
  await db.exec('begin')
  try {
    await db.exec('set local role authenticated')
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, role: 'authenticated' })])
    const r = await db.query(sql, params)
    await db.exec('commit')
    return { ok: true, rows: r.rows }
  } catch (e) { await db.exec('rollback'); return { ok: false, error: e.message } }
}

let r = await as(PLANNER, 'select planner_replace($1, $2)', [Y27, JSON.stringify(stateToPayload(state))])
check('Planner crew can save a plan with mixes, a shot and venue items', r.ok, r.error)
r = await as(PLANNER, `update planner_drinks set type = 'mojito' where name = 'Rum shot'`)
check('A drink type outside the list is still refused', !r.ok)
const full = async (y) => {
  const q = async (sql) => (await db.query(sql, [y])).rows
  const bars = await q('select * from planner_bars where event_year_id = $1')
  return {
    settings: (await q('select * from planner_settings where event_year_id = $1'))[0],
    bars, drinks: await q('select * from planner_drinks where event_year_id = $1'),
    inventory: await q('select * from planner_inventory where event_year_id = $1'),
    assignments: (await db.query('select * from planner_assignments where bar_id = any($1)', [bars.map((b) => b.id)])).rows,
    taps: [],
  }
}
const s27 = rowsToState(await full(Y27), { label: 'Ball 2027' })
r = await as(PLANNER, 'select planner_replace($1, $2)', [Y28, JSON.stringify(stateToPayload(s27))])
const s28 = rowsToState(await full(Y28), { label: 'Ball 2028' })
const d28 = (name) => s28.drinks.find((d) => d.name === name)
check('Copying to another year keeps the shot', r.ok && d28('Rum shot')?.type === 'shot', r.error)
check('…the venue source', d28('Toddy').ingredients.find((i) => i.name === 'Hot Water').source === 'venue' && s28.inventory.find((i) => i.name === 'Cola').source === 'venue')
check('…and the mixes with their recipes', d28('Grog Mix')?.type === 'mix' && d28('Grog Mix').ingredients.length === 2)
const p28 = calcPrep(s28)
check('The copied year makes the same mixes', p28.length === prep.length && near(p28.reduce((s, m) => s + m.totalOz, 0), prep.reduce((s, m) => s + m.totalOz, 0)))

console.log(out.join('\n'))
console.log(`\n${pass} passed, ${fails} failed`)
process.exit(fails ? 1 : 0)
