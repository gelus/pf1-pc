import {Size, sizes} from '../interfaces/character.interface';
import {Item} from '../utils/item.class';
import {clampSize} from '../utils/size.util';

// a weapon made for a creature of another size (Core Rulebook, equipment, "inappropriately sized weapons"): its wielder
// takes -2 on attack rolls for each size category between them, and it is one step harder to wield for each category
// it is larger (light, one-handed, two-handed), one step easier for each smaller. a weapon that comes out lighter
// than light or heavier than two-handed can't be wielded at all. its dice are those of its own size. an item made for
// its wielder (sizedFor left out) is none of this. a size change of the wielder (enlarge person) changes its gear
// with it, so only the wielder's base size counts

// the size an item is made for, as an index into sizes, undefined for its wielder's own
export const itemSizeOf = (item: Pick<Item, 'sizedFor'> | undefined): number | undefined => {
  const index = sizes.findIndex(name => name.toLowerCase() === String(item?.sizedFor ?? '').trim().toLowerCase());
  return index >= 0 ? index : undefined;
};

// the size categories an item is larger than its wielder (negative: smaller), 0 for one made for its wielder
export const sizeStepsOf = (item: Pick<Item, 'sizedFor'> | undefined, wielderSize: number): number => {
  const own = itemSizeOf(item);
  return own === undefined ? 0 : own - clampSize(wielderSize);
};

export type Effort = 'light' | 'one-handed' | 'two-handed';
const EFFORTS: Effort[] = ['light', 'one-handed', 'two-handed'];

// the effort a weapon takes for a wielder of its own size: two-handed when it takes two hands, light when its attack
// is light
export const ownEffortOf = (item: Item): Effort => {
  if (Number(item.hands) >= 2) return 'two-handed';
  const attacks = (item.features || []).flatMap(f => ['melee', 'ranged'].flatMap(list => ([] as unknown[]).concat((f?.adjustments as {[k: string]: unknown})?.[list] ?? [])));
  if (attacks.some(a => (a as {hand?: string})?.hand === 'two-handed')) return 'two-handed';
  if (attacks.some(a => (a as {light?: boolean})?.light)) return 'light';
  return 'one-handed';
};

// the effort the weapon takes for this wielder, undefined when it can't be wielded at all
export const effortFor = (item: Item, wielderSize: number): Effort | undefined =>
  EFFORTS[EFFORTS.indexOf(ownEffortOf(item)) + sizeStepsOf(item, wielderSize)];

export const sizeName = (size: number): Size => sizes[clampSize(size)] as Size;
