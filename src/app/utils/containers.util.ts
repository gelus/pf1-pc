import {Item} from './item.class';

// where a character's things are: on it, in a container (a backpack, a bag of holding, a wagon: an item with
// Item.container), or at a place it names (the inn, home: Character.places). an item records where it is (Item.in, the
// container's or place's id), left out for one on the character. what is carried is worked out, never kept on the
// item: an item on the character is carried, one in a container is carried while that container is (all the way up),
// one at a place is not. a container on the character is carried unless it is left (Item.carried false: a wagon goes
// with the party, its load is not the character's). an equipped item is on the character
// items are read as they are saved (plain json), so every field may be missing

export interface Place {
  id: string;
  name: string;
}

// what makes an item a container: what it holds, in pounds (a bag of holding I's 250), when its page says, and
// whether what is in it weighs nothing to its bearer (an extradimensional space: it always weighs its own weight)
export interface ContainerData {
  capacity?: number;
  weightless?: boolean;
}

export const isContainer = (item: Item | undefined | null): boolean => !!item?.container;

type Holder = {inventory?: Item[], places?: Place[]};

// the container an item is in, if it is in one
export const containerOf = (char: Holder, item: Item): Item | undefined =>
  item.in ? (char.inventory || []).find(other => other.id === item.in && other !== item && isContainer(other)) : undefined;

export const placeOf = (char: Holder, item: Item): Place | undefined =>
  item.in ? (char.places || []).find(place => place.id === item.in) : undefined;

// the containers an item is in, the nearest first (a pouch in a backpack: the pouch, the backpack). a loop of
// containers saved by mistake ends where it comes round
const containersAround = (char: Holder, item: Item): Item[] => {
  const chain: Item[] = [];
  for (let at = containerOf(char, item); at && !chain.includes(at) && at !== item; at = containerOf(char, at)) chain.push(at);
  return chain;
};

// whether the character carries the item: it is on the character (a container not left), or in containers it carries
export const itemCarried = (char: Holder, item: Item): boolean => {
  if (item.equipped) return true;
  if (placeOf(char, item)) return false;
  const container = containerOf(char, item);
  if (!container) return !(isContainer(item) && item.carried === false);
  return itemCarried(char, container);
};

// whether the item weighs nothing to its bearer: in an extradimensional space (a bag of holding), at any depth
export const weightless = (char: Holder, item: Item): boolean => containersAround(char, item).some(c => !!c.container?.weightless);

// the weight of all of an item there is, on its own
export const itemWeight = (item: Item): number =>
  Math.round((Number(item.weight) || 0) * (Number(item.quantity ?? 1) || 0) * 100) / 100;

// what the character's carried items weigh: each one carried and not in an extradimensional space
export const carriedItemsWeight = (char: Holder): number =>
  (char.inventory || []).filter(item => itemCarried(char, item) && !weightless(char, item)).reduce((sum, item) => sum + itemWeight(item), 0);

// what is in a container, or at a place, directly
export const contentsOf = (char: Holder, holder: {id: string}): Item[] => (char.inventory || []).filter(item => item.in === holder.id);

// what a container holds, at any depth, in pounds: what its capacity is held to (a bag of holding counts what is in
// it, though its bearer carries none of it)
export const contentsWeight = (char: Holder, container: Item, seen = new Set<string>()): number => {
  seen.add(container.id);
  return Math.round(contentsOf(char, container).filter(item => !seen.has(item.id))
    .reduce((sum, item) => sum + itemWeight(item) + (isContainer(item) && !item.container?.weightless ? contentsWeight(char, item, seen) : 0), 0) * 100) / 100;
};

// what a carried container adds to the character's load: its own weight and, unless its contents weigh nothing,
// theirs
export const containerLoad = (char: Holder, container: Item): number =>
  Math.round((itemWeight(container) + (container.container?.weightless ? 0 : contentsWeight(char, container))) * 100) / 100;

// the places an item may go: on the character (undefined), a container that is neither it nor in it, a place
export const destinationsFor = (char: Holder, item: Item): {id: string | undefined, name: string}[] => [
  {id: undefined, name: 'On you'},
  ...(char.inventory || []).filter(c => isContainer(c) && c !== item && !containersAround(char, c).includes(item)).map(c => ({id: c.id, name: c.name})),
  ...(char.places || []).map(p => ({id: p.id, name: p.name})),
];

// what the rules warn of, never refuse: a container holding more than it can, an extradimensional space put inside
// another (Core Rulebook, bag of holding: a rift to the Astral Plane)
export const containerWarnings = (char: Holder): string[] => {
  const warnings: string[] = [];
  for (const container of (char.inventory || []).filter(isContainer)) {
    const capacity = Number(container.container?.capacity);
    const held = contentsWeight(char, container);
    if (capacity > 0 && held > capacity) warnings.push(`${container.name} holds ${held} lbs., more than its ${capacity}`);
    if (container.container?.weightless && containersAround(char, container).some(c => c.container?.weightless)) {
      warnings.push(`${container.name} is inside another extradimensional space: putting one in another tears a rift to the Astral Plane`);
    }
  }
  return warnings;
};

// the inventory without an item: what was in it (a container) goes where it was, so nothing is lost with a backpack
export const withoutItem = (inventory: Item[], item: Item): Item[] => inventory.filter(other => other !== item).map(other =>
  other.in === item.id ? Object.assign(other, {in: item.in}) : other);
