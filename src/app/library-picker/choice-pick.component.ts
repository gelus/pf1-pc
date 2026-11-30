import {Component, computed, effect, inject, input, output, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ABILITIES} from '../rules/ability-damage';
import {FAVORED_TERRAINS} from '../rules/terrains';
import {skillAbilityMap} from '../utils/skilllist.class';
import {LibraryService} from '../library/library.service';
import {LibraryIndexRow} from '../library/library-index';
import {spellPicksOf} from '../library/library-entry';

// one pick the player makes (a human's +2, Skill Focus's skill, a nature bond, a favored class bonus, Fey Magic's
// terrain and spells): its options as buttons, the one picked filled, a skill from the list of skills, spells from the
// library's spells of the list and level it picks from (as many as it picks), anything else written in. the creation
// bar and the library pickers share it
@Component({
  selector: 'app-choice-pick',
  imports: [FormsModule],
  templateUrl: './choice-pick.component.html',
  styleUrl: './choice-pick.component.sass',
})
export class ChoicePickComponent {
  private library = inject(LibraryService);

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

  // ---- spells: the library's of the list at the level, searched; picked one by one, set once there are enough ----
  readonly spellText = signal('');
  private readonly spellRows = signal<LibraryIndexRow[]>([]);
  readonly spells = computed(() => {
    const words = this.spellText().trim().toLowerCase();
    return this.spellRows().filter(r => !words || r.name.toLowerCase().includes(words));
  });
  readonly chosen = signal<string[]>([]);
  readonly needed = computed(() => this.count() ?? 1);

  constructor() {
    effect(async () => {
      if (!this.bySpell()) return;
      const list = (this.list() || '').toLowerCase();
      const level = this.level();
      const rows = await this.library.search({kind: 'spell', limit: 3000, ...(list && level !== undefined ? {facts: {levels: `${list} ${level}`}} : {})});
      // "druid 1" is in "druid 10"'s words too: held to the list's own level
      this.spellRows.set(rows.filter(r => !list || level === undefined
        || String(r.facts?.['levels'] ?? '').split(',').some(l => l.trim().toLowerCase() === `${list} ${level}`)));
    });
    effect(() => this.chosen.set(this.bySpell() ? spellPicksOf(this.value() || '') : []));
  }

  toggleSpell(name: string): void {
    const chosen = this.chosen();
    const next = chosen.includes(name) ? chosen.filter(n => n !== name) : chosen.length < this.needed() ? [...chosen, name] : chosen;
    this.chosen.set(next);
    if (next.length === this.needed()) this.picked.emit(next.join(', '));
  }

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
