import {Component, computed, input, output} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ABILITIES} from '../rules/ability-damage';
import {skillAbilityMap} from '../utils/skilllist.class';

// one pick the player makes (a human's +2, Skill Focus's skill, a nature bond, a favored class bonus): its options as
// buttons, the one picked filled, a skill from the list of skills, anything else written in. the creation bar and the
// library pickers share it
@Component({
  selector: 'app-choice-pick',
  imports: [FormsModule],
  template: `
    <div class="choice-pick" role="group" [attr.aria-label]="label()">
      @for (option of shown(); track option) {
        <button type="button" class="pf-btn pf-btn--secondary pf-btn--sm" [attr.aria-pressed]="isPicked(value(), option)"
                (click)="picked.emit(option)">{{option}}</button>
      }
      @if (bySkill()) {
        <select class="pf-select" [attr.aria-label]="label()" (change)="emit($any($event.target).value)">
          <option value="">pick a skill…</option>
          @for (skill of skills; track skill) { <option [value]="skill" [selected]="value() === skill">{{skill}}</option> }
        </select>
      }
      @if (writtenIn()) {
        <input class="pf-input" type="text" [attr.aria-label]="label()" [(ngModel)]="draft" (keydown.enter)="emit(draft)"/>
        <button type="button" class="pf-btn pf-btn--secondary pf-btn--sm" (click)="emit(draft)">Set</button>
      }
    </div>`,
  styleUrl: './choice-pick.component.sass',
})
export class ChoicePickComponent {
  readonly label = input('');
  // its options, when it has a list of them
  readonly options = input<string[]>([]);
  // what kind of pick (a library choice's kind): an ability offers the six, a skill the list of skills
  readonly kind = input<string | undefined>(undefined);
  readonly value = input<string | undefined>(undefined);
  readonly picked = output<string>();

  readonly skills = Object.keys(skillAbilityMap);
  draft = '';

  readonly shown = computed(() => this.options().length ? this.options() : this.kind() === 'ability' ? [...ABILITIES] : []);
  readonly bySkill = computed(() => !this.shown().length && this.kind() === 'skill');
  readonly writtenIn = computed(() => !this.shown().length && !this.bySkill());

  emit(value: string | undefined): void {
    const picked = String(value ?? '').trim();
    if (picked) this.picked.emit(picked);
  }

  // the option the pick holds: an ability picked by its name ("Strength") is its option (str), a favored class bonus
  // with its own picks ("Energy resistance: fire") the option it starts with
  isPicked(value: string | undefined, option: string): boolean {
    const held = (value || '').trim().toLowerCase();
    const wanted = option.toLowerCase();
    if (!held) return false;
    if (held === wanted || held.startsWith(`${wanted}: `)) return true;
    return (ABILITIES as readonly string[]).includes(wanted) && /^[a-z]+$/.test(held) && held.slice(0, 3) === wanted;
  }
}
