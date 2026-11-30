import {Component, HostListener, computed, inject, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ApplyCharacterService} from '../apply-character.service';
import {LibraryService} from '../library/library.service';
import {setLibraryPick} from '../library/library-choices';
import {setFeatureChoice} from '../ai/level-up';
import {ChatRequestsService} from '../ai-chat/chat-requests.service';
import {ABILITIES} from '../rules/ability-damage';
import {skillAbilityMap} from '../utils/skilllist.class';
import {CreationStepState, CreationSubstep, creationState, openCreationStep, setCreationDecision} from './creation-steps';
import {finishCreation} from './finish-creation';

// the creation's steps across the top of the sheet: each ticked once it is done (worked out from the character, see
// creation-steps.ts), its pop-out the choices made, what is owed and the picks to make. the player goes to any step,
// the AI follows the one opened; a change the AI makes elsewhere ticks its step and leaves the bar where it is. Done
// ends the creation, and only once every step is done
@Component({
  selector: 'app-creation-bar',
  imports: [FormsModule],
  templateUrl: './creation-bar.component.html',
  styleUrl: './creation-bar.component.sass',
})
export class CreationBarComponent {
  readonly character = inject(ApplyCharacterService);
  private library = inject(LibraryService);
  private chat = inject(ChatRequestsService);

  readonly state = computed(() => creationState(this.character));
  readonly open = signal<string | undefined>(undefined);
  readonly openStep = computed(() => this.state().steps.find(s => s.id === this.open()));
  readonly left = computed(() => this.state().steps.filter(s => !s.done).map(s => s.title));
  readonly message = signal('');
  readonly abilities = ABILITIES;
  readonly skills = Object.keys(skillAbilityMap);

  // what the player typed: a step's decision, a pick written in, by the step or sub-step
  drafts: {[id: string]: string} = {};

  toggle(step: CreationStepState): void {
    if (this.open() === step.id) return this.open.set(undefined);
    this.open.set(step.id);
    this.message.set('');
    openCreationStep(this.character, step.id);
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.open.set(undefined);
  }

  titleOf = (id: string): string => this.state().steps.find(s => s.id === id)?.title ?? id;
  owedCount = (step: CreationStepState): number => step.owed.length + step.substeps.filter(s => !s.done).length;

  // the options a library pick offers as buttons: its own, or the six abilities. a skill is picked from a list, the
  // rest written in
  optionsOf(sub: CreationSubstep): string[] {
    const pick = sub.pick;
    if (!pick) return [];
    if (pick.kind === 'feature') return pick.options;
    if (pick.choice.options?.length) return pick.choice.options;
    return pick.choice.kind === 'ability' ? [...this.abilities] : [];
  }
  pickedBySkill = (sub: CreationSubstep): boolean => sub.pick?.kind === 'library' && !sub.pick.choice.options?.length && sub.pick.choice.kind === 'skill';
  writtenIn = (sub: CreationSubstep): boolean => sub.pick?.kind === 'library' && !this.optionsOf(sub).length && !this.pickedBySkill(sub);

  async pick(sub: CreationSubstep, value: string | undefined): Promise<void> {
    const picked = String(value ?? '').trim();
    if (!sub.pick || !picked) return;
    const result = sub.pick.kind === 'feature'
      ? setFeatureChoice(this.character, {feature: sub.pick.feature, level: sub.pick.level, option: picked})
      : await setLibraryPick(this.character, this.library, sub.pick.featureId, sub.pick.choice.id, picked);
    this.message.set(String(result.error ?? ''));
  }

  confirm(step: CreationStepState, decision: string | undefined): void {
    const result = setCreationDecision(this.character, step.id, decision ?? '');
    this.message.set(String(result.error ?? ''));
    if (!result.error) delete this.drafts[step.id];
  }

  ask(step: CreationStepState): void {
    this.chat.ask(`Let's work on ${step.title.toLowerCase()}: what is left of it?`);
  }

  done(): void {
    const result = finishCreation(this.character);
    this.message.set(result.error ? `${result.error}: ${(result.problems || []).join('; ')}` : '');
    if (!result.error) this.open.set(undefined);
  }
}
