import {TestBed} from '@angular/core/testing';

import {ApplyCharacterService} from '../apply-character.service';
import {Feature} from '../interfaces/character.interface';
import {Character} from '../utils/character.class';
import {ClassLevel} from '../utils/classlevel.class';
import {finishCharacter} from '../ai/finished-character.spec-helper';
import {creationState} from './creation-steps';

// where a creation stands, from the character alone: an AI once skipped around and ended a creation that was not done
describe('creation steps', () => {
  let service: ApplyCharacterService;
  const step = (id: string) => creationState(service).steps.find(s => s.id === id)!;
  const bond = (): Feature => new Feature({name: 'Test Bond', description: 'a bond', adjustments: {}, choice: {label: 'the bond', options: [
    {name: 'ward', adjustments: {ac: {value: 2, type: 'deflection'}}},
    {name: 'shield', adjustments: {ac: {value: 1, type: 'shield'}}},
  ]}});

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    service.initializeCharacter(new Character());
  });

  it('starts with every step open, none locked, telling what each waits for', () => {
    const state = creationState(service);
    expect(state.ready).toBeFalse();
    expect(state.steps.map(s => s.id)).toEqual(['concept', 'ability-scores', 'race', 'class', 'skills', 'feats', 'traits', 'equipment', 'details']);
    expect(state.steps.every(s => !s.done)).toBeTrue();
    expect(step('skills').waitsFor).toEqual(['ability-scores', 'race', 'class']);
    expect(step('race').owed).toContain('the race is not set');
  });

  it('is ready once every step is done, a step the sheet shows nothing of done when the player confirmed it', () => {
    finishCharacter(service);
    const state = creationState(service);
    // the gear is the player's to call done: what is bought is its summary, offered to confirm
    expect(state.steps.filter(s => !s.done).map(s => s.id)).toEqual(['concept', 'traits', 'equipment']);
    expect(step('equipment').confirmable).toBeTrue();
    expect(step('equipment').summary).toBeTruthy();
    expect(step('race').choices[0]).toEqual({label: 'Race', value: 'Dwarf'});
    expect(step('feats').waitsFor).toEqual([]);
    service.update({creation: {step: 'details', decisions: {concept: 'a dwarf fighter', traits: 'the table uses none', equipment: 'the kit'}}});
    expect(step('traits').confirmed).toBeTrue();
    expect(creationState(service).ready).toBeTrue();
  });

  it('makes a class feature\'s pick a sub-step that holds its step open, and its error is not told twice', () => {
    finishCharacter(service);
    const levels = service.raw().classLevels.map(l => new ClassLevel({...l, features: [...(l.features || []), bond()]}));
    service.update({classLevels: levels, creation: {step: 'details', decisions: {concept: 'x', traits: 'none', equipment: 'the kit'}}});
    const owed = step('class');
    expect(owed.done).toBeFalse();
    expect(owed.owed).toEqual([]);
    const sub = owed.substeps.find(s => s.title.startsWith('Test Bond'))!;
    expect(sub.done).toBeFalse();
    expect(sub.owed[0]).toContain('ward or shield');
    expect(creationState(service).ready).toBeFalse();

    service.update({classLevels: levels.map(l => new ClassLevel({...l, choices: {'Test Bond': 'Ward'}}))});
    const picked = step('class').substeps.find(s => s.title.startsWith('Test Bond'))!;
    expect(picked).toEqual(jasmine.objectContaining({done: true, value: 'ward', owed: []}));
    expect(step('class').substeps.find(s => s.id.startsWith('favored:'))?.value).toBe('+1 hit point');
    expect(creationState(service).ready).toBeTrue();
  });

  it('counts the class options a feature owes as a sub-step', () => {
    finishCharacter(service);
    const levels = service.raw().classLevels.map(l => new ClassLevel({...l, features: [...(l.features || []),
      new Feature({name: 'Talents', description: 'talents', adjustments: {'classOptions.test talent': 1} as Feature['adjustments']})]}));
    service.update({classLevels: levels, creation: {step: 'details', decisions: {concept: 'x', traits: 'none', equipment: 'the kit'}}});
    const sub = step('class').substeps.find(s => s.id === 'options:test talent')!;
    expect(sub).toEqual(jasmine.objectContaining({done: false, value: '0 of 1'}));
    expect(step('class').owed).toEqual([]);
    service.update({feats: [...service.raw().feats, new Feature({name: 'A Talent', description: 'a talent', adjustments: {}, optionOf: 'test talent'})]});
    expect(step('class').substeps.find(s => s.id === 'options:test talent')!.done).toBeTrue();
  });
});
