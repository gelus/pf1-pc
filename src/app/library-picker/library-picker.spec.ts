import {TestBed} from '@angular/core/testing';
import {ComponentFixture} from '@angular/core/testing';

import {ApplyCharacterService} from '../apply-character.service';
import {Character} from '../utils/character.class';
import {ChoicePickComponent} from './choice-pick.component';
import {SpellPickComponent} from './spell-pick.component';
import {LibraryPickerComponent} from './library-picker.component';
import {RacePanelComponent} from './race-panel.component';
import {ClassPanelComponent} from './class-panel.component';
import {FeaturePanelComponent} from './feature-panel.component';
import {defaultLibrary} from '../ai/library-tools';
import {takeClassLevel} from '../library/library-actions';

// waits for the library's files and the panels' effects, until the page shows what is wanted
const until = async (fixture: ComponentFixture<unknown>, done: () => boolean, what: string): Promise<void> => {
  for (let i = 0; i < 200; i++) {
    fixture.detectChanges();
    await fixture.whenStable();
    if (done()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  fail(`never shown: ${what}`);
};
const buttons = (fixture: ComponentFixture<unknown>, selector = 'button'): HTMLButtonElement[] =>
  [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(selector)];
const button = (fixture: ComponentFixture<unknown>, text: string, selector = 'button') =>
  buttons(fixture, selector).find(b => b.textContent!.trim().startsWith(text));

// the library's pickers: the player finds an entry, reads it, makes its picks (or leaves them) and takes it
describe('library pickers', () => {
  let service: ApplyCharacterService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    const char = new Character();
    char.abilityScores = {str: 10, dex: 14, con: 14, int: 10, wis: 16, cha: 8};
    service.initializeCharacter(JSON.parse(JSON.stringify(char)));
    service.update({creation: {step: 'race', decisions: {}}});
  });

  it('fills the option picked, an ability picked by its name too', () => {
    const fixture = TestBed.createComponent(ChoicePickComponent);
    fixture.componentRef.setInput('kind', 'ability');
    fixture.componentRef.setInput('value', 'Strength');
    fixture.detectChanges();
    const pressed = buttons(fixture).filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent!.trim());
    expect(pressed).toEqual(['str']);
    let picked = '';
    fixture.componentInstance.picked.subscribe(v => picked = v);
    button(fixture, 'dex')!.click();
    expect(picked).toBe('dex');
  });

  it('picks spells of a list and level from a dropped list, each told on hover, and offers the terrains', async () => {
    const fixture = TestBed.createComponent(ChoicePickComponent);
    fixture.componentRef.setInput('kind', 'spell');
    fixture.componentRef.setInput('list', 'druid');
    fixture.componentRef.setInput('level', 0);
    fixture.componentRef.setInput('count', 2);
    let picked = '';
    fixture.componentInstance.picked.subscribe(v => picked = v);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const pick = fixture.debugElement.query(d => d.componentInstance instanceof SpellPickComponent).componentInstance as SpellPickComponent;
    el.querySelector<HTMLInputElement>('input[role=combobox]')!.dispatchEvent(new Event('focus'));
    const option = (name: string) => [...el.querySelectorAll<HTMLElement>('[role=option]')].find(o => o.querySelector('.spell-pick__name')?.textContent === name);
    await until(fixture, () => !!option('Light') && !!pick.describe('Light'), 'the druid 0 spells, read');
    expect(option('Fireball')).toBeUndefined();
    expect(pick.stats('Light')).toContain('evocation');
    option('Light')!.dispatchEvent(new MouseEvent('mousedown'));
    fixture.detectChanges();
    expect(picked).toBe('');
    expect(option('Light')).toBeUndefined();
    pick.text.set('stab');
    fixture.detectChanges();
    option('Stabilize')!.dispatchEvent(new MouseEvent('mousedown'));
    fixture.detectChanges();
    expect(picked).toBe('Light, Stabilize');
    expect(el.querySelectorAll('.spell-pick__chip').length).toBe(2);
    expect(el.querySelector('input[role=combobox]')).toBeNull();

    const terrain = TestBed.createComponent(ChoicePickComponent);
    terrain.componentRef.setInput('kind', 'terrain');
    terrain.detectChanges();
    expect(buttons(terrain).map(b => b.textContent!.trim())).toContain('underground');
  });

  it('finds a feat, tells its unmet prerequisites, and hides it for qualifies only', async () => {
    const fixture = TestBed.createComponent(LibraryPickerComponent);
    fixture.componentRef.setInput('kind', 'feat');
    fixture.componentInstance.text.set('power attack');
    await until(fixture, () => !!button(fixture, 'Power Attack', '.picker__row'), 'Power Attack');
    expect(button(fixture, 'Power Attack', '.picker__row')!.textContent).toContain('prerequisites');
    fixture.componentInstance.qualifiedOnly.set(true);
    fixture.detectChanges();
    expect(button(fixture, 'Power Attack', '.picker__row')).toBeUndefined();
  });

  it('takes a race with an alternate trait and its +2 picked', async () => {
    const fixture = TestBed.createComponent(RacePanelComponent);
    await until(fixture, () => !!button(fixture, 'Human', '.picker__row'), 'the races');
    button(fixture, 'Human', '.picker__row')!.click();
    await until(fixture, () => !!button(fixture, 'Take Human'), 'the human');
    button(fixture, 'wis')!.click();
    fixture.detectChanges();
    await button(fixture, 'Take Human')!.click();
    await until(fixture, () => service.raw().race?.name === 'Human', 'the race taken');
    const pick = service.raw().race!.features.flatMap(f => f.libraryChoices || [])[0];
    expect(pick.pick).toBe('wis');
  });

  it('offers only a race\'s own alternate traits', async () => {
    const fixture = TestBed.createComponent(RacePanelComponent);
    await until(fixture, () => !!button(fixture, 'Elf', '.picker__row'), 'the races');
    buttons(fixture, '.picker__row').find(b => b.querySelector('.picker__name')!.textContent!.trim() === 'Elf')!.click();
    await until(fixture, () => fixture.componentInstance.alternates().length > 0, 'the elf\'s alternates');
    expect(fixture.componentInstance.alternates().every(a => a.facts?.['race'] === 'Elf')).toBeTrue();
  });

  it('greys out the traits an alternate picked replaces, and adds it at the bottom with its text', async () => {
    const fixture = TestBed.createComponent(RacePanelComponent);
    await until(fixture, () => !!button(fixture, 'Half-Orc', '.picker__row'), 'the races');
    button(fixture, 'Half-Orc', '.picker__row')!.click();
    const panel = fixture.componentInstance;
    await until(fixture, () => !!panel.alternates().find(a => a.name === 'Fey Magic') && !!Object.keys(panel.alternateEntries()).length, 'the alternates');
    const fey = panel.alternates().find(a => a.name === 'Fey Magic')!;
    expect(panel.describe(fey)).toContain('0-level druid spells');
    panel.toggle(fey, true);
    fixture.detectChanges();
    const items = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.panel__traits li')];
    expect(items.find(li => li.textContent!.includes('Orc Ferocity'))!.classList).toContain('is-replaced');
    const last = items[items.length - 1];
    expect(last.classList).toContain('is-alternate');
    expect(last.textContent).toContain('Fey Magic');
    expect(last.textContent).toContain('0-level druid spells');
  });

  it('takes a class level with every favored class bonus offered, then its next level with the hit die', async () => {
    const fixture = TestBed.createComponent(ClassPanelComponent);
    await until(fixture, () => !!button(fixture, 'Fighter', '.picker__row'), 'the classes');
    button(fixture, 'Fighter', '.picker__row')!.click();
    await until(fixture, () => !!button(fixture, 'Take Fighter 1'), 'the fighter');
    expect(button(fixture, '+1 hit point')).toBeDefined();
    button(fixture, '+1 skill rank')!.click();
    fixture.detectChanges();
    button(fixture, 'Take Fighter 1')!.click();
    await until(fixture, () => (service.raw().classLevels || []).length === 1, 'the level taken');
    expect(service.raw().classLevels[0].favoredClassBonus).toBe('skill');
    expect(service.raw().favoredClasses).toEqual(['Fighter']);

    await until(fixture, () => !!button(fixture, 'Take Fighter 2'), 'the next level');
    expect(button(fixture, 'Take Fighter 2')!.disabled).toBeTrue();
    button(fixture, 'Take the average')!.click();
    fixture.detectChanges();
    button(fixture, 'Take Fighter 2')!.click();
    await until(fixture, () => service.raw().classLevels.length === 2, 'the 2nd level');
    expect(service.raw().classLevels[1].rolledHp).toBe(6);
  });

  it('greys out an archetype trading a feature the class has gained, at its next level', async () => {
    await takeClassLevel(service, defaultLibrary, {classId: 'class/barbarian', favored: {bonus: 'hp'}});
    const fixture = TestBed.createComponent(ClassPanelComponent);
    const panel = fixture.componentInstance;
    await until(fixture, () => !!button(fixture, 'Barbarian 2'), 'the next level');
    button(fixture, 'Barbarian 2')!.click();
    await until(fixture, () => panel.archetypes().length > 0 && !!panel.clashOf(panel.archetypes().find(a => a.id === 'archetype/barbarian/breaker')!), 'the archetypes, read');
    const breaker = panel.archetypes().find(a => a.id === 'archetype/barbarian/breaker')!;
    expect(panel.clashOf(breaker)).toContain('Fast Movement');
    expect(panel.clashOf(panel.archetypes().find(a => a.id === 'archetype/barbarian/totem-warrior')!)).toBeUndefined();
    fixture.detectChanges();
    const box = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLLabelElement>('.panel__checks label')]
      .find(l => l.textContent!.includes('Breaker'))!.querySelector('input')!;
    expect(box.disabled).toBeTrue();
  });

  it('takes a feat whose prerequisites are unmet, with a warning', async () => {
    const fixture = TestBed.createComponent(FeaturePanelComponent);
    fixture.detectChanges();
    const picker = fixture.debugElement.query(d => d.componentInstance instanceof LibraryPickerComponent).componentInstance as LibraryPickerComponent;
    picker.text.set('power attack');
    await until(fixture, () => !!button(fixture, 'Power Attack', '.picker__row'), 'Power Attack');
    button(fixture, 'Power Attack', '.picker__row')!.click();
    await until(fixture, () => !!button(fixture, 'Take Power Attack'), 'the feat');
    expect(fixture.nativeElement.textContent).toContain('Not met');
    button(fixture, 'Take Power Attack')!.click();
    await until(fixture, () => !!fixture.nativeElement.querySelector('p.warn[role=status]'), 'the feat taken');
    expect(service.raw().feats.map(f => f.name)).toEqual(['Power Attack']);
    expect(fixture.nativeElement.querySelector('p.warn[role=status]').textContent).toContain('prerequisites');
  });
});
