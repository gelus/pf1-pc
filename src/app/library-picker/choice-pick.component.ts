import {Component, computed, input, output} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ABILITIES} from '../rules/ability-damage';
import {FAVORED_TERRAINS} from '../rules/terrains';
import {skillAbilityMap} from '../utils/skilllist.class';
import {SpellPickComponent} from './spell-pick.component';

// one pick the player makes (a human's +2, Skill Focus's skill, a nature bond, a favored class bonus, Fey Magic's
// terrain and spells): its options as buttons, the one picked filled, a skill from the list of skills, spells from the
// library's spells of the list and level it picks from (as many as it picks), anything else written in. the creation
// bar and the library pickers share it
@Component({
  selector: 'app-choice-pick',
  imports: [FormsModule, SpellPickComponent],
  templateUrl: './choice-pick.component.html',
  styleUrl: './choice-pick.component.sass',
})
export class ChoicePickComponent {
  readonly label = input('');
  // its options, when it has a list of them
  readonly options = input<string[]>([]);
  // what kind of pick (a library choice's kind): an ability offers the six, a skill the list of skills, a terrain the
  // favored terrains, a spell the library's spells
  readonly kind = input<string | undefined>(undefined);
  // a spell pick's list, its level on it and how many are picked
  readonly list = input<string | undefined>(undefined);
  readonly level = input<number | undefined>(undefined);
  readonly count = input<number | undefined>(undefined);
  readonly value = input<string | undefined>(undefined);
  readonly picked = output<string>();

  readonly skills = Object.keys(skillAbilityMap);
  draft = '';

  readonly shown = computed(() => this.options().length ? this.options()
    : this.kind() === 'ability' ? [...ABILITIES]
    : this.kind() === 'terrain' ? [...FAVORED_TERRAINS]
    : []);
  readonly bySpell = computed(() => !this.options().length && this.kind() === 'spell');
  readonly bySkill = computed(() => !this.shown().length && this.kind() === 'skill');
  readonly writtenIn = computed(() => !this.shown().length && !this.bySkill() && !this.bySpell());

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
