import {TestBed} from '@angular/core/testing';

import {ApplyCharacterService} from '../apply-character.service';
import {CharacterRegistry} from '../character-registry.service';
import {Feature} from '../interfaces/character.interface';
import {Character} from '../utils/character.class';
import {ClassLevel} from '../utils/classlevel.class';
import {ls} from '../utils/localstorage.util';
import {runAiTool} from './ai-tools';
import {checkCreationStep} from './character-check';
import {creatureMissing} from './companion-scripts';
import {CREATION_STEPS} from './creation-script';

// the companion a class feature's pick gives (a druid's nature bond picked as an animal companion): made in the master's
// creation, linked, its creation started. the audit of a druid whose creation ended with no companion, and whose wolf,
// made from the side bar, was given a druid level and finished its creature with all 10s and no bite
describe('companions a class feature gives', () => {
  let registry: CharacterRegistry;
  let open: ApplyCharacterService;
  const saved: string[] = [];
  const run = (name: string, args: object, character = open) =>
    runAiTool(name, args as {[name: string]: unknown}, {character, registry}) as Promise<any>;
  const bond = (answer?: string) => new ClassLevel({name: 'Druid', level: 1, hitDice: 8, ...(answer ? {choices: {'Nature Bond': answer}} : {}),
    features: [new Feature({name: 'Nature Bond', description: '', adjustments: {}, choice: {label: 'the bond', options: [
      {name: 'domain', spellcasting: {domainSlots: true}},
      {name: 'animal companion', companion: {kind: 'animal companion', levelOffset: 0}},
    ]}})]});
  const master = (answer?: string): string => {
    const char = new Character();
    char.name = 'Fenna';
    char.classLevels = [bond(answer)];
    ls.setItem('character-' + char.id, char);
    saved.push(char.id);
    registry.openCharacter(char.id);
    return char.id;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({});
    registry = TestBed.inject(CharacterRegistry);
    open = TestBed.inject(ApplyCharacterService);
  });
  afterEach(() => saved.splice(0).forEach(id => ls.removeItem('character-' + id)));

  it('makes the companion the pick gives, linked, with its class and its creation started', async () => {
    const id = master('animal companion');
    expect(checkCreationStep(open, 'companions').errors.join(' ')).toContain('Nature Bond gives an animal companion of its own');
    expect((await run('create_companion', {name: ''})).error).toContain('the player\'s');
    const made = await run('create_companion', {name: 'Ash'});
    expect(made.done).withContext(JSON.stringify(made)).toContain('Ash, Fenna\'s animal companion');
    const companionId = open.raw().companions![0];
    saved.push(companionId);
    const ash = registry.serviceFor(companionId)!.raw();
    expect(ash.master).toEqual(jasmine.objectContaining({masterId: id, kind: 'animal companion', classes: ['Druid']}));
    expect(ash.creation?.script).toBe('animal companion');
    expect(checkCreationStep(open, 'companions').errors).toEqual([]);
    // one is owed, one is made
    expect((await run('create_companion', {name: 'Bramble'})).error).toContain('gives a companion it lacks');
  });

  it('is no step of a creation whose picks give no companion', async () => {
    master('domain');
    const step = CREATION_STEPS.find(s => s.id === 'companions')!;
    expect(step.skip!(open)).toBeTrue();
    expect((await run('create_companion', {name: 'Ash'})).error).toContain('gives a companion it lacks');
  });

  it('gives a companion that advances with its master no class level', async () => {
    master('animal companion');
    await run('create_companion', {name: 'Ash'});
    const ash = registry.serviceFor(open.raw().companions![0])!;
    saved.push(ash.raw().id);
    const level = await run('add_class_level', {class_name: 'Druid', favored_class_bonus: 'hp'}, ash);
    expect(level.error).toContain('an animal companion has no class levels');
    expect(ash.raw().classLevels || []).toEqual([]);
  });

  it('holds a companion\'s creature to its scores and natural attacks', () => {
    const wolf = (features: object[], scores = {str: 13, dex: 15, con: 15, int: 2, wis: 12, cha: 6}) =>
      ({race: {name: 'Wolf', features} as any, abilityScores: scores});
    expect(creatureMissing(wolf([]))).toContain('its creature (set_race)');
    expect(creatureMissing(wolf([{name: 'Scent', adjustments: {}}], {str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10})))
      .toContain('its ability scores');
    expect(creatureMissing(wolf([{name: 'Scent', adjustments: {}}]))).toContain('its natural attacks');
    expect(creatureMissing(wolf([{name: 'Wolf', adjustments: {melee: [{name: 'Bite', damage: '1d6'}]}}]))).toBeUndefined();
    expect(creatureMissing(wolf([{name: 'Toad', description: 'It has no attacks.', adjustments: {}}]))).toBeUndefined();
  });
});
