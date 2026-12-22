-- Pre-made mixes: a planner_drinks row of type 'mix' whose ingredients are
-- its sub-ingredients. Drinks use a mix by naming it as an ingredient; the
-- bars get the mix, buying counts what's in it (calcPrep / expandIngredient in
-- src/lib/plannerCalc.js). The year copy (planner_replace) needs no change.
-- Safe to run more than once.

alter table public.planner_drinks drop constraint if exists planner_drinks_type_check;
alter table public.planner_drinks add constraint planner_drinks_type_check
  check (type in ('cocktail', 'shot', 'beer', 'na', 'mix'));
