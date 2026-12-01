import {Feature} from '../interfaces/character.interface';
import {Character} from '../utils/character.class';

// metamagic (Core Rulebook, chapter 5: metamagic feats), for any metamagic feat or rod: a feat with its spell level adjustment
// (Feature.metamagic, from its page: Empower Spell +2, Extend Spell +1, Quicken Spell +4). a spell with metamagic takes
// a slot that many levels higher: a prepared caster prepares it there, a spontaneous caster spends a slot of that level
// and casts it as a full-round action (a standard action spell; a quickened one stays as it was). Heighten Spell raises
// the spell's own level to the slot's (its DC and its level effects), any number of levels. what each metamagic does
// to the spell is written on its feat, judged at the table

export interface Metamagic {
  // the levels it adds to the slot (a free one's are its feat's, told, and left out when the library lacks the feat)
  levels?: number;
  // it raises the spell's own level to the slot's (Heighten Spell), as many levels as the caster chooses
  heightens?: boolean;
  // it is applied without raising the slot, to a spell of upTo level or lower, each time a use of its entry's charges
  // (a metamagic rod: Core Rulebook, rods, three a day, a lesser rod's spells of 3rd level or lower). its levels are its
  // metamagic feat's, told. a prepared caster applies it as it casts, not as it prepares; a spontaneous caster still
  // casts a full-round action; one such on a spell, with any feats of the caster's own
  free?: {upTo: number};
}

// what applies metamagic: the character's metamagic feats, and any entry with metamagic (a metamagic rod's, given by
// its item while held)
const SOURCE_LISTS = ['feats', 'specialAttack', 'specialQuality', 'defensiveAbilities'] as const;
export const metamagicSources = (applied: Character): Feature[] =>
  SOURCE_LISTS.flatMap(list => (applied[list] as Feature[] | undefined) || []).filter(f => f?.metamagic);
// (the feats, for what a caster prepares: a free metamagic is applied as it casts)
export const metamagicFeats = (applied: Character): Feature[] => metamagicSources(applied).filter(f => !f.metamagic!.free);

const named = (sources: Feature[], name: string) => sources.find(f => (f.name || '').toLowerCase() === name.trim().toLowerCase());
// the free metamagic among these names (a rod's), whose uses a cast spends
export const freeMetamagic = (applied: Character, names: string[]): Feature[] =>
  names.map(name => named(metamagicSources(applied), name)).filter((f): f is Feature => !!f?.metamagic?.free);

// the slot a spell of baseLevel takes with this metamagic (by name), or what is wrong: metamagic the character does
// not have, a heightened spell's slot below its own level, a free metamagic on a spell above its level, with no uses
// left, or two on one spell
export const metamagicSlot = (
  applied: Character, baseLevel: number, names: string[], heightenedTo?: number,
): {level?: number, error?: string} => {
  const sources = metamagicSources(applied);
  let level = baseLevel;
  let free = 0;
  for (const name of names) {
    const source = named(sources, name);
    if (!source) return {error: `the character has no metamagic ${name}${sources.length ? ` (it has ${sources.map(f => f.name).join(', ')})` : ''}`};
    const without = source.metamagic!.free;
    if (without) {
      if (++free > 1) return {error: 'one metamagic rod on a spell'};
      if (baseLevel > Number(without.upTo)) return {error: `${source.name} works on spells of level ${without.upTo} or lower`};
      if (source.charges && (Number(source.charges.current) || 0) <= 0) return {error: `${source.name} has no uses left`};
      continue;
    }
    level += Number(source.metamagic!.levels) || 0;
  }
  const heighten = names.some(n => named(sources, n)?.metamagic?.heightens);
  if (heighten) {
    if (heightenedTo === undefined) return {error: 'a heightened spell needs the level it is heightened to'};
    if (heightenedTo < baseLevel) return {error: `a spell is heightened to its own level (${baseLevel}) or higher`};
    level += heightenedTo - baseLevel;
  }
  return {level};
};

// the metamagic a list names, comma separated as the AI writes it: the character's own names first, whole, as a rod's
// has a comma of its own ("Rod of Metamagic, Empower (lesser)"), then what is left between the commas
export const metamagicNamesIn = (applied: Character, text: string): string[] => {
  let rest = `,${text},`;
  const found: string[] = [];
  for (const name of metamagicSources(applied).map(f => f.name || '').filter(Boolean).sort((a, b) => b.length - a.length)) {
    const at = rest.toLowerCase().indexOf(name.toLowerCase());
    if (at < 0 || !/^\s*,/.test(rest.slice(at + name.length)) || !/,\s*$/.test(rest.slice(0, at))) continue;
    found.push(name);
    rest = rest.slice(0, at) + rest.slice(at + name.length);
  }
  return [...found, ...rest.split(',').map(n => n.trim()).filter(Boolean)];
};

// "Fireball (Empower Spell, Extend Spell)"
export const metamagicName = (spell: string, names: string[] | undefined): string =>
  names?.length ? `${spell} (${names.join(', ')})` : spell;
