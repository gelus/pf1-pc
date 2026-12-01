import {TestBed} from '@angular/core/testing';

import {ApplyCharacterService} from '../apply-character.service';
import {Character} from '../utils/character.class';
import {runAiTool} from './ai-tools';

// the AI's tools reading and taking the app's library (public/library, as the app serves it): a race, a class level
// and an archetype taken from their entries with the player's picks, no page read and nothing written by the AI
describe('the library in the AI\'s tools', () => {
  let service: ApplyCharacterService;
  const run = (name: string, args: object) => runAiTool(name, args as {[name: string]: unknown}, {character: service}) as Promise<any>;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    const char = new Character();
    char.abilityScores = {str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8};
    service.initializeCharacter(JSON.parse(JSON.stringify(char)));
  });

  it('finds entries by name, kind and facts, and reads one with what goes with it', async () => {
    const found = await run('search_library', {kind: 'racial-trait', facts: JSON.stringify({race: 'Dwarf', replaces: 'Darkvision'})});
    expect(found.found.map((row: any) => row.name)).toContain('Minesight');
    const dwarf = await run('get_library_entry', {id: 'Dwarf', kind: 'race'});
    expect(dwarf.id).toBe('race/dwarf');
    expect(dwarf.text).toContain('Darkvision');
    expect(dwarf.alternateRacialTraits.map((t: any) => t.name)).toContain('Minesight');
    expect(dwarf.favoredClassOptions.length).toBeGreaterThan(30);
    expect((await run('get_library_entry', {id: 'class/barbarian'})).archetypes.map((a: any) => a.name)).toContain('Invulnerable Rager');
    expect((await run('search_library', {text: 'no such rule'})).note).toContain('look_up_rules');
  });

  it('answers look_up_rules from the library when it has the rule, with no page read', async () => {
    const rager = await run('look_up_rules', {name: 'Barbarian Invulnerable Rager', kind: 'archetype'});
    expect(rager.fromLibrary).toBeTrue();
    expect(rager.id).toBe('archetype/barbarian/invulnerable-rager');
    expect(rager.use).toContain('library_archetypes');
    // a rule it lacks goes to the page, which this AI can not read
    expect((await run('look_up_rules', {name: 'Fireball', kind: 'spell'})).error).toContain('can not read web pages');
  });

  it('takes a race with an alternate racial trait in place of what it replaces, and its favored class options', async () => {
    const result = await run('set_race', {library_id: 'race/dwarf', alternate_traits: 'Minesight'});
    expect(result.done).toContain('from the library');
    const race = service.raw().race;
    expect(race.libraryId).toBe('race/dwarf');
    expect(race.features.map(f => f.name)).toContain('Minesight');
    expect(race.features.map(f => f.name)).not.toContain('Darkvision');
    expect(race.features.find(f => f.name === 'Minesight')!.libraryId).toBe('racial-trait/dwarf/minesight');
    expect(service.applied().senses?.['darkvision']).toBe(90);
    expect((race.favoredClassOptions || []).length).toBeGreaterThan(30);
    // another dwarf's trait, or one of another race, is refused
    expect((await run('set_race', {library_id: 'race/dwarf', alternate_traits: 'Dual Talent'})).problems.join(' ')).toContain('no alternate racial trait of the Dwarf');
  });

  it('asks only for the picks still needed: a human\'s +2, unless a trait replaced it', async () => {
    expect((await run('set_race', {library_id: 'race/human'})).problems.join(' ')).toContain('ability: the ability score that gets the +2');
    const dual = await run('set_race', {library_id: 'race/human', alternate_traits: 'racial-trait/human/dual-talent'});
    expect(dual.problems.join(' ')).not.toContain('ability: the ability score');
    expect(dual.problems.join(' ')).toContain('talent-first');
    expect((await run('set_race', {library_id: 'race/human', choices: JSON.stringify({ability: 'str'})})).done).toContain('Human');
    expect(service.applied().abilityScores.str).toBe(18);
  });

  it('builds a class level from the library, with an archetype\'s trades made at later levels', async () => {
    await run('set_race', {library_id: 'race/half-orc', choices: JSON.stringify({ability: 'str'})});
    const first = await run('add_class_level', {library_id: 'class/barbarian', library_archetypes: 'archetype/barbarian/invulnerable-rager', favored_class_bonus: 'hp'});
    expect(first.done).withContext(JSON.stringify(first)).toContain('Barbarian 1 (Invulnerable Rager)');
    const level = service.raw().classLevels[0];
    expect(level.libraryId).toBe('class/barbarian');
    expect(level.features.map(f => f.name)).toEqual(jasmine.arrayContaining(['Fast Movement', 'Rage']));
    expect(level.archetypes?.[0].libraryId).toBe('archetype/barbarian/invulnerable-rager');
    expect(service.applied().bab).toBe(1);
    const second = await run('add_class_level', {library_id: 'barbarian', rolled_hp: 8, favored_class_bonus: 'hp'});
    expect(second.done).withContext(JSON.stringify(second)).toContain('Barbarian 2');
    const names = service.raw().classLevels[1].features.map(f => f.name);
    expect(names).toContain('Invulnerability');
    expect(names).not.toContain('Uncanny Dodge');
    // a feature the library gives, written again, is refused
    const again = await run('add_class_level', {library_id: 'class/barbarian', rolled_hp: 8, favored_class_bonus: 'hp',
      features: JSON.stringify([{name: 'Extreme Endurance', gained_at: 3, description: 'again', description_only: 'judged at the table'}])});
    expect(again.problems.join(' ')).toContain('gives it already at this level');
  });

  // the audit of a human Master of Many Styles monk: its archetype written out beside the library's monk was dropped,
  // and its favored class bonus written out though the race lists one for monks
  it('refuses an archetype written out beside a library class, with the library\'s id for it', async () => {
    const written = JSON.stringify([{name: 'Master of Many Styles', replaces: ['Flurry of Blows'], alters: []}]);
    const result = await run('add_class_level', {library_id: 'class/monk', favored_class_bonus: 'hp', archetypes: written});
    expect(result.problems.join(' ')).toContain('library_archetypes "archetype/monk/master-of-many-styles"');
    expect(service.raw().classLevels || []).toEqual([]);
    const taken = await run('add_class_level', {library_id: 'class/monk', favored_class_bonus: 'hp', library_archetypes: 'archetype/monk/master-of-many-styles'});
    expect(taken.done).withContext(JSON.stringify(taken)).toContain('Monk 1');
    expect(service.raw().classLevels[0].features.map(f => f.name)).toContain('Fuse Style');
    expect(service.raw().classLevels[0].features.map(f => f.name)).not.toContain('Flurry of Blows');
  });

  it('refuses a favored class bonus written out when the race lists its own for the class', async () => {
    await run('set_race', {library_id: 'race/human', choices: JSON.stringify({ability: 'wis'})});
    const own = service.raw().race.favoredClassOptions!.find(o => o.class === 'Monk')!;
    const written = JSON.stringify({description: 'Add +1/4 to the ki pool', adjustments: {'extraUses.ki pool': '1/4'}});
    const result = await run('add_class_level', {library_id: 'class/monk', favored_class_bonus: 'other', favored_class_option: written});
    expect(result.problems.join(' ')).toContain(`"${own.id}"`);
    const taken = await run('add_class_level', {library_id: 'class/monk', favored_class_bonus: 'other', favored_class_option: own.id});
    expect(taken.done).withContext(JSON.stringify(taken)).toContain('Monk 1');
    expect(service.raw().classLevels[0].favoredClassOption).toBe(own.id);
  });

  it('adds spells of the library at the level of the caster\'s class, their effect cast on oneself', async () => {
    service.update({abilityScores: {...service.raw().abilityScores, int: 16}});
    const level = await run('add_class_level', {library_id: 'class/wizard', favored_class_bonus: 'hp', school: 'universalist',
      feature_choices: JSON.stringify({'Arcane Bond': 'bonded object'})});
    expect(level.done).withContext(JSON.stringify(level)).toBeDefined();
    const origin = Object.keys(service.applied().spells || {})[0];
    expect(origin).withContext(JSON.stringify(service.applied().spells)).toBeDefined();
    // a cleric's spell is on no wizard list
    const refused = await run('add_spells', {library_ids: 'spell/mage-armor, spell/shield-of-faith'});
    expect(refused.problems.join(' ')).toContain('Shield of Faith is on no');
    const added = await run('add_spells', {library_ids: 'spell/mage-armor'});
    expect(added.done).withContext(JSON.stringify(added)).toBeDefined();
    expect((await run('prepare_spells', {level: 1, spells: 'Mage Armor'})).done).toBeDefined();
    const spell = service.raw().spells[origin].spells[1].spells.find(s => s.name === 'Mage Armor')!;
    expect(spell.adjustments).toEqual({ac: {value: 4, type: 'armor'}} as any);
    const before = Number(service.applied().ac);
    const cast = service.cast('spells', origin, 1, spell, {onSelf: true});
    expect(cast.success).withContext(JSON.stringify(cast)).toBeTrue();
    expect(Number(service.applied().ac)).toBe(before + 4);
  });

  it('casts what grows with caster level at the caster\'s level', async () => {
    const {atCasterLevel} = await import('../utils/object.util');
    expect(atCasterLevel({ac: {value: 'min(5, 2 + floor({casterLevel} / 6))', type: 'deflection'}}, 12))
      .toEqual({ac: {value: 'min(5, 2 + floor(12 / 6))', type: 'deflection'}});
  });

  it('takes a race\'s favored class option by its description on a library class level', async () => {
    await run('set_race', {library_id: 'race/dwarf'});
    const option = service.raw().race.favoredClassOptions!.find(o => o.class === 'Barbarian')!;
    const result = await run('add_class_level', {library_id: 'class/barbarian', favored_class_bonus: 'other', favored_class_option: option.description});
    expect(result.done).withContext(JSON.stringify(result)).toContain('Barbarian 1');
    expect(service.raw().classLevels[0].favoredClassOption).toBe(option.id);
    // the same race taken again keeps the option's id, so the level still names it
    await run('set_race', {library_id: 'race/dwarf'});
    expect(service.raw().race.favoredClassOptions!.some(o => o.id === option.id)).toBeTrue();
  });

  // items: taken as the library writes and prices them, never paid by taking them, put where they are said to go
  it('takes a magic weapon of its parts by name, its price for the player to pay, and puts things where it is told', async () => {
    const sword = await run('take_item', {library_id: 'item/weapon/longsword', enhancement: 1, abilities: 'flaming', material: 'cold iron', where: 'equipped'});
    expect(sword.done).withContext(JSON.stringify(sword)).toContain('+1 flaming cold iron longsword');
    expect(sword.pay.gp).toBeGreaterThan(8000);
    expect(service.raw().wealth.gp).toBe(0);
    expect(service.raw().inventory[0].equipped).toBeTrue();
    // a kit's contents go in its own backpack
    const kit = await run('take_item', {library_id: 'item/gear/barbarians-kit'});
    expect(kit.done).withContext(JSON.stringify(kit)).toContain('in its Backpack');
    const pack = service.raw().inventory.find(i => i.container && /backpack/i.test(i.name))!;
    expect(service.raw().inventory.filter(i => i.in === pack.id).length).toBeGreaterThan(3);
    // a place, and a potion taken to it
    expect((await run('add_place', {name: 'The Rusty Dragon'})).done).toBeDefined();
    const potion = await run('take_spell_item', {spell: 'cure light wounds', kind: 'potion', where: 'the rusty dragon'});
    expect(potion.done).withContext(JSON.stringify(potion)).toContain('to The Rusty Dragon');
    expect(potion.pay.gp).toBe(50);
    // moved on the character, then into the backpack
    expect((await run('move_item', {name: 'Potion of Cure Light Wounds', to: 'on you'})).done).toContain('on the character');
    expect((await run('move_item', {name: 'Potion of Cure Light Wounds', to: pack.name})).done).toContain(`in ${pack.name}`);
    expect((await run('move_item', {name: 'Potion of Cure Light Wounds', to: 'the moon'})).error).toContain('no container or place');
  });
});
