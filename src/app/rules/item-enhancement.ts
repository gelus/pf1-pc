import {Feature} from '../interfaces/character.interface';
import {Item} from '../utils/item.class';
import {isArmor, isShield} from '../utils/equipment.util';

// the enhancement bonus of armor and shields (Core Rulebook, magic armor): it adds to the armor's own armor bonus (the
// shield's own shield bonus), and the sum is one bonus of that type. so a +1 chain shirt is armor +5, which bracers of
// armor +6 beat as a whole, and magic vestment's +3 takes the place of the shirt's +1, enhancement bonuses not
// stacking. the enhancement is the character's armorEnhancement (shieldEnhancement), typed enhancement so the best
// counts, given by the item or a spell: here the worn armor's own armor bonus (the held shield's shield bonus) reads
// it. works on the applied character's copy of the item
export const withEnhancement = (item: Item): Feature[] => {
  const [type, path] = isShield(item) ? ['shield', 'shieldEnhancement'] : isArmor(item) ? ['armor', 'armorEnhancement'] : [];
  if (!type) return item.features || [];
  for (const feature of item.features || []) {
    const ac = feature?.adjustments?.['ac'] as {value?: unknown, type?: string, mode?: string} | undefined;
    if (!ac || typeof ac !== 'object' || String(ac.type || '').toLowerCase() !== type || (ac.mode && ac.mode !== 'add')) continue;
    if (typeof ac.value !== 'number' && typeof ac.value !== 'string') continue;
    (feature.adjustments as {[path: string]: unknown})['ac'] = {...ac, value: `${typeof ac.value === 'number' ? ac.value : `(${ac.value})`} + {stat:${path}}`};
  }
  return item.features || [];
};

// the enhancement bonus of an item, which {enhancement} in its features' formulas reads (a quality's Stealth bonus
// "equal to the weapon's enhancement bonus", impervious' CMD of twice it): its parts' when the library made it, else
// the best of its attacks' and its armor's or shield's own (armorEnhancement), 0 for none
export const itemEnhancement = (item: Item): number => {
  const parts = Number(item.parts?.enhancement);
  if (parts > 0) return parts;
  let best = 0;
  for (const feature of item.features || []) {
    const adjustments = (feature?.adjustments || {}) as {[path: string]: unknown};
    for (const list of ['melee', 'ranged']) {
      for (const attack of ([] as {enhancement?: unknown}[]).concat((adjustments[list] as {enhancement?: unknown}[]) || [])) {
        best = Math.max(best, Number(attack?.enhancement) || 0);
      }
    }
    for (const path of ['armorEnhancement', 'shieldEnhancement']) {
      const given = adjustments[path] as {value?: unknown} | number | undefined;
      best = Math.max(best, Number(typeof given === 'object' ? given?.value : given) || 0);
    }
  }
  return best;
};

// an item's features with {enhancement} written as its enhancement bonus, as a spell's {casterLevel} is at its cast
export const atItemEnhancement = (features: Feature[], enhancement: number): Feature[] => features.map(feature => {
  const written = JSON.stringify(feature?.adjustments ?? {});
  return /\{enhancement\}/i.test(written)
    ? new Feature({...feature, adjustments: JSON.parse(written.replace(/\{enhancement\}/gi, String(enhancement)))}) : feature;
});
