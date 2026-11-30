import {TestBed} from '@angular/core/testing';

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
    TestBed.configureTestingModule({imports: [CreationBarComponent]});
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
});
