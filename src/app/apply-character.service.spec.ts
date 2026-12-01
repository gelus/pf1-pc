import { formatProblems, validateFeature } from './rules/adjustment-schema';
import { statTotal } from './stat-display/stat-total';
import { resolveStat } from './ai/character-reader';
import { Item } from './utils/item.class';
import { skillRankBudget } from './characterPipes/remaining-ranks.pipe';
import { CLASS_PRESETS, classLevelFromPreset } from './rules/class-presets';
import { ClassLevel } from './utils/classlevel.class';
import { TestBed } from '@angular/core/testing';

import { ApplyCharacterService } from './apply-character.service';
import {Character} from './utils/character.class';
import {Feature, Spell} from './interfaces/character.interface';
import exampleCharacter from './example-character.json';

describe('ApplyCharacterService', () => {
  let service: ApplyCharacterService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
  });

  it('should apply to ALL melee attacks on the appliedChar, not the raw char', () => {
    const char = new Character();

    char.inventory.push({
      "id": "one", "description": "Big Axe", "equipped": true,
      "features": [
        {
          "id": "ft1-id", "name": "Big Axe", "description": "My Big Axe Attack",
          "adjustments": {
            "melee": {
              "type": "iterative", "name": "Big Axe", "damage": "1d12",
              "toHitAbility": "str", "toHitBonus": 0, "damageAbility": "str",
              "crit": 20, "critMultiplier": 2, "range": 0, "damageType": [ "S" ]
            }
          }
        }
      ],
    } as any);

    char.conditions.push({
      "id": "two", "name": "Punch", "description": "A new Feature",
      "adjustments": {
        "melee": {
          "type": "iterative", "name": "Punch", "damage": "1d12",
          "toHitAbility": "str", "toHitBonus": 0, "damageAbility": "str",
          "crit": 20, "critMultiplier": 2, "range": 0, "damageType": [ "B" ]
        }
      },
      "active": true
    } as any);

    char.feats.push(new Feature({
      id: 'feat1',
      name: 'Weapon Focus',
      active: true,
      adjustments: {
        'melee.*.toHitBonus': 1,
        'melee.*.crit': -1,
      } as any
    }));

    service.initializeCharacter(char);
    const raw = service.raw();
    const applied = service.applied();

    // Verify raw character was not modified
    expect(raw.melee.length).toBe(0);
    expect((raw.inventory[0].features[0].adjustments.melee as any).toHitBonus).toBe(0, 'raw attack from item in inventory, toHitBonus should be 0');
    expect((raw.inventory[0].features[0].adjustments.melee as any).crit).toBe(20, 'raw attack from item in inventory, crit should be 20');
    expect((raw.conditions[0].adjustments.melee as any).toHitBonus).toBe(0, 'raw attack from condition feature, toHitBonus should be 0');
    expect((raw.conditions[0].adjustments.melee as any).crit).toBe(20, 'raw attack from condition feature, crit should be 20');

    // Verify applied character has the new attack with adjustments
    expect(applied.melee.length).toBe(2);

    expect(applied.melee[1].name).toBe('Big Axe');
    expect(applied.melee[1].toHitBonus).toBe(1);
    expect(applied.melee[1].crit).toBe(19);

    expect(applied.melee[0].name).toBe('Punch');
    expect(applied.melee[0].toHitBonus).toBe(1);
    expect(applied.melee[0].crit).toBe(19);

  }); // close test

  it('should apply to ALL ranged attacks on the appliedChar, not the raw char', () => {
    const char = new Character();

    char.inventory.push({
      "id": "one", "description": "Big Axe", "equipped": true,
      "features": [
        {
          "id": "ft1-id", "name": "Big Axe", "description": "My Big Axe Attack",
          "adjustments": {
            "ranged": {
              "type": "iterative", "name": "Big Axe", "damage": "1d12",
              "toHitAbility": "str", "toHitBonus": 0, "damageAbility": "str",
              "crit": 20, "critMultiplier": 2, "range": 0, "damageType": [ "S" ]
            }
          }
        }
      ],
    } as any);

    char.conditions.push({
      "id": "two", "name": "Punch", "description": "A new Feature",
      "adjustments": {
        "ranged": {
          "type": "iterative", "name": "Punch", "damage": "1d12",
          "toHitAbility": "str", "toHitBonus": 0, "damageAbility": "str",
          "crit": 20, "critMultiplier": 2, "range": 0, "damageType": [ "B" ]
        }
      },
      "active": true
    } as any);

    char.feats.push(new Feature({
      id: 'feat1',
      name: 'Weapon Focus',
      active: true,
      adjustments: {
        'ranged.*.toHitBonus': 1,
        'ranged.*.crit': -1,
      } as any
    }));

    service.initializeCharacter(char);
    const raw = service.raw();
    const applied = service.applied();

    // Verify raw character was not modified
    expect(raw.melee.length).toBe(0);
    expect((raw.inventory[0].features[0].adjustments.ranged as any).toHitBonus).toBe(0, 'raw attack from item in inventory, toHitBonus should be 0');
    expect((raw.inventory[0].features[0].adjustments.ranged as any).crit).toBe(20, 'raw attack from item in inventory, crit should be 20');
    expect((raw.conditions[0].adjustments.ranged as any).toHitBonus).toBe(0, 'raw attack from condition feature, toHitBonus should be 0');
    expect((raw.conditions[0].adjustments.ranged as any).crit).toBe(20, 'raw attack from condition feature, crit should be 20');

    // Verify applied character has the new attack with adjustments
    expect(applied.ranged.length).toBe(2);

    expect(applied.ranged[1].name).toBe('Big Axe');
    expect(applied.ranged[1].toHitBonus).toBe(1);
    expect(applied.ranged[1].crit).toBe(19);

    expect(applied.ranged[0].name).toBe('Punch');
    expect(applied.ranged[0].toHitBonus).toBe(1);
    expect(applied.ranged[0].crit).toBe(19);

  }); // close test

  it('should apply melee and range to the correct fields', () => {
    const char = new Character();

    char.inventory.push({
      "id": "one", "description": "Big Axe", "equipped": true,
      "features": [
        {
          "id": "ft1-id", "name": "Big Axe", "description": "My Big Axe Attack",
          "adjustments": {
            "melee": {
              "type": "iterative", "name": "Big Axe", "damage": "1d12",
              "toHitAbility": "str", "toHitBonus": 0, "damageAbility": "str",
              "crit": 20, "critMultiplier": 2, "range": 0, "damageType": [ "S" ]
            }
          }
        }
      ],
    } as any,
      {
      "id": "r1", "description": "Big Bow", "equipped": true,
      "features": [
        {
          "id": "ft1-id", "name": "Big Bow", "description": "My Bow Attack",
          "adjustments": {
            "ranged": {
              "type": "iterative", "name": "Big Bow", "damage": "1d12",
              "toHitAbility": "str", "toHitBonus": 0, "damageAbility": "str",
              "crit": 20, "critMultiplier": 2, "range": 0, "damageType": [ "S" ]
            }
          }
        }
      ],
    } as any);

    char.conditions.push({
      "id": "two", "name": "Punch", "description": "A new Feature",
      "adjustments": {
        "melee": {
          "type": "iterative", "name": "Punch", "damage": "1d12",
          "toHitAbility": "str", "toHitBonus": 0, "damageAbility": "str",
          "crit": 20, "critMultiplier": 2, "range": 0, "damageType": [ "B" ]
        }
      },
      "active": true
    } as any,
    {
      "id": "two", "name": "Thrown Rock", "description": "A new Feature",
      "adjustments": {
        "ranged": {
          "type": "iterative", "name": "Thrown Rock", "damage": "1d12",
          "toHitAbility": "str", "toHitBonus": 0, "damageAbility": "str",
          "crit": 20, "critMultiplier": 2, "range": 0, "damageType": [ "B" ]
        }
      },
      "active": true
    } as any);

    char.feats.push(new Feature({
      id: 'feat1',
      name: 'Weapon Focus',
      active: true,
      adjustments: {
        'melee.*.toHitBonus': 1,
      } as any
    }));
    char.feats.push(new Feature({
      id: 'feat2',
      name: 'Range Focus',
      active: true,
      adjustments: {
        'ranged.*.crit': -1,
      } as any
    }));

    service.initializeCharacter(char);
    const raw = service.raw();
    const applied = service.applied();

    // Verify raw character was not modified
    expect(raw.melee.length).toBe(0);
    expect((raw.inventory[0].features[0].adjustments.melee as any).toHitBonus).toBe(0, 'raw attack from item in inventory, toHitBonus should be 0');
    expect((raw.inventory[0].features[0].adjustments.melee as any).crit).toBe(20, 'raw attack from item in inventory, crit should be 20');
    expect((raw.inventory[1].features[0].adjustments.ranged as any).toHitBonus).toBe(0, 'raw range attack from item in inventory, toHitBonus should be 0');
    expect((raw.inventory[1].features[0].adjustments.ranged as any).crit).toBe(20, 'raw range attack from item in inventory, crit should be 20');
    expect((raw.conditions[0].adjustments.melee as any).toHitBonus).toBe(0, 'raw attack from condition feature, toHitBonus should be 0');
    expect((raw.conditions[0].adjustments.melee as any).crit).toBe(20, 'raw attack from condition feature, crit should be 20');
    expect((raw.conditions[1].adjustments.ranged as any).toHitBonus).toBe(0, 'raw range attack from condition feature, toHitBonus should be 0');
    expect((raw.conditions[1].adjustments.ranged as any).crit).toBe(20, 'raw range attack from condition feature, crit should be 20');

    // Verify applied character has the new attack with adjustments
    expect(applied.melee.length).toBe(2);

    expect(applied.melee[1].name).toBe('Big Axe');
    expect(applied.melee[1].toHitBonus).toBe(1);
    expect(applied.melee[1].crit).toBe(20);

    expect(applied.melee[0].name).toBe('Punch');
    expect(applied.melee[0].toHitBonus).toBe(1);
    expect(applied.melee[0].crit).toBe(20);

    expect(applied.ranged[1].name).toBe('Big Bow');
    expect(applied.ranged[1].toHitBonus).toBe(0);
    expect(applied.ranged[1].crit).toBe(19);

    expect(applied.ranged[0].name).toBe('Thrown Rock');
    expect(applied.ranged[0].toHitBonus).toBe(0);
    expect(applied.ranged[0].crit).toBe(19);

  }); // close test

  describe('touch and flat-footed AC', () => {

    const applyChar = (mutate: (char: Character) => void = () => {}): Character => {
      const char = new Character();
      mutate(char);
      service.initializeCharacter(char);
      return service.applied();
    };

    const feature = (name: string, adjustments: any): Feature => new Feature({name, active: true, adjustments});

    it('should default both to the base AC of an unadjusted character', () => {
      const applied = applyChar();

      expect(applied.touchAc).toBe(10);
      expect(applied.flatFootedAc).toBe(10);
    });

    it('should drop armor, shield and natural armor bonuses from touch AC but keep them in flat-footed AC', () => {
      const applied = applyChar(char => char.feats.push(
        feature('Chainmail', {ac: {value: 6, type: 'armor'}}),
        feature('Heavy Shield', {ac: {value: 2, type: 'shield'}}),
        feature('Scales', {ac: {value: 3, type: 'natural armor'}}),
      ));

      expect(applied.ac).toBe(21);
      expect(applied.touchAc).toBe(10);
      expect(applied.flatFootedAc).toBe(21);
    });

    it('should keep deflection and other bonuses in touch AC', () => {
      const applied = applyChar(char => char.feats.push(
        feature('Ring of Protection', {ac: {value: 2, type: 'deflection'}}),
        feature('Untyped Blessing', {ac: 1}),
      ));

      expect(applied.touchAc).toBe(13);
      expect(applied.flatFootedAc).toBe(13);
    });

    it('should drop dodge bonuses from flat-footed AC but keep them in touch AC', () => {
      const applied = applyChar(char => char.feats.push(
        feature('Dodge', {ac: {value: 1, type: 'dodge'}}),
      ));

      expect(applied.ac).toBe(11);
      expect(applied.touchAc).toBe(11);
      expect(applied.flatFootedAc).toBe(10);
    });

    it('should leave the dex modifier of the character to the sheet, just like the AC stat does', () => {
      const applied = applyChar(char => char.abilityScores.dex = 16);

      // the dex modifier is not an adjustment, the stat display adds it to the AC stats it applies to
      expect(applied.ac).toBe(10);
      expect(applied.touchAc).toBe(10);
      expect(applied.flatFootedAc).toBe(10);
    });

    it('should drop a dex bonus from flat-footed AC but keep it in touch AC', () => {
      const applied = applyChar(char => char.feats.push(
        feature('Cats Grace', {ac: {value: 2, type: 'dex'}}),
      ));

      expect(applied.ac).toBe(12);
      expect(applied.touchAc).toBe(12);
      expect(applied.flatFootedAc).toBe(10);
    });

    it('should keep a dex penalty in both touch and flat-footed AC', () => {
      const applied = applyChar(char => char.feats.push(
        feature('Clumsy', {ac: {value: -2, type: 'dex'}}),
      ));

      expect(applied.ac).toBe(8);
      expect(applied.touchAc).toBe(8);
      expect(applied.flatFootedAc).toBe(8);
    });

    it('should not count an overwritten same type bonus', () => {
      const applied = applyChar(char => char.feats.push(
        feature('Chainmail', {ac: {value: 6, type: 'armor'}}),
        feature('Padded Armor', {ac: {value: 1, type: 'armor'}}),
      ));

      expect(applied.ac).toBe(16);
      expect(applied.touchAc).toBe(10);
    });

    it('should override a smaller same type bonus applied earlier from another source', () => {
      const applied = applyChar(char => char.feats.push(
        feature('Padded Armor', {ac: {value: 1, type: 'armor'}}),
        feature('Chainmail', {ac: {value: 6, type: 'armor'}}),
      ));

      expect(applied.ac).toBe(16);
      expect(applied.touchAc).toBe(10);

      const armorAdjustments = service.adjustmentsMap['ac']
        .map(adjustment => [adjustment.origin, adjustment.overwritten]);
      expect(armorAdjustments).toEqual([['Padded Armor', true], ['Chainmail', false]]);
    });

    it('should account for adjustments that resolve after the ability mods are known', () => {
      const applied = applyChar(char => {
        char.abilityScores.dex = 14;
        // the Flat-Footed condition removes the dex bonus from AC with a calculated string
        char.conditions.push(feature('Flat-Footed', {ac: '-{mod:abilityScores.dex}'}));
      });

      expect(applied.ac).toBe(8);
      expect(applied.touchAc).toBe(8);
      expect(applied.flatFootedAc).toBe(8);
    });

    it('should track what adjusts the derived ACs in the adjustments map', () => {
      applyChar(char => char.feats.push(
        feature('Chainmail', {ac: {value: 6, type: 'armor'}}),
        feature('Dodge', {ac: {value: 1, type: 'dodge'}}),
      ));

      const adjustmentsOf = (stat: string) =>
        (service.adjustmentsMap[stat] ?? []).map(adjustment => [adjustment.value, adjustment.type, adjustment.origin]);

      expect(adjustmentsOf('ac')).toEqual([[6, 'armor', 'Chainmail'], [1, 'dodge', 'Dodge']]);
      expect(adjustmentsOf('touchAc')).toEqual([[1, 'dodge', 'Dodge']]);
      expect(adjustmentsOf('flatFootedAc')).toEqual([[6, 'armor', 'Chainmail']]);
    });

    it('should add adjustments made directly to touchAc and flatFootedAc', () => {
      const applied = applyChar(char => char.feats.push(
        feature('Weirdly Specific Feat', {touchAc: 2, flatFootedAc: 3}),
      ));

      expect(applied.touchAc).toBe(12);
      expect(applied.flatFootedAc).toBe(13);
    });

  }); // close describe

  describe('bonus stacking', () => {

    const applyChar = (mutate: (char: Character) => void = () => {}): Character => {
      const char = new Character();
      mutate(char);
      service.initializeCharacter(char);
      return service.applied();
    };

    const feature = (name: string, adjustments: any): Feature => new Feature({name, active: true, adjustments});
    const overwrittenOf = (stat: string) =>
      (service.adjustmentsMap[stat] ?? []).map(adjustment => [adjustment.origin, adjustment.overwritten]);

    it('applies only the highest of two bonuses of a type that does not stack', () => {
      const applied = applyChar(char => char.feats.push(
        feature('Ring of Protection +1', {ac: {value: 1, type: 'deflection'}}),
        feature('Shield of Faith', {ac: {value: 2, type: 'deflection'}}),
      ));

      expect(applied.ac).toBe(12);
      expect(overwrittenOf('ac')).toEqual([['Ring of Protection +1', true], ['Shield of Faith', false]]);
    });

    it('stacks dodge bonuses with each other, in ac and touch ac, and drops all of them from flat-footed ac', () => {
      const applied = applyChar(char => char.feats.push(
        feature('Dodge', {ac: {value: 1, type: 'dodge'}}),
        feature('Haste', {ac: {value: 1, type: 'Dodge'}}),
        feature('Fighting Defensively', {ac: {value: 2, type: 'dodge'}}),
      ));

      expect(applied.ac).toBe(14);
      expect(applied.touchAc).toBe(14);
      expect(applied.flatFootedAc).toBe(10);
      expect(overwrittenOf('ac').every(([, overwritten]) => !overwritten)).toBeTrue();
    });

    it('stacks circumstance bonuses from different sources, not those from the same source', () => {
      const applied = applyChar(char => {
        char.feats.push(
          feature('Masterwork Tools', {'skills.disable device.value': {value: 2, type: 'circumstance'}}),
          feature('Helpful Ally', {'skills.disable device.value': {value: 2, type: 'circumstance'}}),
          // one source giving circumstance bonuses to the same skill twice (to it and to every dex skill)
          feature('Lucky Charm', {
            'skills.acrobatics.value': {value: 1, type: 'circumstance'},
            'skills.@dex.value': {value: 2, type: 'circumstance'},
          }),
        );
      });

      expect(applied.skills['disable device'].value).toBe(2 + 2 + 2);
      expect(applied.skills['acrobatics'].value).toBe(2);
      expect(overwrittenOf('skills.acrobatics.value')).toEqual([['Lucky Charm', true], ['Lucky Charm', false]]);
    });

    it('does not stack racial bonuses', () => {
      const applied = applyChar(char => char.feats.push(
        feature('Keen Senses', {'skills.perception.value': {value: 2, type: 'racial'}}),
        feature('Other Racial Trait', {'skills.perception.value': {value: 1, type: 'racial'}}),
      ));

      expect(applied.skills['perception'].value).toBe(2);
    });

    it('stacks untyped bonuses', () => {
      const applied = applyChar(char => char.feats.push(
        feature('One', {ac: 1}),
        feature('Two', {ac: 1}),
      ));

      expect(applied.ac).toBe(12);
    });

    it('stacks dodge bonuses of a conditional adjustment with each other and with the dodge bonuses that always apply', () => {
      const applied = applyChar(char => char.feats.push(
        feature('Dodge', {ac: {value: 1, type: 'dodge'}}),
        feature('Defensive Training', {'ac[giants]': {value: 4, type: 'dodge'}}),
        feature('Giant Dodger', {'ac[giants]': {value: 2, type: 'dodge'}}),
        feature('Ring of Protection', {'ac[giants]': {value: 1, type: 'deflection'}, ac: {value: 2, type: 'deflection'}}),
      ));

      expect(applied.ac).toBe(13);
      const [giants] = service.computeVariantsForPaths(['ac'], Number(applied.ac), applied);
      // 13 + 4 + 2 dodge, the deflection +1 against giants loses to the +2 that always applies
      expect(giants.total).toBe(19);
      expect(giants.entries.map(e => [e.entry.origin, e.overwritten])).toEqual([
        ['Defensive Training', false], ['Giant Dodger', false], ['Ring of Protection', true],
      ]);
      expect(service.adjustmentsMap['ac'].filter(e => e.variant).map(e => e.overwritten)).toEqual([false, false, true]);
    });

  }); // close describe

  describe('spell casting', () => {
    const spell = (name: string, adjustments?: any): Spell => ({
      name,
      school: 'Abjuration',
      castingTime: '1 standard action',
      components: ['V', 'S'],
      range: 'Personal',
      target: 'You',
      duration: '1 minute/level',
      savingThrow: 'None',
      spellResistance: false,
      description: `${name} description`,
      adjustments,
    });

    const casterAdjustment = (casterLevel: number, current: number, spells: Spell[]) => ({
      spells: {
        wizard: {
          name: 'Wizard',
          ability: 'int',
          casterLevel,
          concentration: casterLevel,
          spells: [{perDay: {total: current, current}, spells}],
        },
      },
    });

    const spellCharacter = (): Character => {
      const char = new Character();
      char.abilityScores.int = 16;
      char.classLevels.push(
        {name: 'Wizard', level: 1, hitDice: 6, rolledHp: 0, classSkills: [], skillRanks: 2, startingWealth: 70,
          features: [new Feature({name: 'Wizard spellcasting 1', adjustments: casterAdjustment(1, 2, [spell('Shield', {ac: {value: 4, type: 'shield'}})])})]},
        {name: 'Wizard', level: 2, hitDice: 6, rolledHp: 4, classSkills: [], skillRanks: 2, startingWealth: 0,
          features: [new Feature({name: 'Wizard spellcasting 2', adjustments: casterAdjustment(1, 1, [spell('Mage Hand')])})]},
      );
      char.feats.push(new Feature({
        name: 'Bonus spell',
        adjustments: {'spells.wizard.spells.0.spells': [spell('Light')]},
      }));
      return char;
    };

    it('merges class-level and feature adjustments by origin and spell level', () => {
      const char = spellCharacter();
      service.initializeCharacter(char);

      const wizard = service.applied().spells.wizard;
      expect(wizard.name).toBe('Wizard');
      expect(wizard.ability).toBe('int');
      expect(wizard.casterLevel).toBe(2);
      expect(wizard.concentration).toBe(2);
      expect(wizard.spells[0].perDay).toEqual({total: 3, current: 3});
      expect(wizard.spells[0].spells.map(({name}) => name)).toEqual(['Shield', 'Mage Hand', 'Light']);

      expect(service.raw().spells).toEqual({});
      expect((char.classLevels[0].features[0].adjustments.spells as any).wizard.spells[0].perDay.current).toBe(2);
    });

    it('consumes and resets the raw charge sources behind an applied spell level', () => {
      service.initializeCharacter(spellCharacter());

      expect(service.consumeSpellLevel('spells', 'wizard', 0)).toBeTrue();
      expect(service.applied().spells.wizard.spells[0].perDay.current).toBe(2);

      service.resetSpellLevel('spells', 'wizard', 0);
      expect(service.applied().spells.wizard.spells[0].perDay.current).toBe(3);
    });

    it('casts a spell on self as an active condition after spending its charge', () => {
      service.initializeCharacter(spellCharacter());
      const shield = service.applied().spells.wizard.spells[0].spells[0];

      expect(service.castSpell('spells', 'wizard', 0, shield, true)).toBeTrue();

      expect(service.raw().conditions.length).toBe(1);
      expect(service.raw().conditions[0].name).toBe('Shield');
      expect(service.raw().conditions[0].active).toBeTrue();
      expect(service.applied().ac).toBe(14);
      expect(service.applied().spells.wizard.spells[0].perDay.current).toBe(2);
    });

    it('creates, edits and deletes spells while preserving a feature-defined caster level', () => {
      service.initializeCharacter(spellCharacter());
      const added = spell('Read Magic');

      service.saveSpell('spells', 'wizard', 0, added, service.applied().spells.wizard);
      expect(service.applied().spells.wizard.casterLevel).toBe(2);
      expect(service.applied().spells.wizard.spells[0].spells.some(({name}) => name === 'Read Magic')).toBeTrue();

      const edited = {...added, name: 'Read Arcane Script'};
      service.saveSpell('spells', 'wizard', 0, edited, {}, {origin: 'wizard', levelIndex: 0, name: 'Read Magic'});
      expect(service.applied().spells.wizard.spells[0].spells.some(({name}) => name === 'Read Arcane Script')).toBeTrue();

      service.deleteSpell('spells', 'wizard', 0, 'Read Arcane Script');
      expect(service.applied().spells.wizard.spells[0].spells.some(({name}) => name === 'Read Arcane Script')).toBeFalse();
    });

    it('processes the example character class spells and racial spell-like abilities', () => {
      const char = Object.assign(new Character(), JSON.parse(JSON.stringify(exampleCharacter))) as Character;
      service.initializeCharacter(char);

      expect(service.applied().spells.barbarian.spells[0].spells[0].name).toBe('Detect Magic');
      expect(service.applied().spells.barbarian.spells[1].perDay).toEqual({
        total: 1,
        current: 1,
        label: '1st-level spells per day',
      });
      expect(service.applied().spellLikeAbilities['half-orc'].spells[0].spells[0].name).toBe('Touch of Fatigue');
    });
  });

  describe('Step 1: selectors, variants, and auto-fail', () => {
    const loadExample = (): Character =>
      Object.assign(new Character(), JSON.parse(JSON.stringify(exampleCharacter))) as Character;

    it('expands skills.*.value and skills.@<ability>.value to ordinary skills and specialties, never families, with concrete adjustmentsMap keys', () => {
      const char = loadExample();
      char.feats.push(
        new Feature({
          name: 'Master Artisan',
          active: true,
          adjustments: { 'skills.craft.subSkills.pottery.value': 1 },
        }),
        new Feature({
          name: 'Jack of All Trades',
          active: true,
          adjustments: { 'skills.*.value': 2 },
        }),
        new Feature({
          name: 'Nimble',
          active: true,
          adjustments: { 'skills.@dex.value': 3 },
        }),
        new Feature({
          name: 'Scholar',
          active: true,
          adjustments: { 'skills.@int.value': 4 },
        })
      );

      service.initializeCharacter(char);
      const applied = service.applied();

      // Families themselves are never adjusted
      expect(applied.skills['craft'].value).toBe(0);
      expect(applied.skills['knowledge'].value).toBe(0);
      expect(applied.skills['perform'].value).toBe(0);
      expect(applied.skills['profession'].value).toBe(0);

      // Dex skill gets +2 (*) and +3 (@dex) = 5
      expect(applied.skills['acrobatics'].value).toBe(5);
      expect(applied.skills['fly'].value).toBe(5);

      // Int specialty (pottery) gets +1 (Master Artisan) + 2 (*) + 4 (@int) = 7
      expect(applied.skills['craft'].subSkills!['pottery'].value).toBe(7);
      // Knowledge specialty gets +2 (*) + 4 (@int) = 6
      expect(applied.skills['knowledge'].subSkills!['arcana'].value).toBe(6);

      // No adjustmentsMap key under skills. ever contains * or @
      const skillMapKeys = Object.keys(service.adjustmentsMap).filter(k => k.startsWith('skills.'));
      expect(skillMapKeys.length).toBeGreaterThan(0);
      for (const k of skillMapKeys) {
        expect(k.includes('*')).toBeFalse();
        expect(k.includes('@')).toBeFalse();
      }
      expect(service.adjustmentsMap['skills.craft.subSkills.pottery.value'].map(e => e.origin)).toEqual([
        'Master Artisan',
        'Jack of All Trades',
        'Scholar',
      ]);
    });

    it('expands skills.<family>.subSkills.*.value and enforces selector tie rule after non-selector adjustments', () => {
      const char = loadExample();
      // Class feature appears FIRST in engine order, using a selector
      char.classLevels[0].features.push(
        new Feature({
          name: 'Early Selector Competence',
          active: true,
          adjustments: {
            'skills.craft.subSkills.*.value': { value: 2, type: 'competence' },
            'skills.@wis.value[sight]': { value: 2, type: 'competence' },
          },
        })
      );
      // Equipped item appears LAST in engine order, without a selector
      char.inventory.push({
        id: 'goggles',
        name: 'Goggles',
        equipped: true,
        features: [
          new Feature({
            name: 'Late Concrete Competence',
            active: true,
            adjustments: {
              'skills.craft.subSkills.pottery.value': { value: 2, type: 'competence' },
              'skills.perception.value[sight]': { value: 2, type: 'competence' },
            },
          }),
        ],
      } as any);

      service.initializeCharacter(char);
      const applied = service.applied();

      expect(applied.skills['craft'].subSkills!['pottery'].value).toBe(2);
      const potteryEntries = service.adjustmentsMap['skills.craft.subSkills.pottery.value'];
      expect(potteryEntries.find(e => e.origin === 'Late Concrete Competence')!.overwritten).toBeTrue();
      expect(potteryEntries.find(e => e.origin === 'Early Selector Competence')!.overwritten).toBeFalse();

      const perceptionSightEntries = service.adjustmentsMap['skills.perception.value'].filter(
        e => e.variant === 'sight'
      );
      expect(perceptionSightEntries.find(e => e.origin === 'Late Concrete Competence')!.overwritten).toBeTrue();
      expect(perceptionSightEntries.find(e => e.origin === 'Early Selector Competence')!.overwritten).toBeFalse();
    });

    it('handles Heroism variant example, trimming, stacking, and settling overwritten in applied()', () => {
      const char = loadExample();
      char.feats.push(
        new Feature({
          name: 'Heroism',
          active: true,
          adjustments: {
            'saves.will': { value: 1, type: 'morale' },
            'saves.will[fear]': { value: 2, type: 'morale' },
            'saves.will[ fear ]': 1,
          },
        })
      );
      // Note: exampleCharacter has Rage with saves.will {type: 'morale', value: 2}; disable Rage to isolate Will = 0
      const charClean = new Character();
      charClean.feats.push(
        new Feature({
          name: 'Heroism',
          active: true,
          adjustments: {
            'saves.will': { value: 1, type: 'morale' },
            'saves.will[fear]': { value: 2, type: 'morale' },
            'saves.will[ fear ]': 1,
          },
        })
      );

      service.initializeCharacter(charClean);
      const applied = service.applied();

      expect(applied.saves.will).toBe(1);
      expect(service.adjustmentsMap['saves.will[fear]']).toBeUndefined();
      expect(service.adjustmentsMap['saves.will[ fear ]']).toBeUndefined();
      expect(service.adjustmentsMap['saves.will']).toEqual([
        { adjusting: 'saves.will', origin: 'Heroism', value: 1, type: 'morale', overwritten: false },
        { adjusting: 'saves.will', origin: 'Heroism', value: 2, type: 'morale', overwritten: false, variant: 'fear' },
        { adjusting: 'saves.will', origin: 'Heroism', value: 1, type: '', overwritten: false, variant: 'fear' },
      ] as any);

      const variants = service.computeVariantsForPaths(['savingThrowBonus', 'saves.will'], 1, applied);
      expect(variants.length).toBe(1);
      expect(variants[0].name).toBe('fear');
      expect(variants[0].total).toBe(3);
    });

    it('marks non-beating typed variant entries as overwritten when applied() is computed', () => {
      const char = new Character();
      char.feats.push(
        new Feature({
          name: 'Greater Heroism',
          active: true,
          adjustments: {
            'saves.will': { value: 4, type: 'morale' },
            'saves.will[fear]': { value: 2, type: 'morale' },
          },
        }),
        new Feature({
          name: 'Equal Fear Bonus',
          active: true,
          adjustments: {
            'saves.will[fear]': { value: 4, type: 'morale' },
          },
        })
      );

      service.initializeCharacter(char);
      const applied = service.applied();
      expect(applied.saves.will).toBe(4);

      const fearEntries = service.adjustmentsMap['saves.will'].filter(e => e.variant === 'fear');
      expect(fearEntries.length).toBe(2);
      expect(fearEntries.every(e => e.overwritten)).toBeTrue();

      const variants = service.computeVariantsForPaths(['savingThrowBonus', 'saves.will'], 4, applied);
      expect(variants[0].total).toBe(4);
    });

    it('propagates ac[...] variants to touchAc and flatFootedAc respecting ignored bonus types', () => {
      const char = new Character();
      char.feats.push(
        new Feature({
          name: 'Giant Dodger',
          active: true,
          adjustments: {
            'ac[giants]': { value: 4, type: 'dodge' },
            'ac[arrows]': { value: 4, type: 'shield' },
          },
        })
      );

      service.initializeCharacter(char);
      const applied = service.applied();
      expect(applied.ac).toBe(10);
      expect(applied.touchAc).toBe(10);
      expect(applied.flatFootedAc).toBe(10);

      expect(service.adjustmentsMap['ac'].map(e => e.variant)).toEqual(['giants', 'arrows']);
      expect(service.adjustmentsMap['touchAc'].map(e => e.variant)).toEqual(['giants']);
      expect(service.adjustmentsMap['flatFootedAc'].map(e => e.variant)).toEqual(['arrows']);
    });

    it('records auto-fail without modifying stat numbers or participating in stacking', () => {
      const char = new Character();
      char.feats.push(
        new Feature({
          name: 'Competence Boost',
          active: true,
          adjustments: {
            'skills.perception.value': { value: 5, type: 'competence' },
            'skills.perception.value[sight]': { value: 'auto-fail', type: 'competence' },
            'skills.stealth.value': { value: 'auto-fail', type: 'competence' },
            'skills.stealth.value[darkness]': 4,
          },
        }),
        new Feature({
          name: 'Smaller Competence',
          active: true,
          adjustments: {
            'skills.stealth.value': { value: 3, type: 'competence' },
          },
        })
      );

      service.initializeCharacter(char);
      const applied = service.applied();

      expect(applied.skills['perception'].value).toBe(5);
      expect(applied.skills['stealth'].value).toBe(3);

      const percVariants = service.computeVariantsForPaths(
        ['skillCheckBonus', 'skills.perception.value'],
        5,
        applied
      );
      expect(percVariants.find(v => v.name === 'sight')!.total).toBe('auto-fail');

      expect(service.hasBaseAutoFail(['skills.stealth.value'])).toBeTrue();
      const stealthVariants = service.computeVariantsForPaths(
        ['skillCheckBonus', 'skills.stealth.value'],
        'auto-fail',
        applied
      );
      expect(stealthVariants.find(v => v.name === 'darkness')!.total).toBe('auto-fail');
    });
  });

  describe('Step 2: skill families and classSkills', () => {
    it('loads updated example-character.json with knowledge subSkills, empty open families, and correct classSkills', () => {
      const char = Object.assign(new Character(), JSON.parse(JSON.stringify(exampleCharacter))) as Character;
      service.initializeCharacter(char);
      const applied = service.applied();

      expect(applied.skills['knowledge (nature)']).toBeUndefined();
      expect(applied.skills['professions']).toBeUndefined();
      expect(applied.skills['profession']).toBeDefined();
      expect(Object.keys(applied.skills['craft'].subSkills!)).toEqual([]);
      expect(Object.keys(applied.skills['perform'].subSkills!)).toEqual([]);
      expect(Object.keys(applied.skills['profession'].subSkills!)).toEqual([]);

      expect(applied.skills['knowledge'].subSkills!['nature'].classSkill).toBeTrue();
      expect(applied.skills['knowledge'].subSkills!['arcana'].classSkill).toBeFalse();
    });

    it('adds open-family specialties via adjustments (lowercased), ignores invalid knowledge specialties and unknown classSkills', () => {
      const char = Object.assign(new Character(), JSON.parse(JSON.stringify(exampleCharacter))) as Character;
      char.classLevels[0].classSkills.push('PERFORM (Sing)', 'Not A Real Skill', 'knowledge (mythology)');
      char.feats.push(
        new Feature({
          name: 'Craft & Perform',
          active: true,
          adjustments: {
            'skills.craft.subSkills.Pottery.value': 0,
            'skills.perform.subSkills.Sing.value': 2,
            'skills.perform.subSkills.dance.value': 0,
            'skills.knowledge.subSkills.mythology.value': 5,
          },
        })
      );

      service.initializeCharacter(char);
      let applied = service.applied();

      expect(applied.skills['knowledge'].subSkills!['mythology']).toBeUndefined();
      expect(applied.skills['craft'].subSkills!['pottery']).toEqual({
        name: 'pottery',
        ranks: 0,
        value: 0,
        classSkill: true,
        baseAbility: 'int',
      });
      expect(applied.skills['perform'].subSkills!['sing'].classSkill).toBeTrue();
      expect(applied.skills['perform'].subSkills!['sing'].value).toBe(2);
      expect(applied.skills['perform'].subSkills!['dance'].classSkill).toBeFalse();

      // Store ranks on raw character, then toggle the feature off and back on
      service.raw().skills['craft'].subSkills = {
        pottery: { name: 'pottery', ranks: 1, value: 0, classSkill: false, baseAbility: 'int' },
      };
      service.update();
      expect(service.applied().skills['craft'].subSkills!['pottery'].ranks).toBe(1);

      // the feature off: the specialty keeps the rank put in it (it is spent, and counts), and no longer what the
      // feature gave it
      service.raw().feats[service.raw().feats.length - 1].active = false;
      service.update();
      applied = service.applied();
      expect(applied.skills['craft'].subSkills!['pottery']).toEqual(jasmine.objectContaining({ranks: 1}));
      expect(service.raw().skills['craft'].subSkills!['pottery'].ranks).toBe(1);
    });
  });

  describe('Step 4 & Step 5: conditionals, half speed, severity, and included conditions', () => {
    it('evaluates if and unless conditionals case-insensitively across all active feature locations', () => {
      const char = Object.assign(new Character(), JSON.parse(JSON.stringify(exampleCharacter))) as Character;
      char.feats.push(
        new Feature({
          name: 'Conditional Test',
          active: true,
          adjustments: {
            'saves.ref': { value: 2, if: ['darkvision', 'rage'] },
            'saves.fort': { value: 5, if: ['darkvision', 'missing feat'] },
            'denyDexBonus.ac': { value: true, unless: 'uncanny dodge' },
          },
        })
      );

      service.initializeCharacter(char);
      let applied = service.applied();
      expect(applied.saves.ref).toBe(2);
      expect(applied.saves.fort).toBe(2); // only Barbarian base +2, conditional +5 skipped
      expect(service.adjustmentsMap['saves.fort'].some(e => e.origin === 'Conditional Test')).toBeFalse();
      expect(applied.denyDexBonus.ac).toBeTrue();

      // Grant Uncanny Dodge via an equipped item's defensiveAbilities adjustment
      char.inventory.push({
        id: 'uncanny-ring',
        name: 'Ring',
        equipped: true,
        features: [
          new Feature({
            name: 'Grant Uncanny',
            active: true,
            adjustments: {
              defensiveAbilities: { name: 'Uncanny Dodge', adjustments: {} },
            },
          }),
        ],
      } as any);
      service.update();
      applied = service.applied();
      expect(applied.denyDexBonus.ac).toBeFalse();
      expect(service.adjustmentsMap['denyDexBonus.ac']).toBeUndefined();
    });

    it('halves speeds once after all adjustments and rounds down to a multiple of 5 ft', () => {
      const char = new Character();
      char.race.features.push(
        new Feature({
          name: 'Base Speed',
          active: true,
          adjustments: { 'speed.land': 25, 'speed.fly': 35 },
        })
      );
      char.feats.push(
        new Feature({
          name: 'Fleet',
          active: true,
          adjustments: { 'speed.land': 10 }, // 25 + 10 = 35 -> halved = 15
        })
      );
      char.conditions.push(
        new Feature({ name: 'Entangled', active: true, adjustments: { 'speed.*': 'half' } }),
        new Feature({ name: 'Exhausted', active: true, adjustments: { 'speed.*': 'half' } })
      );

      service.initializeCharacter(char);
      const applied = service.applied();
      expect(applied.speed.land).toBe(15);
      expect(applied.speed.fly).toBe(15);
      expect(applied.speed.swim).toBe(0);
      expect(service.adjustmentsMap['speed.land'].filter(e => e.value === 'half').length).toBe(2);
    });

    it('suppresses lower-severity and duplicate conditions while stacking Energy Drained', () => {
      const char = new Character();
      char.hp = 20;
      char.conditions.push(
        new Feature({
          name: 'Shaken',
          active: true,
          adjustments: { attackRollBonus: -2, savingThrowBonus: -2, skillCheckBonus: -2, abilityCheckBonus: -2 },
        }),
        new Feature({
          name: 'Panicked',
          active: true,
          adjustments: { savingThrowBonus: -2, skillCheckBonus: -2, abilityCheckBonus: -2 },
        }),
        new Feature({
          name: 'Dazzled',
          active: true,
          adjustments: { attackRollBonus: -1 },
        }),
        new Feature({
          name: 'Dazzled',
          active: true,
          adjustments: { attackRollBonus: -1 },
        }),
        new Feature({
          name: 'Energy Drained',
          active: true,
          adjustments: {
            attackRollBonus: -1,
            cmb: -1,
            cmd: -1,
            savingThrowBonus: -1,
            skillCheckBonus: -1,
            abilityCheckBonus: -1,
            hp: -5,
          },
        }),
        new Feature({
          name: 'Energy Drained',
          active: true,
          adjustments: {
            attackRollBonus: -1,
            cmb: -1,
            cmd: -1,
            savingThrowBonus: -1,
            skillCheckBonus: -1,
            abilityCheckBonus: -1,
            hp: -5,
          },
        })
      );
      // Conditional adjustment checking suppressed 'Shaken' must NOT trigger
      char.feats.push(
        new Feature({
          name: 'If Shaken Check',
          active: true,
          adjustments: { bab: { value: 9, if: 'Shaken' } },
        })
      );

      service.initializeCharacter(char);
      const applied = service.applied();

      expect(service.isConditionSuppressed(0)).toBeTrue(); // Shaken suppressed by Panicked
      expect(service.isConditionSuppressed(1)).toBeFalse(); // Panicked applies
      expect(service.isConditionSuppressed(2)).toBeFalse(); // First Dazzled applies
      expect(service.isConditionSuppressed(3)).toBeTrue(); // Duplicate Dazzled suppressed
      expect(service.isConditionSuppressed(4)).toBeFalse(); // First Energy Drained applies
      expect(service.isConditionSuppressed(5)).toBeFalse(); // Second Energy Drained applies

      // Shaken's -2 attackRollBonus is suppressed; 1x Dazzled (-1) + 2x Energy Drained (-2) = -3
      expect(applied.attackRollBonus).toBe(-3);
      // Panicked (-2) + 2x Energy Drained (-2) = -4
      expect(applied.savingThrowBonus).toBe(-4);
      expect(applied.abilityCheckBonus).toBe(-4);
      expect(applied.hp).toBe(10); // 20 - 10
      expect(applied.bab).toBe(0); // Shaken did not count for if/unless
      expect(applied.conditions.length).toBe(6); // Suppressed conditions remain on character
    });

    it('includes transitive conditions (Dying -> Unconscious -> Helpless) once without adding to saved conditions', () => {
      const char = new Character();
      char.abilityScores.dex = 16;
      char.conditions.push(
        new Feature({ id: 'Dying', name: 'Dying', active: true, adjustments: {} }),
        new Feature({ id: 'Stable', name: 'Stable', active: true, adjustments: {} })
      );
      char.feats.push(
        new Feature({
          name: 'Helpless Detector',
          active: true,
          adjustments: {
            'saves.fort': { value: 3, if: ['Unconscious', 'Helpless'] },
          },
        })
      );

      service.initializeCharacter(char);
      const applied = service.applied();

      expect(applied.abilityScores.dex).toBe(0);
      expect(applied.saves.fort).toBe(3);
      expect(service.raw().conditions.map(c => c.name)).toEqual(['Dying', 'Stable']);
      expect(applied.conditions.map(c => c.name)).toEqual(['Dying', 'Stable']);
    });
  });

  describe('adjustment modes', () => {
    const feature = (name: string, adjustments: any): Feature => new Feature({name, active: true, adjustments});
    const apply = (mutate: (char: Character) => void): Character => {
      const char = new Character();
      mutate(char);
      service.initializeCharacter(char);
      return service.applied();
    };
    const entries = (path: string) => service.adjustmentsMap[path] || [];

    it('adds when an adjustment has no mode, or the add mode', () => {
      const applied = apply(char => {
        char.feats.push(feature('Fleet', {'speed.land': 5}), feature('Haste', {'speed.land': {value: 30, mode: 'add'}}));
      });
      expect(applied.speed.land).toBe(35);
      expect(entries('speed.land').every(e => e.mode === undefined)).toBeTrue();
    });

    it('sets the base value, adjustments that add apply on top of it whether they come before or after it', () => {
      const applied = apply(char => {
        char.speed.land = 15; // the raw base is replaced, not added to
        char.feats.push(feature('Fast Movement', {'speed.land': 10}));
        char.race.features.push(feature('racial-stats', {'speed.land': {value: 30, mode: 'set'}}));
        char.conditions.push(feature('Longstrider', {'speed.land': {value: 10, type: 'enhancement'}}));
      });
      expect(applied.speed.land).toBe(50);
    });

    it('lets the last set win and marks the earlier ones overwritten', () => {
      const applied = apply(char => {
        char.race.features.push(feature('racial-stats', {size: {value: 3, mode: 'set'}}));
        char.feats.push(feature('Enlarge Person', {size: 1}));
        char.conditions.push(feature('Polymorph', {size: {value: 6, mode: 'set'}}));
      });
      expect(applied.size).toBe(7);
      const [racial, enlarge, polymorph] = entries('size');
      expect(racial.overwritten).toBeTrue();
      expect(enlarge.overwritten).toBeFalse();
      expect(polymorph.overwritten).toBeFalse();
      expect(racial.mode).toBe('set');
    });

    it('replaces values that are not numbers', () => {
      const applied = apply(char => {
        char.feats.push(feature('Tongues', {languages: ['elven']}));
        char.feats.push(feature('Curse of Babel', {languages: {value: ['gibberish'], mode: 'set'}}));
      });
      expect(applied.languages).toEqual(['gibberish']);
    });

    it('evaluates calculated set values', () => {
      const applied = apply(char => {
        char.abilityScores.wis = 16;
        char.feats.push(feature('Wise Ward', {ac: {value: '10+{mod:abilityScores.wis}', mode: 'set'}}));
        char.feats.push(feature('Shield', {ac: {value: 4, type: 'shield'}}));
      });
      expect(applied.ac).toBe(17);
    });

    it('defaults size to medium and lets racial size and other adjustments combine', () => {
      expect(apply(() => {}).size).toBe(4);
      const small = apply(char => {
        char.race.features.push(feature('racial-stats', {size: {value: 3, mode: 'set'}}));
        char.conditions.push(feature('Enlarge Person', {size: 1}));
      });
      expect(small.size).toBe(4);
    });

    it('caps a value with the lowest min and marks the other caps overwritten', () => {
      const applied = apply(char => {
        char.inventory.push({
          id: 'plate', name: 'Breastplate', equipped: true,
          features: [feature('Breastplate', {ac: {value: 6, type: 'armor'}, maxDexBonus: {value: 3, mode: 'min'}})],
        } as any);
        char.feats.push(feature('Tower Shield', {ac: {value: 4, type: 'shield'}, maxDexBonus: {value: 2, mode: 'min'}}));
      });
      expect(applied.maxDexBonus).toBe(2);
      const breastplate = entries('maxDexBonus').find(e => e.origin === 'Breastplate')!;
      const tower = entries('maxDexBonus').find(e => e.origin === 'Tower Shield')!;
      expect(breastplate.overwritten).toBeTrue();
      expect(tower.overwritten).toBeFalse();
      expect(tower.mode).toBe('min');
    });

    it('leaves the max dex bonus undefined when nothing caps it and keeps a cap of 0', () => {
      expect(apply(() => {}).maxDexBonus).toBeUndefined();
      expect(apply(char => char.feats.push(feature('Hellknight Plate', {maxDexBonus: {value: 0, mode: 'min'}}))).maxDexBonus).toBe(0);
    });

    it('marks a cap that does not lower the value overwritten', () => {
      const applied = apply(char => {
        char.feats.push(feature('Base', {'speed.land': 20}));
        char.feats.push(feature('Slow Zone', {'speed.land': {value: 30, mode: 'min'}}));
      });
      expect(applied.speed.land).toBe(20);
      expect(entries('speed.land')[1].overwritten).toBeTrue();
    });

    it('floors a value with the highest max', () => {
      const applied = apply(char => {
        char.feats.push(feature('Full Plate', {armorCheckPenalty: -6}));
        char.feats.push(feature('Armor Training', {armorCheckPenalty: {value: -3, mode: 'max'}}));
        char.feats.push(feature('Something Lighter', {armorCheckPenalty: {value: -4, mode: 'max'}}));
      });
      expect(applied.armorCheckPenalty).toBe(-3);
      const [, training, lighter] = entries('armorCheckPenalty');
      expect(training.overwritten).toBeFalse();
      expect(lighter.overwritten).toBeTrue();
    });

    it('raises the cap the mins leave, every raise adding up, and nothing without a cap', () => {
      const capped = apply(char => {
        char.feats.push(feature('Armor Training', {maxDexBonus: {value: 1, mode: 'raise'}}));
        char.feats.push(feature('Breastplate', {maxDexBonus: {value: 3, mode: 'min'}}));
        char.feats.push(feature('Second Class Training', {maxDexBonus: {value: 1, mode: 'raise'}}));
      });
      expect(capped.maxDexBonus).toBe(5);
      const free = apply(char => char.feats.push(feature('Armor Training', {maxDexBonus: {value: 1, mode: 'raise'}})));
      expect(free.maxDexBonus).toBe(new (free.constructor as any)().maxDexBonus);
    });

    it('never lets a lessened armor check penalty become a bonus', () => {
      const bare = apply(char => char.feats.push(feature('Armor Training', {armorCheckPenalty: 2})));
      expect(bare.armorCheckPenalty).toBe(0);
      const armored = apply(char => {
        char.feats.push(feature('Armor Training', {armorCheckPenalty: 2}));
        char.feats.push(feature('Full Plate', {armorCheckPenalty: -6}));
      });
      expect(armored.armorCheckPenalty).toBe(-4);
    });

    it('applies caps after every adjustment that adds, no matter the order', () => {
      const applied = apply(char => {
        char.feats.push(feature('Cap', {'speed.land': {value: 30, mode: 'min'}}));
        char.feats.push(feature('Base', {'speed.land': {value: 30, mode: 'set'}}));
        char.feats.push(feature('Fast Movement', {'speed.land': 10}));
      });
      expect(applied.speed.land).toBe(30);
    });

    it('lets a floor above a cap win', () => {
      const applied = apply(char => {
        char.feats.push(feature('Cap', {'speed.land': {value: 10, mode: 'min'}}));
        char.feats.push(feature('Floor', {'speed.land': {value: 20, mode: 'max'}}));
      });
      expect(applied.speed.land).toBe(20);
    });

    it('keeps a max dex bonus floor above the cap of the armor', () => {
      const applied = apply(char => {
        char.feats.push(feature('Full Plate', {maxDexBonus: {value: 1, mode: 'min'}}));
        char.feats.push(feature('Nimble', {maxDexBonus: {value: 3, mode: 'max'}}));
      });
      expect(applied.maxDexBonus).toBe(3);
    });

    it('lets the armor cap a max dex bonus floored below it', () => {
      const applied = apply(char => {
        char.feats.push(feature('Nimble', {maxDexBonus: {value: 2, mode: 'max'}}));
        char.feats.push(feature('Breastplate', {maxDexBonus: {value: 3, mode: 'min'}}));
      });
      expect(applied.maxDexBonus).toBe(3);
    });

    it('halves a speed after it has been set, added to and capped', () => {
      const applied = apply(char => {
        char.race.features.push(feature('racial-stats', {'speed.land': {value: 30, mode: 'set'}}));
        char.feats.push(feature('Fast Movement', {'speed.land': 20}));
        char.feats.push(feature('Cap', {'speed.land': {value: 40, mode: 'min'}}));
        char.conditions.push(feature('Entangled', {'speed.*': 'half'}));
      });
      expect(applied.speed.land).toBe(20);
    });

    it('does not count set, min or max adjustments as bonus types', () => {
      const applied = apply(char => {
        char.feats.push(feature('Mage Armor', {ac: {value: 4, type: 'armor'}}));
        char.feats.push(feature('Floor', {ac: {value: 5, type: 'armor', mode: 'max'}}));
      });
      expect(applied.ac).toBe(14);
      expect(entries('ac')[0].overwritten).toBeFalse();
    });

    const attack = (name: string, toHitBonus: number, damageBonus: number) => ({
      type: 'iterative', name, damage: '1d8', toHitAbility: 'str', toHitBonus, damageAbility: 'str',
      damageBonus, crit: 20, critMultiplier: 2, range: 0, damageType: ['S'],
    });

    it('sets a field of every attack on each attack, over its own value', () => {
      const applied = apply(char => {
        char.feats.push(feature('Longsword', {melee: attack('Longsword', 1, 0)}));
        char.feats.push(feature('Dagger', {melee: attack('Dagger', 0, 0)}));
        char.feats.push(feature('Bow', {ranged: attack('Bow', 1, 0)}));
        char.feats.push(feature('Weapon Focus', {'melee.*.toHitBonus': 1}));
        char.conditions.push(feature('Guided Strikes', {'melee.*.toHitBonus': {value: 2, mode: 'set'}}));
      });
      expect(applied.melee.map(a => a.toHitBonus)).toEqual([3, 3]);
      expect(applied.ranged.map(a => a.toHitBonus)).toEqual([1]);
      expect(Object.keys(applied.melee)).toEqual(['0', '1']);
    });

    it('caps a field of every attack on each attack', () => {
      const applied = apply(char => {
        char.feats.push(feature('Greataxe', {melee: attack('Greataxe', 0, 5)}));
        char.feats.push(feature('Club', {melee: attack('Club', 0, 1)}));
        char.feats.push(feature('Weak Grip', {'melee.*.damageBonus': {value: 2, mode: 'min'}}));
      });
      expect(applied.melee.map(a => a.damageBonus)).toEqual([2, 1]);
      expect(Object.keys(applied.melee)).toEqual(['0', '1']);
      // it lowered the greataxe, so it mattered
      expect(entries('melee.*.damageBonus')[0].overwritten).toBeFalse();
    });

    it('marks a cap of every attack overwritten when it lowers none of them', () => {
      apply(char => {
        char.feats.push(feature('Club', {melee: attack('Club', 0, 1)}));
        char.feats.push(feature('Weak Grip', {'melee.*.damageBonus': {value: 2, mode: 'min'}}));
      });
      expect(entries('melee.*.damageBonus')[0].overwritten).toBeTrue();
    });

    const wizard = () => ({
      'spells.wizard': {
        name: 'Wizard', ability: 'int', casterLevel: 5, concentration: 5,
        spells: [{perDay: {total: 4, current: 4}, spells: []}, {perDay: {total: 3, current: 2}, spells: []}],
      },
    });

    it('caps and floors the numbers of a caster', () => {
      const applied = apply(char => {
        char.classLevels.push({name: 'Wizard', level: 1, hitDice: 6, rolledHp: 0, classSkills: [], skillRanks: 2, startingWealth: 0, features: [feature('Spells', wizard())]});
        char.feats.push(feature('Dampening Field', {'spells.wizard.casterLevel': {value: 3, mode: 'min'}}));
        char.feats.push(feature('Pearl of Power', {'spells.wizard.spells.1.perDay.current': {value: 3, mode: 'max'}}));
      });
      expect(applied.spells['wizard'].casterLevel).toBe(3);
      // the cap of the caster level caps the caster level part of concentration too (derivedConcentration)
      expect(applied.spells['wizard'].concentration).toBe(3);
      expect(applied.spells['wizard'].spells[1].perDay.current).toBe(3);
      expect(applied.spells['wizard'].spells[1].perDay.total).toBe(3);
      expect(applied.spells['wizard'].spells[0].perDay.current).toBe(4);
    });

    it('sets the number of a caster that does not exist yet', () => {
      const applied = apply(char => {
        char.feats.push(feature('Focused Mind', {'spellLikeAbilities.gnome.concentration': {value: 4, mode: 'set'}}));
      });
      expect(applied.spellLikeAbilities['gnome'].concentration).toBe(4);
    });

    it('merges everything else of a caster whatever its mode', () => {
      const applied = apply(char => {
        char.feats.push(feature('Spells', wizard()));
        char.feats.push(feature('More Spells', {'spells.wizard.spells.1.perDay': {value: {total: 1, current: 1}, mode: 'set'}}));
      });
      expect(applied.spells['wizard'].spells[1].perDay.total).toBe(4);
    });

    it('resolves sets after every add, formulas and skill selectors included', () => {
      const applied = apply(char => {
        char.abilityScores.str = 14;
        char.feats.push(feature('Climbing Gear', {'skills.climb.value': {value: 2, mode: 'set'}}));
        char.feats.push(feature('Athletic', {'skills.@str.value': 1}));
        char.feats.push(feature('Strong Grip', {'skills.climb.value': '{mod:abilityScores.str}'}));
      });
      expect(applied.skills['climb'].value).toBe(5);
    });

    it('leaves a stat at its base and adds while adjustments are applied, until the finalize step', () => {
      const applied = apply(char => {
        char.feats.push(feature('Belt of Giant Strength', {'abilityScores.str': {value: 20, mode: 'set'}}));
        char.feats.push(feature('Leverage', {'skills.climb.value': '{mod:abilityScores.str}'}));
      });
      expect(applied.abilityScores.str).toBe(20);
      // the formula was worked out before the set was resolved, while str was still 10
      expect(applied.skills['climb'].value).toBe(0);
    });

    it('applies modes to skill selectors', () => {
      const applied = apply(char => {
        char.feats.push(feature('Skill Focus', {'skills.climb.value': 6}));
        char.feats.push(feature('Dampened', {'skills.@str.value': {value: 2, mode: 'min'}}));
      });
      expect(applied.skills['climb'].value).toBe(2);
      expect(applied.skills['swim'].value).toBe(0);
    });
  });

  describe('encumbrance', () => {
    const feature = (name: string, adjustments: any): Feature => new Feature({name, active: true, adjustments});
    const item = (name: string, weight: number, extra: any = {}): any => ({
      id: name, name, weight, quantity: 1, equipped: false, slot: 'slotless', features: [], ...extra,
    });
    // an armor as the item form makes it, its max dex bonus caps the dex bonus (a min adjustment), armor without
    // one does not limit it
    const armor = (name: string, weight: number, adjustments: any, speed: number[] = []): any =>
      item(name, weight, {equipped: true, slot: 'armor', speed, features: [feature(name, adjustments)]});
    const apply = (mutate: (char: Character) => void): Character => {
      const char = new Character();
      char.race.features.push(feature('racial-stats', {'speed.land': 30, size: {value: 4, mode: 'set'}}));
      mutate(char);
      service.initializeCharacter(char);
      return service.applied();
    };
    const entries = (path: string) => service.adjustmentsMap[path] || [];

    it('weighs everything carried, equipped or not, times its quantity, along with the coins', () => {
      const applied = apply(char => {
        char.inventory.push(item('Rope', 10), item('Arrows', 0.15, {quantity: 20}), item('Tent', 20, {carried: false}));
        char.wealth = {pp: 0, gp: 100, sp: 0, cp: 0};
      });
      expect(applied.carriedWeight).toBe(15);
      // (an older save's item marked not carried is at a place, Left behind)
      const tent = service.raw().inventory.find(i => i.name === 'Tent')!;
      expect(service.raw().places.find(p => p.id === tent.in)?.name).toBe('Left behind');
    });

    it('works out the carrying capacity from the strength, carrying capacity bonuses and size', () => {
      expect(apply(char => char.abilityScores.str = 14).carryingCapacity).toEqual({light: 58, medium: 116, heavy: 175});
      expect(apply(char => {
        char.abilityScores.str = 14;
        char.feats.push(feature("Bull's Strength", {'abilityScores.str': {value: 4, type: 'enhancement'}}));
        char.feats.push(feature('Muleback Cords', {carryingCapacityStrBonus: 8}));
      }).carryingCapacity).toEqual({light: 306, medium: 613, heavy: 920}); // 14 + 4 + 8 = 26
      expect(apply(char => {
        char.feats.push(feature('Enlarge Person', {size: 1}));
      }).carryingCapacity).toEqual({light: 66, medium: 132, heavy: 200});
      expect(apply(char => char.race.quadruped = true).carryingCapacity).toEqual({light: 49, medium: 99, heavy: 150});
    });

    it('carries like a medium character when nothing gave it a size', () => {
      service.initializeCharacter(new Character());
      expect(service.applied().carryingCapacity).toEqual({light: 33, medium: 66, heavy: 100});
    });

    it('is not encumbered by a light load', () => {
      const applied = apply(char => {
        char.abilityScores.dex = 18;
        char.inventory.push(item('Pack', 33));
      });
      expect(applied.load).toBe('light');
      // nothing caps the dex bonus
      expect(applied.maxDexBonus).toBeUndefined();
      expect(applied.armorCheckPenalty).toBe(0);
      expect(applied.speed.land).toBe(30);
      expect(entries('maxDexBonus').length).toBe(0);
    });

    it('caps the dex bonus, adds a check penalty and reduces the speed of a medium load', () => {
      const applied = apply(char => char.inventory.push(item('Pack', 34)));
      expect(applied.load).toBe('medium');
      expect(applied.maxDexBonus).toBe(3);
      expect(applied.armorCheckPenalty).toBe(-3);
      expect(applied.speed.land).toBe(20);
      expect(entries('speed.land').map(e => [e.origin, e.value])).toContain(['Medium Load', 'reduced']);
    });

    it('applies a heavy load and treats an overloaded character like one', () => {
      const heavy = apply(char => char.inventory.push(item('Anvil', 100)));
      expect(heavy.load).toBe('heavy');
      expect(heavy.maxDexBonus).toBe(1);
      expect(heavy.armorCheckPenalty).toBe(-6);
      const overloaded = apply(char => char.inventory.push(item('Anvil', 150)));
      expect(overloaded.load).toBe('overloaded');
      expect(overloaded.maxDexBonus).toBe(1);
      expect(overloaded.speed.land).toBe(20);
    });

    it('caps the dex bonus of a load even with armor that does not limit it', () => {
      const applied = apply(char => {
        char.inventory.push(armor('Padded Armor', 10, {ac: {value: 1, type: 'armor'}, armorCheckPenalty: 0}));
        char.inventory.push(item('Pack', 30));
      });
      expect(applied.load).toBe('medium');
      expect(applied.maxDexBonus).toBe(3);
    });

    it('uses the worse max dex bonus and check penalty of armor and load, without stacking them', () => {
      const fullPlate = apply(char => {
        char.abilityScores.str = 14;
        char.inventory.push(armor('Full Plate', 50, {ac: {value: 9, type: 'armor'}, maxDexBonus: {value: 1, mode: 'min'}, armorCheckPenalty: -6}, [20, 15]));
        char.inventory.push(item('Pack', 20));
      });
      expect(fullPlate.load).toBe('medium');
      expect(fullPlate.maxDexBonus).toBe(1);
      expect(fullPlate.armorCheckPenalty).toBe(-6);
      expect(entries('maxDexBonus').find(e => e.origin === 'Medium Load')!.overwritten).toBeTrue();
      expect(entries('armorCheckPenalty').find(e => e.origin === 'Medium Load')!.overwritten).toBeTrue();

      const chainShirt = apply(char => {
        char.abilityScores.str = 10;
        char.inventory.push(armor('Chain Shirt', 25, {ac: {value: 4, type: 'armor'}, maxDexBonus: {value: 4, mode: 'min'}, armorCheckPenalty: -2}));
        char.inventory.push(item('Pack', 20));
      });
      expect(chainShirt.load).toBe('medium');
      expect(chainShirt.maxDexBonus).toBe(3);
      expect(chainShirt.armorCheckPenalty).toBe(-3);
      expect(entries('maxDexBonus').find(e => e.origin === 'Chain Shirt')!.overwritten).toBeTrue();
      expect(entries('maxDexBonus').find(e => e.origin === 'Medium Load')!.overwritten).toBeFalse();
    });

    it('reduces the speed of a character in armor that lists lower speeds', () => {
      const applied = apply(char => {
        char.inventory.push(armor('Breastplate', 30, {ac: {value: 6, type: 'armor'}, maxDexBonus: {value: 3, mode: 'min'}, armorCheckPenalty: -4}, [20, 15]));
      });
      expect(applied.speed.land).toBe(20);
      expect(entries('speed.land').map(e => [e.origin, e.value])).toContain(['Breastplate', 'reduced']);
      expect(apply(char => char.inventory.push(armor('Chain Shirt', 25, {}, [30, 20]))).speed.land).toBe(30);
      expect(apply(char => char.inventory.push({...armor('Breastplate', 0, {}, [20, 15]), equipped: false})).speed.land).toBe(30);
    });

    it('keeps the speed of a character armor and loads do not slow down (a dwarf)', () => {
      const applied = apply(char => {
        char.abilityScores.str = 14;
        char.feats.push(feature('Slow and Steady', {speedUnslowedByArmorAndLoad: true}));
        char.inventory.push(armor('Breastplate', 30, {ac: {value: 6, type: 'armor'}}, [20, 15]));
        char.inventory.push(item('Pack', 40));
      });
      expect(applied.load).toBe('medium');
      expect(applied.speed.land).toBe(30);
      expect(entries('speed.land').some(e => e.value === 'reduced')).toBeFalse();
    });

    it('reduces speed only once for armor and load together', () => {
      const applied = apply(char => {
        char.abilityScores.str = 14;
        char.inventory.push(armor('Breastplate', 30, {ac: {value: 6, type: 'armor'}}, [20, 15]));
        char.inventory.push(item('Pack', 40));
      });
      expect(applied.load).toBe('medium');
      expect(applied.speed.land).toBe(20);
    });

    it('reduces the speed after everything else adjusted it', () => {
      const applied = apply(char => {
        char.feats.push(feature('Fast Movement', {'speed.land': 10}));
        char.inventory.push(item('Pack', 50));
      });
      expect(applied.speed.land).toBe(30); // 40 reduced
    });

    it('halves and reduces a speed in the order that leaves the character faster', () => {
      const speedOf = (base: number) => apply(char => {
        char.race.features[0].adjustments['speed.land'] = base;
        char.inventory.push(item('Pack', 50));
        char.conditions.push(feature('Exhausted', {'speed.*': 'half'}));
      }).speed.land;
      expect(speedOf(30)).toBe(10); // 30 -> 15 -> 10 and 30 -> 20 -> 10
      expect(speedOf(20)).toBe(10); // halving first: 20 -> 10 -> 10, reducing first: 20 -> 15 -> 5
      expect(speedOf(50)).toBe(20); // halving first: 50 -> 25 -> 20, reducing first: 50 -> 35 -> 15
      expect(speedOf(80)).toBe(30); // halving first: 80 -> 40 -> 30, reducing first: 80 -> 55 -> 25
      expect(speedOf(110)).toBe(40); // halving first: 110 -> 55 -> 40, reducing first: 110 -> 75 -> 35
    });

    it('works out the load from a strength and size set by adjustments', () => {
      const belt = apply(char => {
        char.feats.push(feature('Belt of Giant Strength', {'abilityScores.str': {value: 20, mode: 'set'}}));
        char.inventory.push(item('Anvil', 100));
      });
      expect(belt.carryingCapacity).toEqual({light: 133, medium: 266, heavy: 400});
      expect(belt.load).toBe('light');
      // a fine character carries like one, size 0 is not taken for a missing size
      const fine = apply(char => char.race.features[0].adjustments['size'] = {value: 0, mode: 'set'});
      expect(fine.carryingCapacity).toEqual({light: 4, medium: 8, heavy: 12});
    });

    it('keeps a max dex bonus floor above the cap of a load', () => {
      const applied = apply(char => {
        char.inventory.push(item('Anvil', 100));
        char.feats.push(feature('Nimble', {maxDexBonus: {value: 3, mode: 'max'}}));
      });
      expect(applied.load).toBe('heavy');
      expect(applied.maxDexBonus).toBe(3);
      expect(entries('maxDexBonus').find(e => e.origin === 'Nimble')!.overwritten).toBeFalse();
    });

    it('shows the caps of a load as min adjustments', () => {
      apply(char => char.inventory.push(item('Pack', 34)));
      expect(entries('maxDexBonus').find(e => e.origin === 'Medium Load')!.mode).toBe('min');
      expect(entries('armorCheckPenalty').find(e => e.origin === 'Medium Load')!.mode).toBe('min');
    });

    it('reduces a racial speed that was set', () => {
      const applied = apply(char => {
        char.race.features[0].adjustments['speed.land'] = {value: 30, mode: 'set'};
        char.inventory.push(item('Pack', 50));
      });
      expect(applied.speed.land).toBe(20);
    });

    it('does not reduce other speeds', () => {
      const applied = apply(char => {
        char.feats.push(feature('Wings', {'speed.fly': 60}));
        char.inventory.push(item('Pack', 50));
      });
      expect(applied.speed.fly).toBe(60);
    });
  });
});

// uses one feature adds to another's charges (Extra Channel to Channel Energy)
describe('ApplyCharacterService extra uses', () => {
  let service: ApplyCharacterService;
  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    const char = new Character();
    char.specialAttack = [new Feature({name: 'Channel Energy', adjustments: {}, charges: {total: 3, current: 3, per: 'day', label: 'per day'}})];
    char.feats = [new Feature({name: 'Extra Channel', adjustments: {'extraUses.channel energy': 2}})];
    service.initializeCharacter(char);
  });

  it('adds them to the total and to what is left, and spends and refills them with the raw charges', () => {
    const channel = () => service.applied().specialAttack.find(f => f.name === 'Channel Energy')!;
    expect(channel().charges).toEqual(jasmine.objectContaining({total: 5, current: 5}));
    service.useFeatureCharges(channel());
    expect(channel().charges).toEqual(jasmine.objectContaining({total: 5, current: 4}));
    service.resetFeatureCharges(channel());
    expect(channel().charges).toEqual(jasmine.objectContaining({total: 5, current: 5}));
    expect(service.raw().specialAttack[0].charges).toEqual(jasmine.objectContaining({total: 3, current: 3}));
  });
});

// mythic (Mythic Adventures): a tier, its Mythic Power pool of 3 + 2 a tier uses a day, an item's power that spends
// it (usesFrom), formulas of {mythicTier} and what holds for a mythic character alone (mythic:true)
describe('ApplyCharacterService mythic', () => {
  let service: ApplyCharacterService;
  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    const char = new Character();
    char.inventory = [Object.assign(new Item(), {name: 'Blind Helm', equipped: true, features: [new Feature({name: 'Blind Helm', adjustments: {
      specialQuality: {name: 'Blindsight', description: 'blindsight 60 feet for 1 minute', adjustments: {}, usesFrom: {feature: 'Mythic Power'}},
      'skills.perception.value': {value: '{mythicTier}', if: 'mythic:true'}} as any})]})];
    service.initializeCharacter(char);
  });

  it('gives a mythic character its pool, spent by what uses it and rested back', () => {
    const pool = () => service.applied().specialAttack.find(f => f.name === 'Mythic Power');
    const perception = () => (service.adjustmentsMap['skills.perception.value'] || []).length;
    service.applied();
    expect(pool()).toBeUndefined();
    expect(perception()).toBe(0);
    service.setMythicTier(2);
    expect(pool()!.charges).toEqual(jasmine.objectContaining({total: 7, current: 7}));
    service.applied();
    expect(perception()).toBe(1);
    service.useFeatureCharges(service.applied().specialQuality.find(f => f.name === 'Blindsight')!);
    expect(pool()!.charges!.current).toBe(6);
    service.rest({kind: 'night'});
    expect(pool()!.charges!.current).toBe(7);
    service.setMythicTier(0);
    expect(pool()).toBeUndefined();
  });
});

// what the character is, as names if and unless test: its race, creature type and subtypes, alignment and deity (an item
// that works for an evil wearer, a worshiper of Iomedae, an elf)
describe('ApplyCharacterService facts of the character', () => {
  let service: ApplyCharacterService;
  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
  });

  it('gates an adjustment by race, type, subtype, alignment and deity', () => {
    const char = new Character();
    char.race = {...char.race, name: 'Half-Orc', subtype: 'Humanoid (human, orc)'};
    char.alignment = 'LE';
    char.deity = 'Iomedae';
    char.feats = [new Feature({name: 'Gated', adjustments: {
      'skills.bluff.value': {value: 1, if: 'alignment:evil'}, 'skills.climb.value': {value: 1, if: 'alignment:good'},
      'skills.diplomacy.value': {value: 1, if: 'deity:iomedae'}, 'skills.swim.value': {value: 1, if: 'subtype:orc'},
      'skills.stealth.value': {value: 1, ifAny: ['race:elf', 'race:half-elf']}, 'skills.survival.value': {value: 1, unless: 'type:outsider'},
      'skills.heal.value': {value: 1, if: ['race:half-orc', 'alignment:le']},
    } as any})];
    service.initializeCharacter(char);
    service.applied();
    const given = (skill: string) => (service.adjustmentsMap[`skills.${skill}.value`] || []).length;
    expect(['bluff', 'climb', 'diplomacy', 'swim', 'stealth', 'survival', 'heal'].map(given)).toEqual([1, 0, 1, 1, 0, 1, 1]);
  });

  it('refuses a fact the character has no name for', () => {
    expect(formatProblems(validateFeature({name: 'X', adjustments: {ac: {value: 1, if: 'alignmnet:evil'}}} as any))).toContain('names no fact');
    expect(formatProblems(validateFeature({name: 'X', adjustments: {ac: {value: 1, if: 'alignment:wicked'}}} as any))).toContain('names no fact');
    expect(formatProblems(validateFeature({name: 'X', adjustments: {ac: {value: 1, if: 'deity:Iomedae'}}} as any))).not.toContain('names no fact');
  });
});

// a class feature that works as if its class level were higher (featureLevels): a robe's monk of 5 levels higher, smite
// damage as if 4 higher. its own formulas and its attacks' dice by level read the raised level, at most 20
describe('ApplyCharacterService feature levels', () => {
  let service: ApplyCharacterService;
  const monk = (levels: number, more: number, smite = 0) => {
    const char = new Character();
    char.abilityScores = {...char.abilityScores, wis: 10};
    char.classLevels = Array.from({length: levels}, (_, i) => new ClassLevel({name: 'monk', level: i + 1, hitDice: 8, features: i ? [] : [
      new Feature({name: 'AC Bonus', adjustments: {ac: 'floor({level.monk} / 4)'}}),
      new Feature({name: 'Unarmed Strike', adjustments: {melee: [{name: 'Unarmed Strike', damage: '1d6', damageLevel: 'monk', sizedFor: 'Medium',
        damageByLevel: {'1': '1d6', '4': '1d8', '8': '1d10', '12': '2d6', '16': '2d8', '20': '2d10'}}]} as any}),
      new Feature({name: 'Smite Evil', adjustments: {specialAttack: {name: 'Smite Evil', description: '', active: true,
        adjustments: {'melee.*.damageBonus': '{level.monk}'}}} as any}),
    ]} as any));
    char.inventory = [Object.assign(new Item(), {name: 'Robe', equipped: true, features: [new Feature({name: 'Robe', adjustments: {
      ...(more ? {'featureLevels.ac bonus': more, 'featureLevels.unarmed strike': more} : {}), ...(smite ? {'featureLevels.smite evil': smite} : {})}})]})];
    service.initializeCharacter(char);
    return service.applied();
  };
  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
  });

  it('raises the class level its own formulas and dice read, at most 20', () => {
    const ac = () => statTotal(service.applied(), resolveStat(service.applied(), 'ac')!.spec);
    const plain = monk(3, 0);
    const before = ac();
    expect(plain.melee[0].result!.damage.expression).toContain('1d6');
    const robed = monk(3, 5);
    expect(ac() - before).toBe(2);
    expect(robed.melee[0].result!.damage.expression).toContain('1d10');
    expect(monk(18, 5).melee[0].result!.damage.expression).toContain('2d10');
  });

  it('raises an entry the feature gives once', () => {
    const smite = monk(3, 0, 4).melee[0].result!.damage.expression;
    expect(smite).withContext(smite).toMatch(/\+7\b/);
  });
});

// an entry another feature gives with no id of its own (an item's daily power, as the library writes them) is found
// by its place, so the sheet spends its uses and switches it on in the raw character
describe('ApplyCharacterService entries given without an id', () => {
  let service: ApplyCharacterService;
  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    const char = new Character();
    char.inventory = [Object.assign(new Item(), {name: 'Oathbow', equipped: true, features: [new Feature({name: 'Oathbow', adjustments: {
      specialAttack: [{name: 'Sworn Enemy', description: '', adjustments: {}, charges: {total: 1, current: 1, per: 'day', label: 'uses'}},
        {name: 'Bow Stance', description: '', adjustments: {}, active: false}]} as any})]})];
    service.initializeCharacter(char);
  });

  it('spends its uses and switches it on in the raw character', () => {
    const entry = (name: string) => service.applied().specialAttack.find(f => f.name === name)!;
    service.useFeatureCharges(entry('Sworn Enemy'));
    expect(entry('Sworn Enemy').charges!.current).toBe(0);
    service.setFeatureActive(entry('Bow Stance'), true);
    expect(entry('Bow Stance').active).toBeTrue();
    const raw = (service.raw().inventory[0].features[0].adjustments as any).specialAttack;
    expect(raw[0].charges.current).toBe(0);
    expect(raw[0].id).toBeUndefined();
  });
});

// every race and class feature has a place on the sheet: its shownIn, an entry of its own, else the special qualities
describe('ApplyCharacterService shown in', () => {
  let service: ApplyCharacterService;
  const names = (list: Feature[]) => (list || []).map(f => f.name);
  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    const char = new Character();
    char.race = {name: 'Half-Orc', subtype: 'Humanoid', features: [
      new Feature({name: 'Half-Orc racial stats', adjustments: {'abilityScores.str': 2} as any}),
      new Feature({name: 'Orc Blood', description: 'counts as human and orc', adjustments: {}}),
      new Feature({name: 'Orc Ferocity', description: 'fights on below 0 hp', adjustments: {}, shownIn: 'defensiveAbilities',
        charges: {total: 1, current: 1, per: 'day', label: 'per day'}}),
      new Feature({name: 'Hidden One', adjustments: {}, shownIn: 'hidden'}),
    ]};
    char.classLevels = [new ClassLevel({name: 'Slayer', level: 1, hitDice: 10, features: [
      new Feature({name: 'Studied Target', adjustments: {specialAttack: {name: 'Studied Target', active: false, adjustments: {'melee.*.toHitBonus': 1}}} as any}),
      new Feature({name: 'Track', adjustments: {'skills.survival.value[follow tracks]': 1} as any}),
    ]})];
    service.initializeCharacter(char);
  });

  it('lists each in its section, the special qualities when it names none, once', () => {
    const applied = service.applied();
    expect(names(applied.specialQuality)).toEqual(['Half-Orc racial stats', 'Orc Blood', 'Track']);
    expect(names(applied.defensiveAbilities)).toEqual(['Orc Ferocity']);
    // an entry of its own is where it shows, once
    expect(names(applied.specialAttack)).toEqual(['Studied Target']);
    expect([...names(applied.specialQuality), ...names(applied.defensiveAbilities)]).not.toContain('Hidden One');
  });

  it('spends the uses of the feature itself from its entry on the sheet', () => {
    const ferocity = () => service.applied().defensiveAbilities.find(f => f.name === 'Orc Ferocity')!;
    service.useFeatureCharges(ferocity());
    expect(ferocity().charges).toEqual(jasmine.objectContaining({total: 1, current: 0}));
    expect(service.raw().race.features.find(f => f.name === 'Orc Ferocity')!.charges!.current).toBe(0);
  });
});

// a caster's caster level is a stat like any other: a feature adds to it by the caster's name however it is written,
// to every caster with *, and in a situation as a variant
describe('ApplyCharacterService caster level', () => {
  let service: ApplyCharacterService;
  const sorcerer = (...traits: Feature[]) => {
    const char = new Character();
    char.classLevels = [classLevelFromPreset(CLASS_PRESETS.find(p => p.name === 'Sorcerer')!, 1, true)];
    char.traits = traits;
    service.initializeCharacter(char);
    return service.applied() as any;
  };
  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
  });

  it('adds to the caster named however it is written, never making a second one', () => {
    // Magical Knack: +2 caster level in one class
    const applied = sorcerer(new Feature({name: 'Magical Knack', adjustments: {'spells.Sorcerer.casterLevel': 2} as any}));
    expect(Object.keys(applied.spells)).toEqual(['sorcerer']);
    expect(applied.spells.sorcerer.casterLevel).toBe(3);
  });

  it('adds to every caster with *, and keeps a situational bonus as a variant of the caster level', () => {
    expect(sorcerer(new Feature({name: 'Every', adjustments: {'spells.*.casterLevel': 1} as any})).spells.sorcerer.casterLevel).toBe(2);
    // Elven Magic: +2 on caster level checks to overcome spell resistance
    const applied = sorcerer(new Feature({name: 'Elven Magic', adjustments: {'spells.*.casterLevel[vs. spell resistance]': 2} as any}));
    expect(applied.spells.sorcerer.casterLevel).toBe(1);
    expect(service.adjustmentsMap['spells.sorcerer.casterLevel'].find(e => e.origin === 'Elven Magic'))
      .toEqual(jasmine.objectContaining({value: 2, variant: 'vs. spell resistance'}));
  });
});

// a craft, perform or profession specialty with ranks is the character's, shown and counted
describe('ApplyCharacterService specialties with ranks', () => {
  it('shows a profession the character put a rank in, and counts the rank as spent', () => {
    TestBed.configureTestingModule({});
    const service = TestBed.inject(ApplyCharacterService);
    service.initializeCharacter(new Character());
    service.raw().skills['profession'].subSkills = {soldier: {name: 'soldier', ranks: 1, value: 0, classSkill: false, baseAbility: 'wis'}};
    service.update();
    expect(service.applied().skills['profession'].subSkills!['soldier']).toEqual(jasmine.objectContaining({ranks: 1}));
    expect(skillRankBudget(service.applied()).spent).toBe(1);
  });
});

// the character's own special qualities and defensive abilities apply, as its feats do: an SQ the player added giving a
// spell-like ability showed nothing. a copy of a class feature kept there by an older save is shown, never counted twice
describe('ApplyCharacterService own special qualities', () => {
  let service: ApplyCharacterService;
  const sla = (name: string) => new Feature({name, description: 'a spell-like ability', adjustments: {
    [`spellLikeAbilities.${name.toLowerCase()}`]: {name, ability: 'cha', casterLevel: 0, concentration: 0,
      spells: [{perDay: {total: 0, current: 0}, spells: [{name: 'Ghost Sound', uses: {total: 1, current: 1, per: 'day', label: 'per day'}}]}]},
  } as any});
  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    const char = new Character();
    char.classLevels = [new ClassLevel({name: 'Fighter', level: 1, hitDice: 10, features: [
      new Feature({name: 'Bravery', adjustments: {'saves.will': 1} as any}),
    ]})];
    // an SQ of the player's, and an older save's copy of its class feature
    char.specialQuality = [sla('Whispers'), new Feature({name: 'Bravery', adjustments: {'saves.will': 1} as any})];
    char.defensiveAbilities = [new Feature({name: 'Thick Hide', adjustments: {ac: {value: 1, type: 'natural armor'}} as any})];
    service.initializeCharacter(char);
  });

  it('applies an SQ the player added, its spell-like ability and its uses, and a defensive ability\'s bonus', () => {
    const applied = service.applied();
    expect(applied.spellLikeAbilities['whispers'].spells[0].spells.map(s => s.name)).toEqual(['Ghost Sound']);
    expect(applied.ac).toBe(11);
    // its uses are spent on the raw SQ, and come back with a rest
    const ghost = () => service.applied().spellLikeAbilities['whispers'].spells[0].spells[0];
    service.castSpell('spellLikeAbilities', 'whispers', 0, ghost());
    expect(ghost().uses!.current).toBe(0);
    expect(service.raw().specialQuality[0].adjustments['spellLikeAbilities.whispers'].spells[0].spells[0].uses.current).toBe(0);
    service.restCaster('spellLikeAbilities', 'whispers');
    expect(ghost().uses!.current).toBe(1);
  });

  it('counts a copy of a class feature once', () => {
    const withCopy = service.applied().saves.will;
    service.update({specialQuality: [service.raw().specialQuality[0]]});
    expect(withCopy).toBe(service.applied().saves.will);
  });
});
