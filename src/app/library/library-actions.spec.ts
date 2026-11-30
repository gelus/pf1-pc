import {TestBed} from '@angular/core/testing';

import {ApplyCharacterService} from '../apply-character.service';
import {Character} from '../utils/character.class';
import {defaultLibrary} from '../ai/library-tools';
import {creationState} from '../creation/creation-steps';
import {takeClassLevel, takeFeature, takeRace} from './library-actions';
import {setLibraryPick} from './library-choices';

// the player takes library entries by hand: picks may be left for later (each a sub-step of the creation), and a feat
// whose prerequisites aren't met is warned of, never refused. the AI, through the same code, is refused both
describe('library actions', () => {
  let service: ApplyCharacterService;
  const step = (id: string) => creationState(service).steps.find(s => s.id === id)!;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    const char = new Character();
    char.abilityScores = {str: 10, dex: 14, con: 14, int: 10, wis: 16, cha: 8};
    service.initializeCharacter(JSON.parse(JSON.stringify(char)));
    service.update({creation: {step: 'race', decisions: {}}});
  });

  it('takes a race with its +2 left for later, owed under the race step', async () => {
    const result = await takeRace(service, defaultLibrary, {raceId: 'race/human'});
    expect(result.error).toBeUndefined();
    expect(service.raw().race!.name).toBe('Human');
    expect(step('race').substeps.map(s => s.done)).toEqual([false]);
  });

  it('takes a class level with its feature\'s pick and favored class bonus left for later', async () => {
    await takeRace(service, defaultLibrary, {raceId: 'race/dwarf'});
    const result = await takeClassLevel(service, defaultLibrary, {classId: 'class/druid'});
    expect(result.error).withContext(JSON.stringify(result)).toBeUndefined();
    expect(service.raw().classLevels.map(l => l.name)).toEqual(['Druid']);
    expect(service.raw().favoredClasses).toEqual(['Druid']);
    const owed = step('class').substeps.filter(s => !s.done).map(s => s.id);
    expect(owed.some(id => id.startsWith('choice:'))).withContext(owed.join(', ')).toBeTrue();
    expect(owed.some(id => id.startsWith('favored:'))).withContext(owed.join(', ')).toBeTrue();
  });

  it('refuses the AI a level until its picks are given', async () => {
    const result = await takeClassLevel(service, defaultLibrary, {classId: 'class/druid', favored: {bonus: 'hp'}}, {picksLater: false});
    expect(JSON.stringify(result)).toContain('Nature Bond');
    expect(service.raw().classLevels.length).toBe(0);
  });

  it('warns the player of a feat\'s unmet prerequisites and adds it, and refuses the AI', async () => {
    const ai = await takeFeature(service, defaultLibrary, {entryId: 'feat/power-attack'}, {refuseUnmet: true});
    expect(ai.error).toContain('prerequisites');
    expect(service.raw().feats.length).toBe(0);
    const player = await takeFeature(service, defaultLibrary, {entryId: 'feat/power-attack'});
    expect(player.done).toContain('Power Attack');
    expect(player.warnings![0]).toContain('Str 13');
    expect(service.raw().feats.map(f => f.name)).toEqual(['Power Attack']);
  });

  it('leaves a feat\'s pick for later and puts a trait in the traits', async () => {
    await takeFeature(service, defaultLibrary, {entryId: 'feat/skill-focus'});
    expect(step('feats').substeps.map(s => s.done)).toEqual([false]);
    const trait = (await defaultLibrary.search({kind: 'trait', limit: 1}))[0];
    await takeFeature(service, defaultLibrary, {entryId: trait.id});
    expect((service.raw()[trait.facts?.['category'] === 'Drawback' ? 'drawbacks' : 'traits'] || []).length).toBe(1);
  });

  it('owes a racial trait\'s terrain and spells, holds the spells to their list and level, and writes them out', async () => {
    const result = await takeRace(service, defaultLibrary, {raceId: 'race/half-orc', alternates: ['racial-trait/half-orc/fey-magic']});
    expect(result.error).withContext(JSON.stringify(result)).toBeUndefined();
    const fey = service.raw().race!.features.find(f => f.name === 'Fey Magic')!;
    expect(fey.libraryChoices!.map(c => c.id)).toEqual(['terrain', 'cantrips', 'spell']);
    const feys = () => step('race').substeps.filter(s => s.id.startsWith(`library:${fey.id}:`));
    expect(feys().map(s => s.done)).toEqual([false, false, false]);
    // an unpicked spell is no spell on the sheet
    expect(service.applied().spellLikeAbilities?.['fey magic']?.spells?.flatMap(l => l.spells) || []).toEqual([]);

    expect((await setLibraryPick(service, defaultLibrary, fey.id!, 'cantrips', 'Light, Fireball, Stabilize')).error).toContain('Fireball');
    expect((await setLibraryPick(service, defaultLibrary, fey.id!, 'cantrips', 'Light, Stabilize')).error).toContain('3 spells');
    expect((await setLibraryPick(service, defaultLibrary, fey.id!, 'cantrips', 'Light, Stabilize, Know Direction')).done).toBeDefined();
    expect((await setLibraryPick(service, defaultLibrary, fey.id!, 'spell', 'Entangle')).done).toBeDefined();
    expect((await setLibraryPick(service, defaultLibrary, fey.id!, 'terrain', 'jungle')).done).toBeDefined();
    const spells = service.applied().spellLikeAbilities['fey magic'].spells;
    expect(spells[0].spells.map(s => s.name)).toEqual(['Light', 'Stabilize', 'Know Direction']);
    expect(spells[0].spells[0].school).toBe('evocation');
    expect(spells[1].spells[0].name).toBe('Entangle');
    expect(spells[1].spells[0].uses?.total).toBe(1);
    expect(service.rawFeature({id: fey.id} as any).descriptionOnly).toContain('jungle');
    expect(feys().every(s => s.done)).toBeTrue();
  });
});
