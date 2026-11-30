import {TestBed} from '@angular/core/testing';

import {ApplyCharacterService} from '../apply-character.service';
import {Character} from '../utils/character.class';
import {creationState} from '../creation/creation-steps';
import {AbilityScoresPanelComponent} from './ability-scores-panel.component';

// the base ability scores set by hand, by a point buy or as entered, and the creation's step ticked
describe('AbilityScoresPanelComponent', () => {
  let service: ApplyCharacterService;
  const scoresStep = () => creationState(service).steps.find(s => s.id === 'ability-scores')!;

  beforeEach(() => {
    TestBed.configureTestingModule({imports: [AbilityScoresPanelComponent]});
    service = TestBed.inject(ApplyCharacterService);
    service.initializeCharacter(new Character());
    service.update({creation: {step: 'ability-scores', decisions: {concept: 'a dwarf fighter, 15 point buy'}}});
  });

  it('sets a point buy at the concept\'s points, and refuses one that costs more', () => {
    const fixture = TestBed.createComponent(AbilityScoresPanelComponent);
    fixture.detectChanges();
    const panel = fixture.componentInstance;
    expect(panel.budget()).toBe(15);
    panel.setPointBuy({scores: {str: 18, dex: 18, con: 10, int: 10, wis: 10, cha: 10}, budget: 15});
    expect(panel.message()!.kind).toBe('error');
    expect(scoresStep().done).toBeFalse();
    panel.setPointBuy({scores: {str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 8}, budget: 15});
    expect(service.raw().abilityScores['str']).toBe(16);
    expect(scoresStep().done).toBeTrue();
  });

  it('sets scores as entered, rolled or given', () => {
    const fixture = TestBed.createComponent(AbilityScoresPanelComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    [...el.querySelectorAll<HTMLButtonElement>('[role=tab]')].find(b => b.textContent!.includes('Enter scores'))!.click();
    fixture.detectChanges();
    const values = {str: 17, dex: 13, con: 15, int: 9, wis: 12, cha: 6};
    for (const [ability, value] of Object.entries(values)) fixture.componentInstance.enter(ability, value);
    [...el.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent!.trim() === 'Set scores')!.click();
    fixture.detectChanges();
    expect(service.raw().abilityScores).toEqual(jasmine.objectContaining(values));
    expect(scoresStep().done).toBeTrue();
    expect(el.querySelector('[role=status]')!.textContent).toContain('set');
  });
});
