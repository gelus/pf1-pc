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
