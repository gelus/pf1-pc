import {Feature, Size, Spell, sizes} from '../interfaces/character.interface';
import {weaponAttacks} from '../ai/builders';
import {ArmorCategory, ARMOR_CATEGORIES, Armor, Item, ItemParts, Shield, ShieldCategory, Slot, Weapon} from '../utils/item.class';
import {MeleeAttack} from '../utils/attack.class';
import {gpToPurse} from '../utils/wealth.util';
import type {ItemSpell} from '../rules/spell-items';
import {withChoices} from '../utils/choices';
import {clampSize} from '../utils/size.util';
import type {LibraryFeature} from './library-entry';
import type {ContainerData} from '../utils/containers.util';
import type {LibraryEntryBase} from './library-index';

// items in the library. an item is put together from its parts, never listed whole: a +2 flaming cold iron longsword is
// the longsword's entry (its weapon table row), cold iron's (a material), flaming's (a weapon special ability) and an
// enhancement of +2, as a class level is put together from its class and archetypes. its price comes from the rules
// of magic items (Core Rulebook, chapter 15), its weight from its material and the size it is made for. what is one
// thing on its page is one entry: a wondrous item, a ring, a rod, a staff, a specific magic weapon or armor (Frost
// Brand: its base, its parts and its own price). potions, scrolls and wands have no entries: they are made from the
// spell's entry (spellItem)

export const ITEM_CATEGORIES = [
  'weapon', 'armor', 'shield', 'material', 'weapon-ability', 'armor-ability', 'gear',
  'wondrous', 'ring', 'rod', 'staff', 'specific-weapon', 'specific-armor',
] as const;
export type ItemCategory = typeof ITEM_CATEGORIES[number];

// what can be carried as it is: everything but a material and a special ability, which are parts of other items
export const TAKEN_WHOLE: ItemCategory[] = ['weapon', 'armor', 'shield', 'gear', 'wondrous', 'ring', 'rod', 'staff', 'specific-weapon', 'specific-armor'];

export type WeaponUse = 'unarmed' | 'light' | 'one-handed' | 'two-handed' | 'ranged' | 'ammunition';

// a weapon as its table row gives it, for a Medium creature (a Small one's dice are worked out by size)
export interface WeaponStats {
  // left out for ammunition, which takes the proficiency of what fires it
  proficiency?: 'simple' | 'martial' | 'exotic';
  use: WeaponUse;
  // its dice ("1d8"), "" for a weapon that deals none (a net); "19-20/x2", "x3"; "P or S"
  damage: string;
  critical: string;
  damageType: string;
  range?: number;
  // a melee weapon that can be thrown (a dagger, a spear): its range is its range increment
  thrown?: boolean;
  // a ranged weapon that adds Strength to damage as a thrown one does (a sling)
  strengthToDamage?: boolean;
  // Weapon Finesse works with it though it is not light, as its page says (a rapier, a whip)
  finesse?: boolean;
  groups: string[];
  // its special qualities as the table lists them (trip, reach, brace, double, monk, ...)
  special: string[];
  // ammunition sold so many for its price and weight (20 arrows, 1 gp, 3 lbs.): one piece is that over the count
  bundle?: number;
  bow?: 'bow' | 'composite';
  // a composite bow's price for each point of its strength rating (+100 gp a longbow, +75 a shortbow)
  compositePrice?: number;
  // a double weapon's other end
  double?: {damage: string; critical: string; damageType: string};
  // a touch attack (an alchemical weapon thrown at a creature), its splash damage as its page gives it ("1 fire")
  touch?: boolean;
  splash?: string;
  // a firearm's misfire range ("1-2") and capacity, as its page gives them
  firearm?: {misfire: string; capacity: number | string};
}

export interface ArmorStats {
  category: ArmorCategory;
  bonus: number;
  // left out for armor that does not cap Dex
  maxDex?: number;
  // its armor check penalty (0 or negative), its arcane spell failure chance in percent
  acp: number;
  asf: number;
  // its speeds for a 30 ft. and a 20 ft. creature, for armor that slows its wearer
  speed?: [number, number];
}

export interface ShieldStats {
  category: ShieldCategory;
  bonus: number;
  maxDex?: number;
  acp: number;
  asf: number;
  // the weapon entry of its shield bash (item/weapon/heavy-shield), an attack it gives unless spikes replace it
  bash?: string;
}

// an add-on taken with armor or a shield: its entry's id, or with an enhancement and special abilities of its own,
// enchanted as a weapon apart from the armor ("+1 human bane armor spikes": Core Rulebook, magic armor spikes)
export type AddOnOrder = string | {id: string; enhancement?: number; abilities?: string[]};
export const addOnId = (addOn: AddOnOrder): string => (typeof addOn === 'string' ? addOn : addOn.id);

// an item priced and worn as part of armor or a shield (armor spikes, shield spikes): taken with it (ItemOrder.extras),
// its price and weight added, its attack given (a weapon's table row) in place of a shield's plain bash
export interface AddOnData {
  to: ('armor' | 'shield')[];
  price: number;
  weight?: number;
}

// what a material changes of what is made of it (Core Rulebook, special materials). prices are added to the item's,
// in gp
export interface MaterialData {
  appliesTo: ('weapon' | 'ammunition' | 'armor' | 'shield')[];
  price: {
    flat?: number;
    // by armor category, or a shield's
    byArmor?: {light?: number; medium?: number; heavy?: number; shield?: number};
    // by the weapon's use (alchemical silver: +20 a light weapon, +90 a one-handed, +180 a two-handed)
    byUse?: {[use in WeaponUse]?: number};
    // for each pound the item weighs (mithral weapons +500, darkwood +10)
    perPound?: number;
    // times the base price (cold iron's double)
    multiplier?: number;
    // added to a piece of ammunition's price
    ammunition?: number;
    // added when it is given an enhancement (cold iron +2,000)
    enchanted?: number;
  };
  // times its weight (mithral 1/2)
  weight?: number;
  // added to its armor or shield bonus (bone -1, gold -2), its armor check penalty (toward 0), max Dex bonus and arcane
  // spell failure chance
  armorBonus?: number;
  acp?: number;
  maxDex?: number;
  asf?: number;
  // armor treated as this many categories lighter for movement (mithral 1: medium armor slows no one)
  lighter?: number;
  // what is made of it is masterwork: its price included (true: mithral, adamantine), or added to the material's
  // ('added': darkwood's +10 gp a pound is on top of the masterwork price)
  masterwork?: true | 'added';
  // what it gives its wielder or wearer (adamantine armor's DR), as a feature's adjustments; a weapon's on its own
  // attacks (melee.@this.<field>). a feature given only by some of what is made of it says so (MaterialFeature.on)
  features?: MaterialFeature[];
  // what it can be made into beyond appliesTo, as its page says ("only light and one-handed piercing or slashing
  // weapons", "not in heavy armor"), each limit of the kind it is of
  only?: SpecialAbilityData['only'];
}

// a material's feature, and what it is given by when not by all that is made of it: armor and not a weapon
// (fire-forged steel's fire resistance), armor of a category (adamantine's DR 1/— light, 2/— medium, 3/— heavy), a
// weapon of a damage type (alchemical silver's -1 on a slashing or piercing weapon's damage)
export type MaterialFeature = LibraryFeature & {on?: MaterialOn};
export interface MaterialOn {
  kinds?: ('weapon' | 'ammunition' | 'armor' | 'shield')[];
  armorCategories?: ArmorCategory[];
  damageTypes?: string[];
}

// what a material is made into, for its features' on
interface MaterialHost {
  kind: 'weapon' | 'ammunition' | 'armor' | 'shield';
  armorCategory?: ArmorCategory;
  damageType?: string;
}
export const materialFeatureOn = (on: MaterialOn | undefined, host: MaterialHost): boolean => {
  if (!on) return true;
  if (on.kinds?.length && !on.kinds.includes(host.kind)) return false;
  if (on.armorCategories?.length && !(host.armorCategory && on.armorCategories.includes(host.armorCategory))) return false;
  const types: string[] = (host.damageType || '').toUpperCase().match(/\b[BPS]\b/g) || [];
  if (on.damageTypes?.length && !on.damageTypes.some(t => types.includes(t.toUpperCase()))) return false;
  return true;
};

// a weapon or armor special ability: its price as a bonus equivalent (+1 flaming) or in gp (+2,000 gp), what it can
// be put on, and what it gives: a weapon's on its own attacks (melee.@this.damageDice), armor's on its wearer
export interface SpecialAbilityData {
  appliesTo: ('melee' | 'ranged' | 'ammunition' | 'armor' | 'shield')[];
  bonus?: number;
  price?: number;
  casterLevel?: number;
  aura?: string;
  features: LibraryFeature[];
  // an ability in grades (fortification light, moderate, heavy): each grade's price, picked by the entry's choice
  // gradeChoice names (its features name it too, a choice of sets)
  grades?: {[grade: string]: {bonus?: number; price?: number; casterLevel?: number}};
  gradeChoice?: string;
  // what it can be put on beyond appliesTo, as its page says ("can be placed only on bludgeoning weapons"): damage
  // types (B, P, S: one of them), weapons (a weapon, a group or a special quality: "bows", "finesse", "thrown"),
  // uses, armor or shield categories, and the abilities it needs first (corrosive for catalytic). what no field says
  // is in note
  only?: {
    damageTypes?: string[]; weapons?: string[]; uses?: WeaponUse[]; armorCategories?: ArmorCategory[];
    shieldCategories?: ShieldCategory[]; requires?: string[]; note?: string;
  };
}

// a magic item's price and what changes with its grade (a cloak of resistance +1 to +5): its features name the grade
// as {choice:grade}, which picks the row
export interface ItemGrade {
  price: number;
  weight?: number;
  casterLevel?: number;
  // a specific weapon's or armor's grade may change its parts (a lesser mace of smiting is +1, a mace of smiting +3):
  // each given takes the place of the item's own
  enhancement?: number;
  abilities?: string[];
  madeOf?: string;
  picks?: {[choice: string]: string};
}

export interface ItemData {
  category: ItemCategory;
  // its price in gp and weight in lbs., for one (a Medium one), left out for a material or special ability. a price
  // that is no one number (a range, "varies") is priceNote, and the price is the player's to set
  price?: number;
  priceNote?: string;
  weight?: number;
  slot?: Slot;
  weapon?: WeaponStats;
  armor?: ArmorStats;
  shield?: ShieldStats;
  material?: MaterialData;
  ability?: SpecialAbilityData;
  // a specific magic weapon or armor: what it is made from, at its page's own price
  base?: string;
  madeOf?: string;
  masterwork?: boolean;
  enhancement?: number;
  abilities?: string[];
  // and what else its page fixes of its parts: their picks (a dragon bane's foe, moderate fortification's grade), its
  // other end (a +1/+1 quarterstaff), a composite bow's Strength rating, its add-ons (spiked splint mail's spikes)
  picks?: {[choice: string]: string};
  second?: {enhancement?: number; abilities?: string[]};
  rating?: number;
  extras?: AddOnOrder[];
  // what it gives while worn or held (a magic item's, a specific weapon's beyond its parts)
  features?: LibraryFeature[];
  casterLevel?: number;
  aura?: string;
  grades?: {[grade: string]: ItemGrade};
  // a staff's spells, by the library's spell ids, each its level and charges
  casts?: {kind: 'staff'; charges: number; spells: {spell: string; level: number; charges?: number}[]};
  // a kit: the items in it, each an item of the library or a potion, scroll or wand of a spell of it
  contents?: KitItem[];
  // used up when used (a potion, an alchemist's fire, a dose of antitoxin)
  consumable?: boolean;
  // part of armor or a shield, taken with it (armor spikes)
  addOn?: AddOnData;
  // a container (a backpack, a wagon, a bag of holding): what it holds in pounds when its page says, by grade when
  // that changes it (a bag of holding's Type I 250, Type IV 1,500), and whether its contents weigh nothing
  container?: ContainerData & {byGrade?: {[grade: string]: number}};
}

export type KitItem = {id: string; grade?: string; quantity?: number} | {spell: string; kind: 'potion' | 'scroll' | 'wand'; casterLevel?: number; quantity?: number};

export type ItemEntry = LibraryEntryBase & {kind: 'item'; data: ItemData};

// what is taken: the entry, and for a weapon, armor or shield its material, masterwork, enhancement and special
// abilities (each an entry id), a composite bow's rating, a graded item's grade, the picks its parts' choices need,
// and the size it is made for (left out for its wielder's)
export interface ItemOrder {
  base: string;
  material?: string;
  masterwork?: boolean;
  enhancement?: number;
  abilities?: string[];
  second?: {enhancement?: number; abilities?: string[]};
  rating?: number;
  grade?: string;
  picks?: {[choice: string]: string};
  sizedFor?: Size;
  quantity?: number;
  // add-ons of armor or a shield (armor spikes), by their entries' ids
  extras?: AddOnOrder[];
}

export interface ComposedItem {
  item?: Item;
  // the price of one, in gp (of a bundle bought by the bundle, the bundle's)
  price: number;
  problems: string[];
  // what the taker is told (a price that is the player's to set)
  notes?: string[];
}

// a Medium creature's armor and weapons, for a creature of another size (Core Rulebook, armor for unusual creatures):
// its cost and weight multiplied. a Small weapon costs what a Medium one does
const SIZE_COST = [0.5, 0.5, 0.5, 1, 1, 2, 4, 8, 16];
const SIZE_WEIGHT = [0.1, 0.1, 0.1, 0.5, 1, 2, 5, 8, 12];
export const sizeFactors = (size: number): {cost: number, weight: number} =>
  ({cost: SIZE_COST[clampSize(size)], weight: SIZE_WEIGHT[clampSize(size)]});

// the rules of magic weapons and armor (Core Rulebook, magic items): an enhancement of +1 to +5 before any special
// ability, +10 in all at most, priced by the square of the total
const MAX_ENHANCEMENT = 5;
const MAX_TOTAL = 10;
export const MASTERWORK_PRICE = {weapon: 300, ammunition: 6, armor: 150, shield: 150} as const;
export const BONUS_PRICE = {weapon: 2000, armor: 1000, shield: 1000} as const;

// an entry of the library by its id: an item's parts are items, a staff's spells and a kit's spell items spells
type Lookup = (id: string) => ItemEntry | undefined;
type SpellEntry = {id: string; name: string; text: string; kind?: string; data: {spell: Partial<Spell>; levels: {[cls: string]: number}}};
const spellOf = (lookup: Lookup, id: string): SpellEntry | undefined => {
  const found = lookup(id) as unknown as SpellEntry | undefined;
  return found?.kind === 'spell' ? found : undefined;
};

const lower = (text: string) => text.trim().toLowerCase();
const round2 = (gp: number) => Math.round(gp * 100) / 100;
const featureFrom = (feature: LibraryFeature): Feature => new Feature({...feature, adjustments: JSON.parse(JSON.stringify(feature.adjustments || {}))});

// what a special ability costs as taken: its grade's (fortification heavy +5), else its own
const abilityCost = (ability: ItemEntry, picks: {[id: string]: string}): {bonus: number, price: number, problem?: string} => {
  const data = ability.data.ability!;
  if (!data.grades) return {bonus: data.bonus ?? 0, price: data.price ?? 0};
  const choice = data.gradeChoice ?? 'grade';
  const grade = data.grades[String(picks[choice] ?? '').trim().toLowerCase()];
  if (!grade) return {bonus: 0, price: 0, problem: `${ability.name}: pick its grade (${choice}: ${Object.keys(data.grades).join(', ')})`};
  return {bonus: grade.bonus ?? 0, price: grade.price ?? 0};
};

// what an item a special ability goes on is, for its limits (SpecialAbilityData.only)
interface AbilityHost {
  damageType?: string;
  // the words a weapon answers to: its name, groups, special qualities and use
  weapon?: string[];
  use?: WeaponUse;
  armorCategory?: ArmorCategory;
  shieldCategory?: ShieldCategory;
}
const limitProblem = (ability: ItemEntry, host: AbilityHost, abilities: ItemEntry[]): string | undefined => {
  const only = ability.data.ability?.only ?? ability.data.material?.only;
  if (!only) return undefined;
  const say = (what: string) => `${ability.name} goes only on ${what}${only.note ? ` (${only.note})` : ''}`;
  const types: string[] = (host.damageType || '').toUpperCase().match(/\b[BPS]\b/g) || [];
  // (each limit binds the kind it is of: a material made into weapons and armor limits its weapons by damage type, and
  // not its armor)
  const weapon = !!host.use;
  const armor = !host.use && !host.shieldCategory;
  const shield = !!host.shieldCategory;
  if (weapon && only.damageTypes?.length && !only.damageTypes.some(t => types.includes(t.toUpperCase()))) return say(`${only.damageTypes.join(' or ')} weapons`);
  if (weapon && only.weapons?.length && !only.weapons.some(w => (host.weapon || []).includes(lower(w)))) return say(only.weapons.join(' or '));
  if (weapon && only.uses?.length && !(host.use && only.uses.includes(host.use))) return say(`${only.uses.join(' or ')} weapons`);
  if (armor && only.armorCategories?.length && !(host.armorCategory && only.armorCategories.includes(host.armorCategory))) return say(`${only.armorCategories.join(' or ')} armor`);
  if (shield && only.shieldCategories?.length && !(host.shieldCategory && only.shieldCategories.includes(host.shieldCategory))) return say(`${only.shieldCategories.join(' or ')} shields`);
  const missing = (only.requires || []).filter(id => !abilities.some(a => a.id === id));
  if (missing.length) return `${ability.name} needs ${missing.join(' and ')} on it first`;
  return undefined;
};

// a weapon's or armor's enhancement and special abilities: their price, and what is wrong with them
const enchantment = (
  kind: 'weapon' | 'armor' | 'shield', enhancement: number, abilities: ItemEntry[], on: string[], ammunition: boolean,
  picks: {[id: string]: string} = {}, host: AbilityHost = {},
): {price: number, problems: string[]} => {
  const problems: string[] = [];
  if (enhancement < 0 || enhancement > MAX_ENHANCEMENT || !Number.isInteger(enhancement)) problems.push(`an enhancement is +1 to +${MAX_ENHANCEMENT}, not ${enhancement}`);
  if (abilities.length && enhancement < 1) problems.push('a special ability needs an enhancement of at least +1 first');
  const costs = abilities.map(ability => {
    const data = ability.data.ability;
    if (!data) { problems.push(`${ability.name} is no special ability`); return {bonus: 0, price: 0}; }
    if (!data.appliesTo.some(kind => on.includes(kind))) problems.push(`${ability.name} goes on ${data.appliesTo.join(' or ')}, not on this`);
    const limit = limitProblem(ability, host, abilities);
    if (limit) problems.push(limit);
    const cost = abilityCost(ability, picks);
    if (cost.problem) problems.push(cost.problem);
    return cost;
  });
  const total = enhancement + costs.reduce((sum, c) => sum + c.bonus, 0);
  if (total > MAX_TOTAL) problems.push(`its enhancement and special abilities come to +${total}, +${MAX_TOTAL} at most`);
  const flat = costs.reduce((sum, c) => sum + c.price, 0);
  // ammunition is enchanted fifty at a time
  const per = ammunition ? 50 : 1;
  return {price: total ? (BONUS_PRICE[kind] * total * total + flat) / per : flat / per, problems};
};

// what is wrong with taking a material on an item of this kind
const materialProblems = (material: ItemEntry | undefined, kind: 'weapon' | 'ammunition' | 'armor' | 'shield', host: AbilityHost = {}): string[] => {
  if (!material) return [];
  if (!material.data.material) return [`${material.name} is no material`];
  if (!material.data.material.appliesTo.includes(kind)) return [`${material.name} is made into ${material.data.material.appliesTo.join(' or ')}, not ${kind}`];
  const limit = limitProblem(material, host, []);
  return limit ? [limit.replace(' goes only on ', ' is made only into ')] : [];
};

// the name of an item made of parts: "+1 flaming cold iron longsword", "masterwork chain shirt", "mithral chain shirt"
const composedName = (base: string, o: {enhancement?: number, masterwork?: boolean, abilities?: ItemEntry[], material?: ItemEntry}): string => {
  const words = [
    o.enhancement ? `+${o.enhancement}` : '',
    ...(o.abilities || []).map(a => lower(a.name)),
    o.masterwork && !o.enhancement && !o.material?.data.material?.masterwork ? 'masterwork' : '',
    o.material ? lower(o.material.name) : '',
    base,
  ].filter(Boolean);
  const name = words.join(' ');
  return /^[+]/.test(name) ? name : name.charAt(0).toUpperCase() + name.slice(1);
};

// the item an order makes, priced and weighed for the size it is made for (wielderSize when it is made for its
// wielder), with every problem of the order at once
export const composeItem = (order: ItemOrder, lookup: Lookup, wielderSize = 4): ComposedItem => {
  const entry = lookup(order.base);
  if (!entry) return {price: 0, problems: [`${order.base} is no item of the library`]};
  const data = entry.data;
  if (!TAKEN_WHOLE.includes(data.category)) return {price: 0, problems: [`${entry.name} is a ${data.category}, a part of another item: take it with one`]};
  if (data.addOn) return {price: 0, problems: [`${entry.name} is part of ${data.addOn.to.join(' or ')}: take it with one (its extras)`]};
  const size = order.sizedFor ? sizes.indexOf(order.sizedFor) : clampSize(wielderSize);
  if (size < 0) return {price: 0, problems: [`${order.sizedFor} is no size`]};
  // a specific magic weapon or armor is its base with its own parts, at its own price
  if (data.category === 'specific-weapon' || data.category === 'specific-armor') return specificItem(entry, order, lookup, size);
  if (data.weapon) return weaponItem(entry, order, lookup, size);
  if (data.armor || data.shield) return armorItem(entry, order, lookup, size);
  return otherItem(entry, order, lookup);
};

const partsOf = (order: ItemOrder): ItemParts => ({
  base: order.base,
  ...(order.material ? {material: order.material} : {}),
  ...(order.masterwork ? {masterwork: true} : {}),
  ...(order.enhancement ? {enhancement: order.enhancement} : {}),
  ...(order.abilities?.length ? {abilities: order.abilities} : {}),
  ...(order.second ? {second: order.second} : {}),
  ...(order.rating ? {rating: order.rating} : {}),
  ...(order.grade ? {grade: order.grade} : {}),
  ...(order.picks && Object.keys(order.picks).length ? {picks: order.picks} : {}),
});

const lookUpAll = (ids: string[] = [], lookup: Lookup, problems: string[]): ItemEntry[] => ids.flatMap(id => {
  const found = lookup(id);
  if (!found) problems.push(`${id} is no entry of the library`);
  return found ? [found] : [];
});

// the features of special abilities and materials, their picks filled in
const partFeatures = (parts: ItemEntry[], picks: {[id: string]: string} = {}, host?: MaterialHost): Feature[] => parts.flatMap(part =>
  (withChoices(part.data.ability?.features || (part.data.material?.features || [])
    .filter(f => !host || materialFeatureOn(f.on, host)).map(({on: _, ...f}) => f), picks)).map(featureFrom));

const unpicked = (parts: ItemEntry[], picks: {[id: string]: string} = {}): string[] => parts.flatMap(part =>
  (part.choices || []).filter(choice => !String(picks[choice.id] ?? '').trim()
    && JSON.stringify(withChoices(part.data.ability?.features || part.data.material?.features || [], picks)).includes(`{choice:${choice.id}}`)
    // (a graded ability's grade is asked by its price, abilityCost)
    && choice.id !== (part.data.ability?.grades ? part.data.ability.gradeChoice ?? 'grade' : undefined)).map(choice => `${part.name}: pick ${choice.id} (${choice.label}${choice.options?.length ? `: ${choice.options.join(', ')}` : ''})`));

// a double weapon's ends each take their own special abilities: what an ability gives the weapon's own attacks
// (melee.@this) goes on its end (melee.@this:1, the engine's ownAttacks)
const onEnd = (features: Feature[], end: number): Feature[] => features.map(f => new Feature({...f, adjustments: Object.fromEntries(
  Object.entries(f.adjustments || {}).map(([path, value]) => [path.replace(/^(melee|ranged)\.@this\./, `$1.@this:${end}.`), value]),
) as Feature['adjustments']}));

const weaponHost = (entry: ItemEntry, stats: WeaponStats): AbilityHost => ({
  damageType: stats.damageType, use: stats.use,
  weapon: [entry.name, ...stats.groups, ...stats.special, stats.use, ...(stats.thrown ? ['thrown'] : []), ...(stats.bow ? ['bows'] : [])].map(lower),
});

const weaponItem = (entry: ItemEntry, order: ItemOrder, lookup: Lookup, size: number): ComposedItem => {
  const stats = entry.data.weapon!;
  const problems: string[] = [];
  const picks = order.picks || {};
  const ammunition = stats.use === 'ammunition';
  const material = order.material ? lookUpAll([order.material], lookup, problems)[0] : undefined;
  problems.push(...materialProblems(material, ammunition ? 'ammunition' : 'weapon', weaponHost(entry, stats)));
  const abilities = lookUpAll(order.abilities, lookup, problems);
  const enhancement = Number(order.enhancement) || 0;
  const on = ammunition ? ['ammunition'] : stats.use === 'ranged' ? ['ranged'] : stats.thrown ? ['melee', 'ranged'] : ['melee'];
  const host = weaponHost(entry, stats);
  const magic = enchantment('weapon', enhancement, abilities, on, ammunition, picks, host);
  problems.push(...magic.problems);
  const second = stats.double && order.second ? lookUpAll(order.second.abilities, lookup, problems) : [];
  const secondMagic = stats.double && order.second ? enchantment('weapon', Number(order.second.enhancement) || 0, second, on, false, picks, host) : {price: 0, problems: []};
  problems.push(...secondMagic.problems.map(p => `its other end: ${p}`));
  if (!stats.double && order.second) problems.push(`${entry.name} is no double weapon: it has one end`);
  problems.push(...unpicked([...abilities, ...second, ...(material ? [material] : [])], picks));
  if (order.rating && stats.bow !== 'composite') problems.push(`${entry.name} is no composite bow: it has no strength rating`);
  if (order.extras?.length) problems.push(`${entry.name} takes no add-ons: armor and shields do`);

  const mat = material?.data.material;
  const masterwork = !!(order.masterwork || enhancement || order.second?.enhancement || mat?.masterwork);
  const bundle = stats.bundle || 1;
  const factors = sizeFactors(size);
  const baseWeight = (entry.data.weight ?? 0) / bundle * factors.weight;
  const weight = round2(baseWeight * (mat?.weight ?? 1));
  let price = (entry.data.price ?? 0) / bundle * factors.cost * (mat?.price.multiplier ?? 1);
  if (stats.bow === 'composite') price += (Number(order.rating) || 0) * (stats.compositePrice ?? 0);
  if (masterwork && mat?.masterwork !== true) price += ammunition ? MASTERWORK_PRICE.ammunition : MASTERWORK_PRICE.weapon * (stats.double ? 2 : 1);
  if (mat) {
    price += ammunition ? (mat.price.ammunition ?? 0) : (mat.price.flat ?? 0) + (mat.price.byUse?.[stats.use] ?? 0) + (mat.price.perPound ?? 0) * baseWeight;
    if (enhancement && mat.price.enchanted) price += mat.price.enchanted / (ammunition ? 50 : 1);
  }
  price += magic.price + secondMagic.price;

  // a bundle's entry is sold so many at a time ("Arrows (20)"): a plain one's order counts bundles, the item pieces,
  // each priced and weighed as one (two bundles of arrows came out as 2 arrows at 5 cp each, paid 2 gp). ammunition
  // made better (masterwork, a material, magic, a specific arrow) is bought by the piece
  const byBundle = bundle > 1 && !masterwork && !material && !abilities.length ? bundle : 1;
  const name = composedName(lower(bundle > 1 ? entry.name.replace(/\s*\(\d+\)\s*$/, '') : entry.name), {enhancement, masterwork, abilities, material});
  const item: Item = ammunition ? Object.assign(new Item(), {type: 'other'}) : new Weapon();
  Object.assign(item, {name, description: entry.text, weight, quantity: Math.max(1, Math.floor(order.quantity ?? 1)) * byBundle,
    libraryId: entry.id, parts: partsOf(order), cost: gpToPurse(round2(price))});
  if (order.sizedFor) item.sizedFor = order.sizedFor;
  if (entry.data.consumable) item.consumable = true;
  if (!ammunition) {
    (item as Weapon).proficiency = stats.proficiency ?? '';
    (item as Weapon).special = [...stats.special, ...(stats.firearm ? [`misfire ${stats.firearm.misfire}`, `capacity ${stats.firearm.capacity}`] : []),
      ...(stats.splash ? [`splash ${stats.splash}`] : [])];
    (item as Weapon).category = stats.use;
    const attacks = attacksOf(entry, stats, name, masterwork, enhancement, Number(order.rating) || 0);
    if (stats.double && order.second?.enhancement) {
      const ends = (attacks['melee'] as MeleeAttack[]) || [];
      if (ends[1]) ends[1].enhancement = Number(order.second.enhancement) || 0;
    }
    const materialFeatures = partFeatures(material ? [material] : [], picks, {kind: 'weapon', damageType: stats.damageType});
    const abilityFeatures = partFeatures(abilities, picks);
    item.features = [new Feature({name, description: '', adjustments: attacks as Feature['adjustments']}), ...materialFeatures,
      ...(stats.double ? [...onEnd(abilityFeatures, 1), ...onEnd(partFeatures(second, picks), 2)] : abilityFeatures)];
    if (stats.use === 'two-handed') item.hands = 2;
    else if (stats.use !== 'unarmed') item.hands = 1;
  } else {
    item.features = [];
  }
  // the price of what the order counts: a bundle's, when it is bought by the bundle
  return {item: problems.length ? undefined : item, price: round2(price * byBundle), problems};
};

// a weapon's attacks from its table row, made as the AI's create_item makes them (ai/builders.ts), and what its use
// and parts add: light, two-handed, masterwork, its enhancement, a composite bow's rating, a double weapon's ends
const attacksOf = (entry: ItemEntry, stats: WeaponStats, name: string, masterwork: boolean, enhancement: number, rating: number): {[list: string]: unknown} => {
  const kind = stats.use === 'ranged' ? 'ranged' : stats.thrown ? 'melee and thrown' : 'melee';
  const args = {damage: stats.damage || '0d1', critical: stats.critical, attack_kind: kind, damage_type: stats.damageType,
    range: stats.range, weapon: lower(entry.name), weapon_groups: stats.groups.join(', ')};
  const made = weaponAttacks(args, name) ?? {melee: [], ranged: []};
  const all = [...made.melee, ...made.ranged];
  for (const attack of all) {
    if (!stats.damage) attack.damage = '';
    attack.masterwork = masterwork;
    attack.enhancement = enhancement;
    if (stats.use === 'light' || stats.use === 'unarmed') attack.light = true;
    if (stats.use === 'two-handed') attack.hand = 'two-handed';
    if (stats.bow) attack.bow = stats.bow;
    if (stats.bow === 'composite') attack.compositeRating = rating;
    if (stats.strengthToDamage) attack.damageAbility = 'str';
    if (stats.finesse) attack.finesse = true;
    if (stats.touch) attack.touch = true;
  }
  if (stats.double) {
    const other = weaponAttacks({...args, damage: stats.double.damage, critical: stats.double.critical, damage_type: stats.double.damageType, attack_kind: 'melee'}, name)?.melee[0];
    if (other) {
      Object.assign(other, {masterwork, enhancement: 0, hand: 'off', name: `${name} (other end)`, end: 2});
      Object.assign(made.melee[0], {name: `${name} (one end)`, end: 1});
      made.melee.push(other);
    }
  }
  return {...(made.melee.length ? {melee: made.melee} : {}), ...(made.ranged.length ? {ranged: made.ranged} : {})};
};

const armorItem = (entry: ItemEntry, order: ItemOrder, lookup: Lookup, size: number): ComposedItem => {
  const shield = !!entry.data.shield;
  const kind = shield ? 'shield' : 'armor';
  const stats = (entry.data.shield ?? entry.data.armor)!;
  const problems: string[] = [];
  const material = order.material ? lookUpAll([order.material], lookup, problems)[0] : undefined;
  const host: AbilityHost = shield ? {shieldCategory: (stats as ShieldStats).category} : {armorCategory: (stats as ArmorStats).category};
  problems.push(...materialProblems(material, kind, host));
  const abilities = lookUpAll(order.abilities, lookup, problems);
  const enhancement = Number(order.enhancement) || 0;
  const magic = enchantment(kind, enhancement, abilities, [kind], false, order.picks, host);
  problems.push(...magic.problems, ...unpicked([...abilities, ...(material ? [material] : [])], order.picks));
  if (order.second || order.rating) problems.push(`${entry.name} has no other end and no strength rating`);
  // its add-ons (armor spikes, shield spikes): each part of it, its price and weight added, its attack given
  // (each its entry, and its own enhancement and special abilities, enchanted as a weapon apart from the armor)
  const ordered = (order.extras || []).map(addOn => typeof addOn === 'string' ? {id: addOn} : addOn);
  const extras = lookUpAll(ordered.map(o => o.id), lookup, problems);
  for (const extra of extras) if (!extra.data.addOn?.to.includes(kind)) problems.push(`${extra.name} is no add-on of ${kind === 'shield' ? 'a shield' : 'armor'}`);
  const addOnMagic = extras.map((extra, i) => {
    const own = ordered.find(o => o.id === extra.id) ?? ordered[i];
    const abilities = lookUpAll(own.abilities, lookup, problems);
    const enhancement = Number(own.enhancement) || 0;
    if (!enhancement && !abilities.length) return {extra, enhancement, abilities, price: 0};
    if (!extra.data.weapon) { problems.push(`${extra.name} makes no attack: it takes no enhancement or special ability`); return {extra, enhancement, abilities, price: 0}; }
    const stats = extra.data.weapon;
    const magic = enchantment('weapon', enhancement, abilities, ['melee'], false, order.picks, weaponHost(extra, stats));
    problems.push(...magic.problems.map(p => `its ${lower(extra.name)}: ${p}`), ...unpicked(abilities, order.picks));
    return {extra, enhancement, abilities, price: MASTERWORK_PRICE.weapon + magic.price};
  });
  const mat = material?.data.material;
  const masterwork = !!(order.masterwork || enhancement || mat?.masterwork);

  const factors = sizeFactors(size);
  const baseWeight = (entry.data.weight ?? 0) * factors.weight;
  const category: string = shield ? 'shield' : (stats as ArmorStats).category;
  let price = (entry.data.price ?? 0) * factors.cost * (mat?.price.multiplier ?? 1);
  if (masterwork && mat?.masterwork !== true) price += MASTERWORK_PRICE[kind];
  price += extras.reduce((sum, extra) => sum + (extra.data.addOn?.price ?? 0), 0) + addOnMagic.reduce((sum, m) => sum + m.price, 0);
  if (mat) {
    // by the armor's category where the material prices armor so (mithral), else by the pound (darkwood)
    const byArmor = mat.price.byArmor?.[category as 'light'];
    price += (mat.price.flat ?? 0) + (byArmor ?? (mat.price.perPound ?? 0) * baseWeight);
    if (enhancement && mat.price.enchanted) price += mat.price.enchanted;
  }
  price += magic.price;

  // its numbers as its parts change them: masterwork lessens the check penalty by 1, a material by its own, which
  // is its whole change (mithral's 3 is with its masterwork: celestial armor's chainmail goes from -5 to -2)
  const acp = Math.min(0, stats.acp + (mat?.acp ?? (masterwork ? 1 : 0)));
  const maxDex = stats.maxDex === undefined ? undefined : stats.maxDex + (mat?.maxDex ?? 0);
  const asf = Math.max(0, stats.asf + (mat?.asf ?? 0));
  const name = composedName(lower(entry.name), {enhancement, masterwork, abilities, material});
  const adjustments: {[path: string]: unknown} = {
    ac: {value: Math.max(0, stats.bonus + (mat?.armorBonus ?? 0)), type: kind},
    ...(maxDex !== undefined ? {maxDexBonus: {value: maxDex, mode: 'min'}} : {}),
    armorCheckPenalty: acp,
    arcaneSpellFailureChance: asf,
    ...(enhancement ? {[shield ? 'shieldEnhancement' : 'armorEnhancement']: {value: enhancement, type: 'enhancement'}} : {}),
  };
  const item: Item = shield ? new Shield() : new Armor();
  const extraWeight = extras.reduce((sum, extra) => sum + (extra.data.addOn?.weight ?? 0), 0) * factors.weight;
  Object.assign(item, {name, description: entry.text, weight: round2(baseWeight * (mat?.weight ?? 1) + extraWeight),
    quantity: Math.max(1, Math.floor(order.quantity ?? 1)), libraryId: entry.id, parts: partsOf(order), cost: gpToPurse(round2(price)),
    proficiency: shield ? 'shield' : category});
  if (order.sizedFor) item.sizedFor = order.sizedFor;
  // the attacks it makes: its add-ons' (spikes), else a shield's plain bash
  const bash = shield && !extras.some(e => e.data.weapon) && (stats as ShieldStats).bash ? lookUpAll([(stats as ShieldStats).bash!], lookup, problems) : [];
  // (an enchanted add-on's attack is its own end, its abilities on it alone: melee.@this:<end>, as a double weapon's)
  const attackFeatures = [...extras, ...bash].filter(e => e.data.weapon).flatMap((e, i) => {
    const attackName = `${name} (${lower(e.name)})`;
    const own = addOnMagic.find(m => m.extra === e);
    const enchanted = !!own && (own.enhancement > 0 || own.abilities.length > 0);
    const attacks = attacksOf(e, e.data.weapon!, attackName, masterwork || enchanted, own?.enhancement ?? 0, 0);
    if (enchanted) for (const list of ['melee', 'ranged']) for (const attack of (attacks[list] as MeleeAttack[] | undefined) || []) attack.end = i + 1;
    return [new Feature({name: attackName, description: '', adjustments: attacks as Feature['adjustments']}),
      ...(enchanted ? onEnd(partFeatures(own!.abilities, order.picks), i + 1) : [])];
  });
  item.features = [new Feature({name, description: '', adjustments: adjustments as Feature['adjustments']}), ...attackFeatures, ...partFeatures(material ? [material] : [], order.picks,
    {kind, ...(shield ? {} : {armorCategory: (stats as ArmorStats).category})}), ...partFeatures(abilities, order.picks)];
  if (order.extras?.length) item.parts = {...item.parts, extras: order.extras};
  if (shield) (item as Shield).shieldCategory = (stats as ShieldStats).category;
  else {
    (item as Armor).armorCategory = (stats as ArmorStats).category;
    // armor that slows its wearer slows it unless its material makes it light enough not to (mithral medium armor)
    const moving = ARMOR_CATEGORIES[Math.max(0, ARMOR_CATEGORIES.indexOf((stats as ArmorStats).category) - (mat?.lighter ?? 0))];
    (item as Armor).speed = moving === 'light' ? [] : [...((stats as ArmorStats).speed ?? [20, 15])];
  }
  return {item: problems.length ? undefined : item, price: round2(price), problems};
};

// a graded item's name: a bonus as "+2" (Cloak of Resistance +2), any other grade in parentheses (Backpack (common))
const gradedName = (name: string, grade: string): string => /^\+?\d+$/.test(grade) ? `${name} +${grade.replace(/^\+/, '')}` : `${name} (${grade})`;

// a specific magic weapon or armor (Frost Brand, celestial armor): its base made of its own parts, with its features
// and at its page's price. its grade (a lesser mace of smiting) may change its parts and its price
const specificItem = (entry: ItemEntry, order: ItemOrder, lookup: Lookup, size: number): ComposedItem => {
  const data = entry.data;
  if (!data.base) return {price: 0, problems: [`${entry.name}: its base weapon or armor (data.base)`]};
  const grades = Object.keys(data.grades || {});
  const grade = order.grade ?? order.picks?.['grade'];
  if (grades.length && !grades.includes(String(grade ?? ''))) return {price: 0, problems: [`${entry.name}: pick its grade, one of ${grades.join(', ')}`]};
  const row = grade !== undefined ? data.grades?.[grade] : undefined;
  // (the page's picks win over the order's: a dragon bane weapon is a dragon's bane)
  const picks: {[choice: string]: string} = {...(order.picks || {}), ...(data.picks || {}), ...(row?.picks || {}), ...(row ? {grade: String(grade)} : {})};
  const rating = Math.max(Number(order.rating) || 0, data.rating ?? 0);
  const built = composeItem({
    base: data.base, material: row?.madeOf ?? data.madeOf, masterwork: data.masterwork, enhancement: row?.enhancement ?? data.enhancement,
    abilities: row?.abilities ?? data.abilities, picks, quantity: order.quantity, ...(data.second ? {second: data.second} : {}),
    ...(rating ? {rating} : {}), ...(data.extras?.length ? {extras: data.extras} : {}), ...(order.sizedFor ? {sizedFor: order.sizedFor} : {}),
  }, lookup, size);
  if (!built.item) return built;
  const item = built.item;
  const base = lookup(data.base);
  const factors = sizeFactors(size);
  // (a bow strung stronger than its page's costs the difference, as a composite bow's rating does)
  const restrung = (rating - (data.rating ?? 0)) * (base?.data.weapon?.compositePrice ?? 0);
  const price = round2((row?.price ?? data.price ?? built.price) + restrung + ((base?.data.price ?? 0) * (factors.cost - 1)));
  const name = row ? gradedName(entry.name, String(grade)) : entry.name;
  Object.assign(item, {name, description: entry.text, libraryId: entry.id, parts: partsOf(order), cost: gpToPurse(price)});
  const weight = row?.weight ?? data.weight;
  if (weight !== undefined) item.weight = round2(weight * factors.weight);
  if (item.features[0]) item.features[0].name = name;
  for (const list of ['melee', 'ranged']) for (const attack of ([] as MeleeAttack[]).concat((item.features[0]?.adjustments as {[k: string]: unknown})?.[list] as MeleeAttack[] ?? [])) {
    // (a double weapon's ends keep saying which end they are)
    attack.name = attack.end === 2 ? `${name} (other end)` : attack.end === 1 ? `${name} (one end)` : name;
  }
  item.features.push(...withChoices(data.features || [], picks).map(featureFrom));
  return {item, price, problems: []};
};

// gear, a wondrous item, a ring, a rod or a staff: as it is, at its price (its grade's)
const otherItem = (entry: ItemEntry, order: ItemOrder, lookup: Lookup): ComposedItem => {
  const data = entry.data;
  const problems: string[] = [];
  const grades = Object.keys(data.grades || {});
  const grade = order.grade ?? (order.picks?.['grade']);
  if (grades.length && !grades.includes(String(grade ?? ''))) problems.push(`${entry.name}: pick its grade, one of ${grades.join(', ')}`);
  const row = grade !== undefined ? data.grades?.[grade] : undefined;
  const picks: {[choice: string]: string} = {...(order.picks || {}), ...(grade !== undefined ? {grade: String(grade)} : {})};
  // a pick is asked for while what it builds still names it, as a feat's is: a +2 headband of vast intelligence asks
  // one skill, not the three of a +6
  const named = JSON.stringify(withChoices(data.features || [], picks));
  problems.push(...(entry.choices || []).filter(c => !String(picks[c.id] ?? '').trim() && named.includes(`{choice:${c.id}}`))
    .map(c => `${entry.name}: pick ${c.id} (${c.label}${c.options?.length ? `: ${c.options.join(', ')}` : ''})`));
  if (order.material || order.enhancement || order.abilities?.length || order.masterwork) problems.push(`${entry.name} is no weapon, armor or shield: it takes no material, enhancement or special ability`);
  const price = round2(row?.price ?? data.price ?? 0);
  const item = Object.assign(new Item(), {
    name: grades.length ? gradedName(entry.name, String(grade)) : entry.name, description: entry.text, type: 'other',
    weight: row?.weight ?? data.weight ?? 0, quantity: Math.max(1, Math.floor(order.quantity ?? 1)), slot: data.slot ?? 'slotless',
    libraryId: entry.id, parts: partsOf(order), cost: gpToPurse(price),
    features: withChoices(data.features || [], picks).map(featureFrom),
  });
  if (data.consumable) item.consumable = true;
  // (a container, holding its grade's when that is said)
  if (data.container) {
    const capacity = (grade !== undefined ? data.container.byGrade?.[String(grade)] : undefined) ?? data.container.capacity;
    item.container = {...(capacity ? {capacity} : {}), ...(data.container.weightless ? {weightless: true} : {})};
  }
  // a staff's spells, from the library's (Core Rulebook, staves: 10 charges, its own caster level)
  if (data.casts) {
    const spells: ItemSpell[] = [];
    for (const cast of data.casts.spells) {
      const spell = spellOf(lookup, cast.spell);
      if (!spell) { problems.push(`${entry.name}: its spell ${cast.spell} is no spell of the library`); continue; }
      spells.push({spell: {...JSON.parse(JSON.stringify(spell.data.spell)), name: spell.name} as Spell, level: cast.level,
        casterLevel: row?.casterLevel ?? data.casterLevel ?? 1, ...(cast.charges && cast.charges > 1 ? {charges: cast.charges} : {})});
    }
    const total = data.casts.charges || 10;
    item.casts = {kind: data.casts.kind, spells, charges: {total, current: total, per: 'none', label: 'charges'}};
  }
  const notes = data.priceNote && data.price === undefined && !row ? [`${entry.name}'s price is the player's to set: ${data.priceNote}`] : undefined;
  return {item: problems.length ? undefined : item, price, problems, ...(notes ? {notes} : {})};
};

// a potion, scroll or wand of a spell of the library (Core Rulebook, magic items): its price is the spell's level x
// its caster level x 50 gp a potion, 25 a scroll, 750 a wand (a 0-level spell counts as 1/2), and its costly
// material component's once a potion or scroll, once a charge a wand (50 times). its level and caster level are its
// maker's: the least that casts it, as the rulebook's tables price them, unless said. those tables' caster levels by
// class: a cleric's, druid's or wizard's 2 x level - 1, a sorcerer's 2 x level (1 at 1st), a bard's, paladin's or
// ranger's 3 x level - 2. a spell of another class only is made at its lowest level, at 2 x level - 1. a potion holds
// a spell of 3rd level at most, a wand of 4th
export type SpellItemOrder = {spell: string; kind: 'potion' | 'scroll' | 'wand'; level?: number; casterLevel?: number; quantity?: number};
const SPELL_ITEM_PRICE = {potion: 50, scroll: 25, wand: 750} as const;
const SPELL_ITEM_MAX_LEVEL = {potion: 3, scroll: 9, wand: 4} as const;
const CASTER_LEVEL_BY_CLASS: [string[], (level: number) => number][] = [
  [['cleric', 'druid', 'wizard'], level => Math.max(1, 2 * level - 1)],
  [['sorcerer'], level => level <= 1 ? 1 : 2 * level],
  [['bard', 'paladin', 'ranger'], level => Math.max(1, 3 * level - 2)],
];
// the least caster level that casts a spell at a level, by the classes that cast it there (2 x level - 1 for others)
export const leastCasterLevel = (levels: {[cls: string]: number}, level: number): number => {
  const classes = Object.entries(levels).filter(([, at]) => at === level).map(([cls]) => cls.toLowerCase());
  const found = CASTER_LEVEL_BY_CLASS.filter(([group]) => group.some(cls => classes.includes(cls))).map(([, cl]) => cl(level));
  return found.length ? Math.min(...found) : Math.max(1, 2 * level - 1);
};
// the level and caster level the tables price it at: the cheapest of the core classes that cast it, else its lowest
const defaultMaking = (levels: {[cls: string]: number}): {level: number, casterLevel: number} | undefined => {
  const core = CASTER_LEVEL_BY_CLASS.flatMap(([group, cl]) => group.filter(cls => levels[cls] !== undefined).map(cls => ({level: levels[cls], casterLevel: cl(levels[cls])})));
  const all = Object.values(levels);
  const options = core.length ? core : all.length ? [{level: Math.min(...all), casterLevel: Math.max(1, 2 * Math.min(...all) - 1)}] : [];
  return options.sort((a, b) => (a.level || 0.5) * a.casterLevel - (b.level || 0.5) * b.casterLevel)[0];
};
// the gp its material component is worth, as its Components line says ("M (diamond dust worth 250 gp)")
const componentCost = (text: string): number => {
  const line = /\*\*Components\*\*([^\n]*)/.exec(text)?.[1] ?? '';
  const worth = /(\d[\d,]*)\s*gp/i.exec(line);
  return worth ? Number(worth[1].replace(/,/g, '')) : 0;
};

export const spellItem = (order: SpellItemOrder, spellEntry: {id: string; name: string; text: string; data: {spell: Partial<Spell>; levels: {[cls: string]: number}}} | undefined): ComposedItem => {
  if (!spellEntry) return {price: 0, problems: [`${order.spell} is no spell of the library`]};
  const problems: string[] = [];
  const levels = spellEntry.data.levels || {};
  const made = defaultMaking(levels);
  if (!made) return {price: 0, problems: [`${spellEntry.name} is on no class's list`]};
  const level = order.level ?? made.level;
  if (order.level !== undefined && !Object.values(levels).includes(order.level)) problems.push(`${spellEntry.name} is cast at level ${[...new Set(Object.values(levels))].sort().join(', ')}, not ${order.level}`);
  if (level > SPELL_ITEM_MAX_LEVEL[order.kind]) problems.push(`a ${order.kind} holds a spell of level ${SPELL_ITEM_MAX_LEVEL[order.kind]} at most, ${spellEntry.name} is ${level}`);
  const least = order.level === undefined ? made.casterLevel : leastCasterLevel(levels, level);
  const casterLevel = order.casterLevel ?? least;
  if (casterLevel < least) problems.push(`${spellEntry.name} at level ${level} is cast at caster level ${least} at least, not ${casterLevel}`);
  const material = componentCost(spellEntry.text) * (order.kind === 'wand' ? 50 : 1);
  const price = round2(SPELL_ITEM_PRICE[order.kind] * (level || 0.5) * casterLevel + material);
  const name = `${order.kind.charAt(0).toUpperCase()}${order.kind.slice(1)} of ${spellEntry.name}`;
  const spell = {...JSON.parse(JSON.stringify(spellEntry.data.spell)), name: spellEntry.name} as Spell;
  const item = Object.assign(new Item(), {
    name, type: 'other', description: spellEntry.text, weight: 0, quantity: Math.max(1, Math.floor(order.quantity ?? 1)),
    slot: order.kind === 'wand' ? 'held' : 'slotless', libraryId: spellEntry.id,
    parts: {spell: spellEntry.id, casterLevel}, cost: gpToPurse(price),
    casts: {kind: order.kind, spells: [{spell, level, casterLevel}],
      ...(order.kind === 'wand' ? {charges: {total: 50, current: 50, per: 'none', label: 'charges'}} : {})},
  }) as Item;
  return {item: problems.length ? undefined : item, price, problems};
};
