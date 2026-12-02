import {gpToPurse} from '../utils/wealth.util';
import {hasOutfit, isOutfit} from '../ai/gear-prices';
import {ApplyCharacterService} from '../apply-character.service';
import {FeatureList} from '../ai/builders';
import {AddLevelOptions, addClassLevel} from '../ai/level-up';
import {classLevelFromLibrary, featureFromLibrary, raceFromLibrary} from '../ai/library-tools';
import {unmetPrerequisitesOf} from '../rules/prerequisites';
import {Character} from '../utils/character.class';
import {LibraryEntry} from './library-entry';
import {LibraryService} from './library.service';
import {ItemEntry, ItemOrder, SpellItemOrder, composeItem, spellItem, AddOnOrder} from './library-items';
import {Item} from '../utils/item.class';
import {itemsToUnequip} from '../utils/equipment.util';

// taking an entry of the library onto the character: a race, a class level, a feat, trait or drawback. the same code
// for the player (the pickers of library-picker/) and the AI (its set_race, add_class_level and create_feature with
// library_id), each one named undo step. what differs is held to the one taking it: the AI is refused until every pick
// is given and a feat's prerequisites are met; the player may leave picks for later (each a sub-step of the creation,
// creation-steps.ts) and is warned of unmet prerequisites, never refused (a GM may allow it)

// the player's picks by the choices' ids ({"ability": "str"}), or the AI's as JSON text
export type Picks = {[choice: string]: string} | string;
export interface TakeResult {
  done?: string;
  error?: string;
  problems?: string[];
  warnings?: string[];
  notes?: string[];
  // an item taken: it, and what all of it costs in gp, for the player's Pay (never paid by taking it)
  item?: Item;
  price?: number;
}

export interface TakeRace {
  raceId: string;
  // alternate racial traits of the race, by their ids
  alternates?: string[];
  picks?: Picks;
}

export const takeRace = async (service: ApplyCharacterService, library: LibraryService, take: TakeRace, later = true): Promise<TakeResult> =>
  await raceFromLibrary(service, library, {
    library_id: take.raceId, alternate_traits: take.alternates || [], choices: take.picks || {}, picks_later: later,
  }) as TakeResult;

export interface TakeClassLevel {
  classId: string;
  // archetypes of the class taken at this level, by their ids
  archetypes?: string[];
  // picks of the library's choices the level's features name (a ranger's favored enemy)
  picks?: Picks;
  // picks of the features it gains that leave one ({"Nature Bond": "animal companion"})
  featureChoices?: Picks;
  favored?: {bonus: 'hp' | 'skill' | 'other', option?: string, choices?: Picks};
  // the hit die rolled for a level past the character's 1st
  rolledHp?: number;
  abilityIncrease?: string;
}

export const takeClassLevel = async (
  service: ApplyCharacterService, library: LibraryService, take: TakeClassLevel, options: AddLevelOptions = {picksLater: true},
): Promise<TakeResult> => {
  const args: {[name: string]: unknown} = {
    library_id: take.classId, library_archetypes: take.archetypes || [], choices: take.picks || {}, picks_later: !!options.picksLater,
    ...(take.featureChoices && Object.keys(take.featureChoices).length ? {feature_choices: take.featureChoices} : {}),
    ...(take.favored ? {favored_class_bonus: take.favored.bonus, favored_class_option: take.favored.option, favored_class_choices: take.favored.choices} : {}),
    ...(take.rolledHp ? {rolled_hp: take.rolledHp} : {}),
    ...(take.abilityIncrease ? {ability_increase: take.abilityIncrease} : {}),
  };
  const built = await classLevelFromLibrary(service, library, args);
  if (!built.level) return {error: built.error};
  return addClassLevel(service, {...args, class_name: built.level.entry.name}, built.level, options) as TakeResult;
};

export interface TakeFeature {
  entryId: string;
  // the list it goes in: a trait's traits, a drawback's drawbacks, a feat's feats unless said
  list?: FeatureList;
  picks?: Picks;
}

// where an entry goes when no list is said
export const listOf = (entry: Pick<LibraryEntry, 'kind' | 'facts'>): FeatureList =>
  entry.kind === 'trait' ? (entry.facts?.['category'] === 'Drawback' ? 'drawbacks' : 'traits') : 'feats';

// a feat's prerequisites the character doesn't meet, by its prerequisites text
export const unmetOf = (applied: Character, prerequisites: unknown): string[] => {
  const text = Array.isArray(prerequisites) ? prerequisites.join(', ') : String(prerequisites ?? '').trim();
  return text && !/^none$/i.test(text) ? unmetPrerequisitesOf(applied, text) : [];
};

export const takeFeature = async (
  service: ApplyCharacterService, library: LibraryService, take: TakeFeature, options: {refuseUnmet?: boolean, picksLater?: boolean} = {picksLater: true},
): Promise<TakeResult> => {
  const taken = await featureFromLibrary(library, {library_id: take.entryId, choices: take.picks || {}, picks_later: !!options.picksLater});
  if (!('features' in taken) || !taken.features || !taken.entry) return taken as TakeResult;
  const {features, entry} = taken;
  const list = take.list || listOf(entry);
  const unmet = list === 'feats' ? features.flatMap(f => unmetOf(service.applied(), f.prerequisites)) : [];
  if (options.refuseUnmet && unmet.length) {
    return {error: `nothing was added: the character does not meet the prerequisites of ${entry.name}: ${unmet.join('; ')}. Tell the player and suggest a feat it qualifies for`};
  }
  return service.labelled(`add ${entry.name}`, () => {
    for (const feature of features) service.consumeFeature({feature, destination: list});
    return {
      done: `added ${entry.name} from the library`,
      ...(unmet.length ? {warnings: [`the character does not meet the prerequisites of ${entry.name}: ${unmet.join('; ')}`]} : {}),
    };
  });
};

// an item from the library: what is taken (library-items.ts ItemOrder: its base entry, material, enhancement, special
// abilities, grade, size, picks), whether to equip it. a kit is each item in it. the price is the rules', the item
// keeps it as its cost; what it costs the character is paid as the rest of its gear is (the creation's gold)
// what is taken, equipped or not, and where it goes: a container's or a place's id (utils/containers.util.ts), left out
// for on the character. taking never pays: the player's Pay does (payGold)
export type TakeItem = ItemOrder & {equip?: boolean, into?: string};

// the entries an order's add-ons are: each one's, and its own special abilities'
const addOnIds = (extras: AddOnOrder[] | undefined): string[] =>
  (extras || []).flatMap(addOn => typeof addOn === 'string' ? [addOn] : [addOn.id, ...(addOn.abilities || [])]);

// every entry an order needs, read before it is put together: its base, parts, a specific item's base and parts
const entriesFor = async (library: LibraryService, ids: string[]): Promise<Map<string, ItemEntry>> => {
  const found = new Map<string, ItemEntry>();
  const queue = [...ids];
  while (queue.length) {
    const id = queue.shift()!;
    if (found.has(id)) continue;
    const entry = await library.get(id);
    if (entry?.kind !== 'item') continue;
    const item = entry as ItemEntry;
    found.set(id, item);
    // (a specific item's own parts too: its other end's abilities, its add-ons and theirs, a grade's parts)
    queue.push(...[item.data.base, item.data.madeOf, ...(item.data.abilities || []), ...(item.data.shield?.bash ? [item.data.shield.bash] : []),
      ...(item.data.second?.abilities || []), ...addOnIds(item.data.extras),
      ...Object.values(item.data.grades || {}).flatMap(g => [g.madeOf, ...(g.abilities || [])])]
      .filter((more): more is string => !!more));
    // a staff's spells are entries it is made from too (spellOf in library-items.ts)
    for (const cast of item.data.casts?.spells || []) {
      const spell = await library.get(cast.spell);
      if (spell) found.set(cast.spell, spell as unknown as ItemEntry);
    }
  }
  return found;
};

// puts an item on the character as one named undo step: equipped when asked (or while creating, what is worn or
// wielded), unless that would take something else off
const addItem = (service: ApplyCharacterService, item: Item, equip: boolean | undefined, label: string, into?: string): TakeResult => {
  const raw = service.raw();
  // (somewhere else than on the character: in a container or at a place, and then not equipped)
  const where = into ? (raw.inventory || []).find(i => i.id === into && i.container) ?? (raw.places || []).find(p => p.id === into) : undefined;
  if (into && !where) return {error: `there is no container or place ${into}`};
  if (where) { item.in = into; equip = false; }
  const wearable = ['weapon', 'armor', 'shield'].includes(item.type) || (!!item.slot && item.slot !== 'slotless');
  const notes: string[] = [];
  if (equip === true || (equip === undefined && !!raw.creation && wearable)) {
    const conflicts = itemsToUnequip(Object.assign(item, {equipped: true}), raw.inventory || []);
    if (conflicts.length) {
      item.equipped = false;
      notes.push(`${item.name} is not equipped: ${conflicts.map(i => i.name).join(' and ')} would have to come off`);
    }
  }
  return service.labelled(label, () => {
    service.update({inventory: [...(service.raw().inventory || []), item]});
    return {done: `added ${item.quantity > 1 ? `${item.quantity} ` : ''}${item.name}${item.equipped ? ' (equipped)' : ''}${where ? ` to ${where.name}` : ''} from the library`, item, ...(notes.length ? {notes} : {})};
  });
};

export const takeItem = async (service: ApplyCharacterService, library: LibraryService, take: TakeItem): Promise<TakeResult> => {
  const entries = await entriesFor(library, [take.base, ...(take.material ? [take.material] : []), ...(take.abilities || []), ...(take.second?.abilities || []), ...addOnIds(take.extras)]);
  const base = entries.get(take.base);
  if (!base) return {error: `${take.base} is no item of the library`};
  // a kit: each of its items, as one undo step (a potion, scroll or wand of it made from its spell)
  if (base.data.contents?.length) {
    const contents = base.data.contents;
    const parts = await entriesFor(library, contents.flatMap(c => 'id' in c ? [c.id] : []));
    const spells = new Map(await Promise.all(contents.flatMap(c => 'spell' in c ? [c.spell] : []).map(async id => [id, await library.get(id)] as const)));
    const made = contents.map(c => 'id' in c
      ? composeItem({base: c.id, grade: c.grade, quantity: c.quantity}, id => parts.get(id), Number(service.applied().size ?? 4))
      : spellItem({spell: c.spell, kind: c.kind, casterLevel: c.casterLevel, quantity: c.quantity}, spells.get(c.spell) as Parameters<typeof spellItem>[1]));
    const problems = made.flatMap(m => m.problems);
    if (problems.length) return {error: `nothing was added: ${base.name} could not be put together`, problems};
    // (what it holds goes in its own container, an adventurer's kit's backpack: the container where it was asked)
    const holder = made.find(m => m.item?.container)?.item;
    return service.labelled(`add ${base.name}`, () => {
      const results = made.map(m => addItem(service, m.item!, take.equip, `add ${m.item!.name}`, holder && m.item !== holder ? holder.id : take.into));
      return {done: `added ${base.name} from the library: ${made.map(m => m.item!.name).join(', ')}${holder ? `, in its ${holder.name}` : ''}`, notes: results.flatMap(r => r.notes || []),
        ...(base.data.price !== undefined ? {price: base.data.price * Math.max(1, Math.floor(take.quantity ?? 1))} : {})};
    });
  }
  const built = composeItem(take, id => entries.get(id), Number(service.applied().size ?? 4));
  if (!built.item) return {error: `nothing was added: fix every one of these`, problems: built.problems};
  // a character made with no outfit yet gets its first one free (Core Rulebook: one outfit, worth 10 gp or less), as
  // create_item gives it: an explorer's outfit taken from the library came off a barbarian's starting gold
  if (service.raw().creation && isOutfit(built.item.name) && !hasOutfit(service.raw().inventory) && built.price <= 10) {
    built.item.cost = gpToPurse(0);
    built.price = 0;
    built.notes = [...(built.notes || []), `${built.item.name} is the starting outfit: free`];
  }
  const added = addItem(service, built.item, take.equip, `add ${built.item.name}`, take.into);
  const priced = added.error ? added : {...added, price: built.price * Math.max(1, Math.floor(take.quantity ?? 1))};
  return built.notes?.length ? {...priced, notes: [...(priced.notes || []), ...built.notes]} : priced;
};

// a potion, scroll or wand of a spell of the library (library-items.ts spellItem)
export const takeSpellItem = async (service: ApplyCharacterService, library: LibraryService, take: SpellItemOrder & {equip?: boolean, into?: string}): Promise<TakeResult> => {
  const entry = await library.get(take.spell);
  const built = spellItem(take, entry?.kind === 'spell' ? entry as Parameters<typeof spellItem>[1] : undefined);
  if (!built.item) return {error: `nothing was added: fix every one of these`, problems: built.problems};
  const added = addItem(service, built.item, take.equip ?? false, `add ${built.item.name}`, take.into);
  return added.error ? added : {...added, price: built.price * Math.max(1, Math.floor(take.quantity ?? 1))};
};
