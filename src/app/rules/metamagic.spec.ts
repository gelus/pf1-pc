import { TestBed } from '@angular/core/testing';

import { ApplyCharacterService } from '../apply-character.service';
import { Feature, Spell } from '../interfaces/character.interface';
import { CLASS_PRESETS, classLevelFromPreset } from './class-presets';
import { Character } from '../utils/character.class';
import { ClassLevel } from '../utils/classlevel.class';
import { castSpell } from '../ai/play-actions';
import { prepareSpells } from '../ai/spells';
import { createFeature } from '../ai/builders';
import { Item } from '../utils/item.class';

// metamagic: a spell in a slot its metamagic feats raise it to, prepared there or spent from there
describe('metamagic', () => {
  let service: ApplyCharacterService;
  const fireball = {name: 'Fireball', school: 'evocation', components: ['V', 'S', 'M'], savingThrow: 'Reflex half'} as unknown as Spell;
  const missile = {name: 'Magic Missile', school: 'evocation', components: ['V', 'S'], savingThrow: 'none'} as unknown as Spell;
  const caster = (className: string, levels: number): Character => {
    const preset = CLASS_PRESETS.find(p => p.name === className)!;
    const char = Object.assign(new Character(), {name: 'Ezren', classLevels: Array.from({length: levels}, (_, i) =>
      new ClassLevel({...classLevelFromPreset(preset, i + 1, i === 0), rolledHp: 4}))});
    char.abilityScores = {...char.abilityScores, int: 20, cha: 20};
    char.feats = [
      new Feature({name: 'Empower Spell', metamagic: {levels: 2}, adjustments: {}}),
      new Feature({name: 'Heighten Spell', metamagic: {levels: 0, heightens: true}, adjustments: {}}),
    ];
    return char;
  };
  const withSpells = (char: Character, origin: string) => {
    service.initializeCharacter(char);
    service.saveSpell('spells', origin, 3, fireball);
    service.saveSpell('spells', origin, 1, missile);
  };

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
  });

  it('prepares a spell with metamagic in the slot its feats raise it to', () => {
    withSpells(caster('Wizard', 9), 'wizard');
    expect(service.prepareSpell('wizard', 4, 'Fireball', 'regular', ['Empower Spell'])).toBe('Fireball (Empower Spell) takes a level 5 slot');
    expect(service.prepareSpell('wizard', 5, 'Fireball', 'regular', ['Empower Spell'])).toBeUndefined();
    expect(service.prepareSpell('wizard', 5, 'Fireball', 'regular', ['Quicken Spell'])).toContain('no metamagic Quicken Spell');
    const prepared = service.raw().spells['wizard'].spells[5].prepared!;
    expect(prepared).toEqual([{name: 'Fireball', metamagic: ['Empower Spell'], level: 3}]);
    // a heightened spell to any level up from its own
    expect(service.prepareSpell('wizard', 4, 'Magic Missile', 'regular', ['Heighten Spell'])).toBeUndefined();
    // cast from its slot
    const cast = service.cast('spells', 'wizard', 5, fireball, {preparedIndex: 0});
    expect(cast.spent).toBeTrue();
    expect(service.raw().spells['wizard'].spells[5].prepared![0].cast).toBeTrue();
  });

  it('spends a spontaneous caster\'s slot of the raised level, as a full-round action', () => {
    withSpells(caster('Sorcerer', 10), 'sorcerer');
    const before = service.applied().spells['sorcerer'].spells[5].perDay.current;
    const cast = service.cast('spells', 'sorcerer', 3, fireball, {metamagic: ['Empower Spell']});
    expect(cast.level).toBe(5);
    expect(cast.spell).toBe('Fireball (Empower Spell)');
    expect(cast.note).toContain('full-round action');
    expect(service.applied().spells['sorcerer'].spells[5].perDay.current).toBe(before - 1);
  });

  it('is the AI\'s too: metamagic feats, preparing and casting with them', () => {
    const char = caster('Wizard', 9);
    char.feats = [];
    withSpells(char, 'wizard');
    expect((createFeature(service, {list: 'feats', name: 'Empower Spell', description: 'numeric effects x1.5, +2 levels',
      description_only: 'its effect is judged at the table', adjustments: '{}', metamagic_levels: 2, based_on: 'own knowledge'}) as any).done).toBeDefined();
    expect(service.raw().feats[0].metamagic).toEqual({levels: 2});
    expect((prepareSpells(service, {caster: 'wizard', level: 5, spells: 'Fireball', metamagic: 'Empower Spell'}) as any).preparedNow)
      .toEqual(['Fireball (Empower Spell)']);
    const cast = castSpell(service, 'Fireball', {metamagic: 'Empower Spell'}) as any;
    expect(cast.done).toBe('cast Fireball');
    expect(cast.cast.level).toBe(5);
  });

  // a metamagic rod (Core Rulebook, rods): its entry's metamagic is applied as any caster casts, without raising the
  // slot, to spells of its grade's level or lower, three times a day
  const rod = (upTo: number) => Object.assign(new Item(), {name: 'Rod of Metamagic, Empower', equipped: true, features: [new Feature({name: 'Rod', adjustments: {
    specialAttack: {name: 'Rod of Metamagic, Empower (lesser)', description: '', adjustments: {}, metamagic: {levels: 2, free: {upTo}},
      charges: {total: 3, current: 3, per: 'day', label: 'uses'}}} as any})]});
  const rodUses = () => service.applied().specialAttack.find(f => f.metamagic?.free)!.charges!.current;

  it('applies a metamagic rod as a prepared caster casts, in the spell\'s own slot, spending a use', () => {
    const char = caster('Wizard', 9);
    char.inventory = [rod(3)];
    withSpells(char, 'wizard');
    expect(service.prepareSpell('wizard', 3, 'Fireball', 'regular', ['Rod of Metamagic, Empower (lesser)'])).toContain('applied as the spell is cast');
    expect(service.prepareSpell('wizard', 3, 'Fireball')).toBeUndefined();
    expect(service.prepareSpell('wizard', 3, 'Fireball')).toBeUndefined();
    const cast = service.cast('spells', 'wizard', 3, fireball, {metamagic: ['Rod of Metamagic, Empower (lesser)']});
    expect(cast.spent).withContext(cast.reason || '').toBeTrue();
    expect(cast.level).toBe(3);
    expect(cast.spell).toBe('Fireball (Rod of Metamagic, Empower (lesser))');
    expect(rodUses()).toBe(2);
    // the AI's cast takes it too
    const aiCast = castSpell(service, 'Fireball', {metamagic: 'Rod of Metamagic, Empower (lesser)'}) as any;
    expect(aiCast.done).withContext(JSON.stringify(aiCast)).toBe('cast Fireball');
    expect(rodUses()).toBe(1);
  });

  it('holds a metamagic rod to its spell level, its uses and one a spell; a spontaneous caster still takes a full-round action', () => {
    const char = caster('Sorcerer', 10);
    char.inventory = [rod(3)];
    withSpells(char, 'sorcerer');
    const before = service.applied().spells['sorcerer'].spells[3].perDay.current;
    const cast = service.cast('spells', 'sorcerer', 3, fireball, {metamagic: ['Rod of Metamagic, Empower (lesser)', 'Empower Spell']});
    expect(cast.level).withContext(cast.reason || '').toBe(5);
    expect(cast.note).toContain('full-round action');
    const plain = service.cast('spells', 'sorcerer', 3, fireball, {metamagic: ['Rod of Metamagic, Empower (lesser)']});
    expect(plain.level).toBe(3);
    expect(service.applied().spells['sorcerer'].spells[3].perDay.current).toBe(before - 1);
    service.cast('spells', 'sorcerer', 1, missile, {metamagic: ['Rod of Metamagic, Empower (lesser)']});
    expect(rodUses()).toBe(0);
    expect(service.cast('spells', 'sorcerer', 1, missile, {metamagic: ['Rod of Metamagic, Empower (lesser)']}).reason).toContain('no uses left');
    service.useFeatureCharges(service.applied().specialAttack.find(f => f.metamagic?.free)!, -3);
    expect(service.cast('spells', 'sorcerer', 4, fireball, {metamagic: ['Rod of Metamagic, Empower (lesser)']}).reason).toContain('level 3 or lower');
  });
});
