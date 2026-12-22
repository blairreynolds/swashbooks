// Prep (pre-made mix vs. poured on site), the venue's taps, shot drinks and
// inactive drinks — the pure calc, plus migration 015 on the real 001–015
// chain and the year copy (PGlite). Made-up recipes. Run: npm run test:db
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { rowsToState, stateToPayload } from '../../src/lib/plannerModel.js'
import {
  calcPrep, prepOf, defaultPrep, sourceOf, setIngredientSource, calcShoppingList, calcByBar,
  calcNeededIngredients, effectiveServings, getServingsPerCocktail,
} from '../../src/lib/plannerCalc.js'

let pass = 0, fails = 0
const out = []
const check = (label, cond, detail = '') => { cond ? pass++ : fails++; out.push(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  [' + detail + ']' : ''}`) }
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol

const I = (name, oz, source, prep) => ({ name, oz, source, ...(prep ? { prep } : {}) })
const drink = (id, type, name, ingredients, active = true) => ({ id, event_year_id: 'y', type, name, active, serving_oz: 5, description: '', garnish: '', notes: '', ingredients, sort_order: 0 })
const plan = {
  settings: { event_year_id: 'y', attendees: 100, drinks_per: 2, snp_oz: 32, gal_oz: 128, bucket_oz: 512, bottle_oz: 25.4, overage_spirits: 10, overage_mix: 10, overage_garnish: 20 },
  bars: [
    { id: 'a', name: 'Alpha', volume_weight: 1, equipment: [], sort_order: 0, tap_count: 0 },
    { id: 'b', name: 'Bravo', volume_weight: 1, equipment: [], sort_order: 1, tap_count: 0 },
  ],
  drinks: [
    drink('grog', 'cocktail', 'Grog', [I('Orange Juice', 2, 'rd'), I('Honey Syrup', 1, 'you'), I('Dark Rum', 1.5, 'beam')]),
    drink('grogna', 'na', 'Grog N/A', [I('orange juice', 2, 'rd'), I('Honey Syrup', 1, 'you'), I('Soda Water', 2, 'you')]),
    drink('cola', 'cocktail', 'Rum & Cola', [I('Dark Rum', 1.5, 'beam'), I('Cola', 4, 'nick')]),
    drink('shot', 'shot', 'Rum shot', [I('White Rum', 1.5, 'sponsor')]),
    drink('off', 'cocktail', 'Retired', [I('Lime Juice', 1, 'rd'), I('Gin', 1.5, 'beam')], false),
    drink('loose', 'cocktail', 'Not on a bar', [I('Lime Juice', 1, 'rd'), I('Gin', 1.5, 'beam')]),
    drink('toddy', 'cocktail', 'Toddy', [I('Lemon Juice', 1, 'rd'), I('Whiskey', 1.5, 'beam'), I('Hot Water', 2, 'venue'), I('Bitters', 0.1, 'you', 'site')]),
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
  ],
  taps: [],
}
const state = rowsToState(plan, { label: 'Test' })

// ── Inactive drinks and shots ──
const perCocktail = getServingsPerCocktail(state) // grog, cola, loose, toddy = 4 active cocktails
check('A shot and an N/A drink don\'t take a share of the cocktail split', near(perCocktail, 200 / 4), perCocktail)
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

// ── What goes in the pre-made mix ──
check('Juices and syrups default to the mix', defaultPrep({ name: 'Orange Juice' }, state) === 'mix' && defaultPrep({ name: 'Honey Syrup' }, state) === 'mix')
check('Liquor, soda, beer and garnish default to on site', ['Dark Rum', 'Soda Water', 'IPA', 'Mint sprig'].every((n) => defaultPrep({ name: n }, state) === 'site'))
check('A venue item is always on site', defaultPrep({ name: 'Cola' }, state) === 'site' && defaultPrep({ name: 'Mystery', source: 'venue' }, state) === 'site')
check('An ingredient\'s own choice beats the default', prepOf({ name: 'Bitters', prep: 'site' }, state) === 'site' && prepOf({ name: 'Dark Rum', prep: 'mix' }, state) === 'mix')

const { batches, noPrep } = calcPrep(state)
const grog = batches.find((b) => b.drinks.some((d) => d.drink.id === 'grog'))
check('A drink and its N/A version with the same mix share one batch', grog && grog.drinks.map((d) => d.drink.id).sort().join() === 'grog,grogna')
const grogSrv = 50 + 20 // grog at the even split over two bars; N/A has an override of 20
check('Batch servings come from the bar assignments', near(grog.servings, grogSrv), grog.servings)
check('Batch total = servings x mix per serving x mix overage', near(grog.totalOz, grogSrv * 3 * 1.1), grog.totalOz)
const oj = grog.ingredients.find((i) => i.name.toLowerCase() === 'orange juice')
check('Recipe per gallon keeps the proportions (2 : 1 of 3 oz)', near(oj.perGallon, 128 * 2 / 3) && near(grog.ingredients.find((i) => i.name === 'Honey Syrup').perGallon, 128 / 3))
check('The mix leaves out the liquor and the soda', grog.ingredients.length === 2 && grog.drinks.find((d) => d.drink.id === 'grog').site[0].name === 'Dark Rum')
const alpha = grog.bars.find((r) => r.bar.id === 'a')
check('Containers per bar: both drinks\' mix at one bar, rounded up', alpha && near(alpha.oz, (25 + 20) * 3 * 1.1) && alpha.containers === Math.ceil((45 * 3.3) / 32), alpha && `${alpha.oz} ${alpha.containers}`)
const toddy = batches.find((b) => b.drinks.some((d) => d.drink.id === 'toddy'))
check('A bar serving from cans gets its mix in gallon jugs', toddy.bars[0].vessel === 'gallon' && toddy.bars[0].vesselOz === 128)
check('Ingredients marked on site stay out of the mix', toddy.ingredients.map((i) => i.name).join() === 'Lemon Juice')
const loose = batches.find((b) => b.drinks.some((d) => d.drink.id === 'loose'))
check('An active cocktail on no bar counts at its full share, with no containers', loose && near(loose.servings, perCocktail) && !loose.bars.length)
check('Drinks with nothing to pre-mix are listed apart', noPrep.map((d) => d.id).sort().join() === 'cola,shot', noPrep.map((d) => d.id).join())
check('Inactive drinks aren\'t prepped', !batches.some((b) => b.drinks.some((d) => d.drink.id === 'off')) && !noPrep.some((d) => d.id === 'off'))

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
  '013_one_tap_per_keg', '014_inventory_category', '015_shot_drinks']) await db.exec(read(`supabase/migrations/${m}.sql`))
await db.exec(read('supabase/migrations/015_shot_drinks.sql')) // re-runnable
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
check('Planner crew can save a plan with a shot, venue items and prep choices', r.ok, r.error)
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
check('…and each ingredient\'s prep choice (automatic ones stay automatic)',
  d28('Toddy').ingredients.find((i) => i.name === 'Bitters').prep === 'site' && !('prep' in d28('Toddy').ingredients.find((i) => i.name === 'Lemon Juice')))
const p28 = calcPrep(s28)
check('The copied year preps the same mixes', p28.batches.length === batches.length && near(p28.batches.reduce((s, b) => s + b.totalOz, 0), batches.reduce((s, b) => s + b.totalOz, 0)))

console.log(out.join('\n'))
console.log(`\n${pass} passed, ${fails} failed`)
process.exit(fails ? 1 : 0)
