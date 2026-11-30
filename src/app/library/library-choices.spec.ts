import {TestBed} from '@angular/core/testing';

import {ApplyCharacterService} from '../apply-character.service';
import {Character} from '../utils/character.class';
import {runAiTool} from '../ai/ai-tools';
import {defaultLibrary} from '../ai/library-tools';
import {creationState} from '../creation/creation-steps';
import {entryFeatures} from './library-entry';
import {setLibraryPick, withLibraryChoices} from './library-choices';

// a library copy keeps the choices it names with the player's picks, so the creation owes an unmade one as a step and
// a pick is made, or changed, by hand
describe('library choices', () => {
  let service: ApplyCharacterService;
  const run = (name: string, args: object) => runAiTool(name, args as {[name: string]: unknown}, {character: service}) as Promise<any>;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    const char = new Character();
    char.abilityScores = {str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8};
    service.initializeCharacter(JSON.parse(JSON.stringify(char)));
  });

  it('keeps a race\'s pick on the trait that names it, shown under the race step', async () => {
    await run('set_race', {library_id: 'race/human', choices: JSON.stringify({ability: 'str'})});
    const asking = service.raw().race.features.filter(f => f.libraryChoices?.length);
    expect(asking.length).toBe(1);
    expect(asking[0].libraryChoices![0]).toEqual(jasmine.objectContaining({id: 'ability', pick: 'str'}));
    const race = creationState(service).steps.find(s => s.id === 'race')!;
    expect(race.substeps.map(s => [s.done, s.value])).toEqual([[true, 'str']]);
  });

  it('owes a feat\'s unmade pick as a sub-step until it is made, and changes a pick from its entry', async () => {
    const entry = (await defaultLibrary.get('feat/skill-focus'))!;
    const [feat] = withLibraryChoices(entryFeatures(entry, {}).map(f => Object.assign(f, {libraryId: entry.id})), entryFeatures(entry, {}), entry.choices);
    service.update({feats: [feat]});
    const owed = () => creationState(service).steps.find(s => s.id === 'feats')!.substeps;
    expect(owed()).toEqual([jasmine.objectContaining({done: false, pick: jasmine.objectContaining({kind: 'library', featureId: feat.id})})]);
    expect(owed()[0].owed[0]).toContain('Skill Focus');

    expect((await setLibraryPick(service, defaultLibrary, feat.id!, 'skill', 'no such skill')).error).toBeDefined();
    expect((await setLibraryPick(service, defaultLibrary, feat.id!, 'skill', 'stealth')).done).toContain('stealth');
    expect(owed()[0]).toEqual(jasmine.objectContaining({done: true, value: 'stealth'}));
    expect(JSON.stringify(service.raw().feats[0])).not.toContain('{choice:');
    expect(service.raw().feats[0].id).toBe(feat.id);
    const stealth = service.applied().skills['stealth'];

    expect((await setLibraryPick(service, defaultLibrary, feat.id!, 'skill', 'perception')).done).toContain('stealth -> perception');
    expect(service.raw().feats[0].id).toBe(feat.id);
    expect(service.applied().skills['stealth'].value).toBeLessThan(stealth.value);
    expect(owed()[0].value).toBe('perception');
  });
});
