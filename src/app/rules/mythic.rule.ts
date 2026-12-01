import {RuleModule, ruleFeature} from './rule-module';

// a mythic character's mythic power (Mythic Adventures): 3 + 2 a tier uses a day, added to its Mythic Power pool (a
// special attack the character keeps, ApplyCharacterService.setMythicTier) as extra uses, so they are spent and rested
// back as any feature's
export const mythicRule: RuleModule = {
  name: 'mythic',
  base: raw => {
    const tier = Math.max(0, Math.floor(Number(raw.mythicTier) || 0));
    return tier ? [ruleFeature(`mythic tier ${tier}`, {'extraUses.mythic power': 3 + 2 * tier})] : [];
  },
};
