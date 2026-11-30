import {TestBed} from '@angular/core/testing';

import {ApplyCharacterService} from '../apply-character.service';
import {Feature} from '../interfaces/character.interface';
import {Character} from '../utils/character.class';
import {ClassLevel} from '../utils/classlevel.class';
import {runAiTool} from '../ai/ai-tools';
import {checkCreationStep} from '../ai/character-check';
import {classOptionCounts} from './class-options';

// class options picked from a list (rage powers, rogue talents): owed by the class's features, counted against the
// features taken of their kind, as bonus feats are against the feats taken
describe('class options', () => {
  let service: ApplyCharacterService;
  const run = (name: string, args: object) => runAiTool(name, args as {[name: string]: unknown}, {character: service}) as Promise<any>;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    const char = new Character();
    char.classLevels = [new ClassLevel({name: 'Barbarian', level: 1, hitDice: 12, features: [
      new Feature({name: 'Rage Powers', description: 'a rage power at 2nd level and every two levels after', adjustments: {'classOptions.Rage Powers': 2}}),
    ]})];
    service.initializeCharacter(JSON.parse(JSON.stringify(char)));
  });

  it('owes the options its features give until each is taken, kinds matched however they are written', async () => {
    expect(classOptionCounts(service.applied())).toEqual([{kind: 'Rage Powers', owed: 2, taken: 0}]);
    expect(checkCreationStep(service, 'class').errors.join(' ')).toContain('2 of 2 picks of rage power are not taken');
    const taken = await run('create_feature', {list: 'specialAttack', name: 'Animal Fury', description: 'a bite attack while raging',
      based_on: 'own knowledge', option_of: 'Rage Power', description_only: 'no path: the bite is made while raging, at the table'});
    expect(taken.done).withContext(JSON.stringify(taken)).toBeDefined();
    expect(service.raw().specialAttack!.find(f => f.name === 'Animal Fury')!.optionOf).toBe('rage power');
    expect(classOptionCounts(service.applied())[0].taken).toBe(1);
  });
});
