import { TestBed } from '@angular/core/testing';

import { ApplyCharacterService } from './apply-character.service';
import { CharacterRegistry } from './character-registry.service';
import { CLASS_PRESETS, classLevelFromPreset } from './rules/class-presets';
import { Character } from './utils/character.class';
import { ls } from './utils/localstorage.util';

// several characters at once: the open sheet's and the others shown, each with its own undo history, and a master's
// companions keeping their copy of it fresh
describe('CharacterRegistry', () => {
  let registry: CharacterRegistry;
  let open: ApplyCharacterService;
  const saved: string[] = [];
  const save = (character: Character): string => {
    ls.setItem('character-' + character.id, character);
    saved.push(character.id);
    return character.id;
  };
  const druid = (): Character => {
    const char = new Character();
    char.name = 'Moss';
    const preset = CLASS_PRESETS.find(p => p.name === 'Druid')!;
    char.classLevels = [1, 2, 3].map(n => ({...classLevelFromPreset(preset, n, n === 1), rolledHp: 5}) as any);
    char.skills = {...char.skills, survival: {...char.skills['survival'], ranks: 3}};
    return char;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({});
    registry = TestBed.inject(CharacterRegistry);
    open = TestBed.inject(ApplyCharacterService);
  });
  afterEach(() => saved.splice(0).forEach(id => ls.removeItem('character-' + id)));

  it('creates a companion linked to its master, with a copy of what it reads from it', () => {
    const masterId = save(druid());
    registry.openCharacter(masterId);
    const id = registry.createCompanion(masterId, 'animal companion', 'Fang')!;
    saved.push(id);
    expect(open.raw().companions).toEqual([id]);
    const fang = registry.serviceFor(id)!;
    expect(fang.raw().name).toBe('Fang');
    expect(fang.raw().master).toEqual(jasmine.objectContaining({masterId, kind: 'animal companion'}));
    expect(fang.raw().master!.copy).toEqual(jasmine.objectContaining({name: 'Moss', level: 3, classes: {Druid: 3}, bab: 2,
      baseSaves: {fort: 3, ref: 1, will: 3}, skillRanks: {survival: 3}}));
    expect(registry.companionsOf(open.raw()).map(s => s.raw().name)).toEqual(['Fang']);
  });

  it('refreshes the companion\'s copy when the master changes, as no step of its undo history', () => {
    const masterId = save(druid());
    registry.openCharacter(masterId);
    const id = registry.createCompanion(masterId, 'familiar', 'Hoot')!;
    saved.push(id);
    const hoot = registry.serviceFor(id)!;
    open.update({skills: {...open.raw().skills, perception: {...open.raw().skills['perception'], ranks: 2}}});
    TestBed.flushEffects();
    expect(hoot.raw().master!.copy!.skillRanks['perception']).toBe(2);
    expect(hoot.history.canUndo()).toBeFalse();
  });

  it('gives the master what its familiar gives it, under the familiar\'s name, while they are linked', () => {
    const masterId = save(druid());
    registry.openCharacter(masterId);
    const id = registry.createCompanion(masterId, 'familiar', 'Whiskers', ['Druid'])!;
    saved.push(id);
    const whiskers = registry.serviceFor(id)!;
    const stealth = () => open.adjustmentsMap['skills.stealth.value'] || [];
    whiskers.update({race: {...whiskers.raw().race, name: 'Cat', features: [
      {id: 'cat-gift', name: 'Familiar: +3 Stealth', description: 'Its master gains a +3 bonus on Stealth checks.', toMaster: true,
        adjustments: {'skills.stealth.value': 3}} as any,
    ]}});
    // its own sheet leaves it out, the master's has it, as no step of its undo history
    expect((whiskers.adjustmentsMap['skills.stealth.value'] || []).some(e => e.value === 3)).toBeFalse();
    TestBed.flushEffects();
    open.update({name: 'Moss'});
    TestBed.flushEffects();
    expect(stealth().some(e => e.value === 3 && /Whiskers/.test(e.origin))).toBeTrue();
    // and its Alertness, which its rules give it, the feat's +2 on Sense Motive
    expect((open.adjustmentsMap['skills.sense motive.value'] || []).some(e => /Alertness \(Whiskers\)/.test(e.origin))).toBeTrue();
    expect((whiskers.adjustmentsMap['skills.sense motive.value'] || []).length).toBe(0);
    // unlinked, it goes
    open.update({companions: []});
    TestBed.flushEffects();
    expect(stealth().some(e => /Whiskers/.test(e.origin))).toBeFalse();
  });

  it('keeps the undo history of each character, going to a companion and back', () => {
    const masterId = save(druid());
    registry.openCharacter(masterId);
    const id = registry.createCompanion(masterId, 'animal companion', 'Fang')!;
    saved.push(id);
    open.labelled('rename', () => open.update({name: 'Moss the Green'}));
    // the companion's hit points changed from its pop-out, while the master is open
    registry.serviceFor(id)!.labelled('hurt', () => registry.serviceFor(id)!.update({damageTaken: 3}));
    registry.openCharacter(id);
    expect(open.raw().id).toBe(id);
    expect(open.history.undoLabel()).toBe('hurt');
    registry.openCharacter(masterId);
    expect(open.raw().name).toBe('Moss the Green');
    expect(open.history.undoLabel()).toBe('rename');
  });

  it('saves the open character once the service was built before any character opened', () => {
    // the character list builds the service and its first effect run meets saveOnUpdate still false: a character
    // made with the AI from the list was never saved
    TestBed.flushEffects();
    const id = save(druid());
    registry.openCharacter(id);
    open.update({name: 'Moss the Green'});
    TestBed.flushEffects();
    expect(ls.getItem('character-' + id).name).toBe('Moss the Green');
  });
});
