import {TestBed} from '@angular/core/testing';
import {Router, provideRouter} from '@angular/router';

import {ApplyCharacterService} from '../apply-character.service';
import {Feature} from '../interfaces/character.interface';
import {Character} from '../utils/character.class';
import {ClassLevel} from '../utils/classlevel.class';
import {finishCharacter} from '../ai/finished-character.spec-helper';
import {CreationBarComponent} from './creation-bar.component';

// the creation bar: every step a pill ticked when done, a pop-out with its picks, Done only once all are done
describe('CreationBarComponent', () => {
  let service: ApplyCharacterService;
  const render = () => {
    const fixture = TestBed.createComponent(CreationBarComponent);
    fixture.detectChanges();
    return fixture;
  };
  const el = (fixture: ReturnType<typeof render>): HTMLElement => fixture.nativeElement;
  const pill = (fixture: ReturnType<typeof render>, title: string) =>
    [...el(fixture).querySelectorAll<HTMLButtonElement>('.creation-step')].find(b => b.textContent!.includes(title))!;

  beforeEach(() => {
    TestBed.configureTestingModule({imports: [CreationBarComponent], providers: [provideRouter([])]});
    service = TestBed.inject(ApplyCharacterService);
    service.initializeCharacter(new Character());
    service.update({creation: {step: 'concept', decisions: {}}});
  });

  it('shows every step open and Done held until they are done', () => {
    const fixture = render();
    expect(el(fixture).querySelectorAll('.creation-step').length).toBe(9);
    expect(el(fixture).querySelectorAll('.creation-step.done').length).toBe(0);
    expect(el(fixture).querySelector<HTMLButtonElement>('.creation-bar__done')!.disabled).toBeTrue();
  });

  it('opens a step for the AI to follow, and confirms one the sheet shows nothing of', () => {
    finishCharacter(service);
    const fixture = render();
    pill(fixture, 'Traits').click();
    fixture.detectChanges();
    expect(service.raw().creation!.step).toBe('traits');
    const noTraits = [...el(fixture).querySelectorAll<HTMLButtonElement>('.creation-pop button')].find(b => b.textContent!.trim() === 'No traits')!;
    noTraits.click();
    fixture.detectChanges();
    expect(service.raw().creation!.decisions['traits']).toBe('no traits');
    expect(pill(fixture, 'Traits').classList).toContain('done');
    // the gear is the player's to call done: its pop-out offers what is bought, confirmed as it is
    expect(pill(fixture, 'Equipment').classList).not.toContain('done');
    pill(fixture, 'Equipment').click();
    fixture.detectChanges();
    const confirm = [...el(fixture).querySelectorAll<HTMLButtonElement>('.creation-pop button')].find(b => b.textContent!.trim() === 'Confirm')!;
    confirm.click();
    fixture.detectChanges();
    expect(service.raw().creation!.decisions['equipment']).toBeTruthy();
    service.update({creation: {...service.raw().creation!, decisions: {...service.raw().creation!.decisions, concept: 'a dwarf fighter'}}});
    fixture.detectChanges();
    const done = el(fixture).querySelector<HTMLButtonElement>('.creation-bar__done')!;
    expect(done.disabled).toBeFalse();
    done.click();
    expect(service.raw().creation).toBeUndefined();
  });

  it('offers a class feature\'s options as buttons, and the pick ticks its step', () => {
    finishCharacter(service);
    const bond = new Feature({name: 'Test Bond', description: 'a bond', adjustments: {}, choice: {label: 'the bond', options: [{name: 'ward'}, {name: 'shield'}]}});
    service.update({classLevels: service.raw().classLevels.map(l => new ClassLevel({...l, features: [...(l.features || []), bond]}))});
    const fixture = render();
    expect(pill(fixture, 'Class').classList).not.toContain('done');
    pill(fixture, 'Class').click();
    fixture.detectChanges();
    [...el(fixture).querySelectorAll<HTMLButtonElement>('.sub__pick button')].find(b => b.textContent!.trim() === 'ward')!.click();
    fixture.detectChanges();
    expect(service.raw().classLevels[0].choices).toEqual({'Test Bond': 'ward'});
    expect(pill(fixture, 'Class').classList).toContain('done');
  });

  it('offers every favored class bonus, the plain two with the race\'s, and marks the one taken', () => {
    finishCharacter(service);
    service.update({race: {...service.raw().race!, favoredClassOptions: [
      {id: 'fco-test', class: 'Fighter', description: 'Add +1 to CMD against trip', adjustments: {}},
      {id: 'fco-wizard', class: 'Wizard', description: 'Add one spell', adjustments: {}},
    ]}});
    const fixture = render();
    pill(fixture, 'Class').click();
    fixture.detectChanges();
    const buttons = () => [...el(fixture).querySelectorAll<HTMLButtonElement>('.sub__pick button')];
    expect(buttons().map(b => b.textContent!.trim())).toEqual(['+1 hit point', '+1 skill rank', 'Add +1 to CMD against trip']);
    expect(buttons().find(b => b.getAttribute('aria-pressed') === 'true')!.textContent!.trim()).toBe('+1 hit point');
    buttons()[1].click();
    fixture.detectChanges();
    expect(service.raw().classLevels[0].favoredClassBonus).toBe('skill');
    expect(buttons().find(b => b.getAttribute('aria-pressed') === 'true')!.textContent!.trim()).toBe('+1 skill rank');
  });

  it('shows no library tag, and opens a step\'s library panel', () => {
    finishCharacter(service);
    const fixture = render();
    pill(fixture, 'Feats').click();
    fixture.detectChanges();
    expect([...el(fixture).querySelectorAll('.pf-tag')].map(t => t.textContent!.trim())).not.toContain('library');
    [...el(fixture).querySelectorAll<HTMLButtonElement>('.creation-pop button')].find(b => b.textContent!.trim() === 'From the library')!.click();
    fixture.detectChanges();
    expect(el(fixture).querySelector('app-library-dialog')).not.toBeNull();
  });


  let finishedInit = 0;
  it('removes a trait or drawback the player took, and the step opens again', () => {
    finishCharacter(service);
    finishedInit = service.applied().init;
    service.update({traits: [new Feature({name: 'Reactionary', description: '+2 init', adjustments: {init: 2}}), new Feature({name: 'Resilient', description: '+1 fort', adjustments: {}})],
      drawbacks: [new Feature({name: 'Paranoid', description: 'a drawback', adjustments: {}})]});
    const fixture = render();
    pill(fixture, 'Traits').click();
    fixture.detectChanges();
    const removeOf = (name: string) => el(fixture).querySelector<HTMLButtonElement>(`[aria-label="Remove ${name}"]`)!;
    removeOf('Paranoid').click();
    fixture.detectChanges();
    expect(service.raw().drawbacks).toEqual([]);
    removeOf('Reactionary').click();
    fixture.detectChanges();
    expect(service.raw().traits.map(t => t.name)).toEqual(['Resilient']);
    expect(service.applied().init).toBe(finishedInit);
  });

  it('goes on to the next step, and back, from the pop-out\'s foot', () => {
    const fixture = render();
    pill(fixture, 'concept').click();
    fixture.detectChanges();
    const foot = () => [...el(fixture).querySelectorAll<HTMLButtonElement>('.creation-pop__foot button')];
    expect(foot().map(b => b.textContent!.trim())).toEqual(['Next: Ability scores →']);
    foot()[0].click();
    fixture.detectChanges();
    expect(el(fixture).querySelector('.creation-pop h3')!.textContent).toBe('Ability scores');
    expect(service.raw().creation!.step).toBe('ability-scores');
    expect(foot()[0].textContent).toContain('concept');
    foot()[0].click();
    fixture.detectChanges();
    expect(el(fixture).querySelector('.creation-pop h3')!.textContent).toContain('concept');
  });
});
