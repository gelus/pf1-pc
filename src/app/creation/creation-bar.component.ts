import {Component, HostListener, computed, inject, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ApplyCharacterService} from '../apply-character.service';
import {LibraryService} from '../library/library.service';
import {setLibraryPick} from '../library/library-choices';
import {setFavoredClassBonus, setFeatureChoice} from '../ai/level-up';
import {setCharacterDetails} from '../ai/creation';
import {ChatRequestsService} from '../ai-chat/chat-requests.service';
import {ChoicePickComponent} from '../library-picker/choice-pick.component';
import {LibraryDialogComponent} from '../library-picker/library-dialog.component';
import type {LibraryPanelKind} from '../library-picker/library-dialog.component';
import {AbilityScoresPanelComponent} from '../ability-scores/ability-scores-panel.component';
import {CreationChoice, CreationStepState, CreationSubstep, creationState, openCreationStep, setCreationDecision} from './creation-steps';
import {finishCreation} from './finish-creation';
import {createGrantedCompanion} from '../ai/granted-companions';
import {CharacterRegistry} from '../character-registry.service';

// the creation's steps across the top of the sheet: each ticked once it is done (worked out from the character, see
// creation-steps.ts), its pop-out the choices made, what is owed and the picks to make. the player goes to any step,
// the AI follows the one opened; a change the AI makes elsewhere ticks its step and leaves the bar where it is. Done
// ends the creation, and only once every step is done
@Component({
  selector: 'app-creation-bar',
  imports: [FormsModule, ChoicePickComponent, LibraryDialogComponent, AbilityScoresPanelComponent],
  templateUrl: './creation-bar.component.html',
  styleUrl: './creation-bar.component.sass',
})
export class CreationBarComponent {
  readonly character = inject(ApplyCharacterService);
  private library = inject(LibraryService);
  private chat = inject(ChatRequestsService);
  private registry = inject(CharacterRegistry, {optional: true}) ?? undefined;
  // the names typed for the companions a pick gives, by sub-step
  companionNames: {[sub: string]: string} = {};
  // the classes of the library, a favored class's options (loaded once)
  private readonly classNames = signal<string[]>([]);
  constructor() {
    void this.library.search({kind: 'class'}).then(rows => this.classNames.set(rows.map(row => row.name).sort()));
  }

  readonly state = computed(() => creationState(this.character));
  readonly open = signal<string | undefined>(undefined);
  readonly openStep = computed(() => this.state().steps.find(s => s.id === this.open()));
  readonly left = computed(() => this.state().steps.filter(s => !s.done).map(s => s.title));
  readonly message = signal('');

  // what the player typed: a step's decision, by the step
  drafts: {[id: string]: string} = {};

  toggle(step: CreationStepState): void {
    if (this.open() === step.id) return this.open.set(undefined);
    this.open.set(step.id);
    this.message.set('');
    // a step the player confirms starts from what the sheet has for it (the gear bought so far)
    if (step.summary && !this.drafts[step.id]) this.drafts[step.id] = step.summary;
    openCreationStep(this.character, step.id);
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.open.set(undefined);
  }

  // the steps either side of one, in the creation's order: the pop-out's Back and Next
  stepBefore = (step: CreationStepState): CreationStepState | undefined => this.state().steps[this.state().steps.findIndex(s => s.id === step.id) - 1];
  stepAfter = (step: CreationStepState): CreationStepState | undefined => this.state().steps[this.state().steps.findIndex(s => s.id === step.id) + 1];
  title = (step: CreationStepState): string => step.title;

  titleOf = (id: string): string => this.state().steps.find(s => s.id === id)?.title ?? id;
  owedCount = (step: CreationStepState): number => step.owed.length + step.substeps.filter(s => !s.done).length;

  // the options a pick offers as buttons (an ability's six and a skill's list are the pick widget's own)
  optionsOf(sub: CreationSubstep): string[] {
    const pick = sub.pick;
    if (!pick) return [];
    if (pick.kind === 'feature') return pick.options;
    if (pick.kind === 'favored') return pick.options.map(o => o.label);
    if (pick.kind === 'companion') return [];
    if (pick.kind === 'favoredClass') return this.classNames().filter(c => !pick.picked.some(p => p.toLowerCase() === c.toLowerCase()));
    return pick.choice.options || [];
  }
  kindOf = (sub: CreationSubstep): string | undefined => sub.pick?.kind === 'library' ? sub.pick.choice.kind : undefined;
  libraryChoiceOf = (sub: CreationSubstep) => sub.pick?.kind === 'library' ? sub.pick.choice : undefined;

  // the library panel a step is done with by hand
  readonly dialog = signal<LibraryPanelKind | undefined>(undefined);
  readonly panelTitle: Record<LibraryPanelKind, string> = {
    race: 'Pick a race from the library', class: 'Add a class level from the library',
    feat: 'Pick feats from the library', trait: 'Pick traits and drawbacks from the library', item: 'Take gear from the library',
  };
  panelOf = (step: string): LibraryPanelKind | undefined =>
    ({race: 'race', class: 'class', levels: 'class', feats: 'feat', traits: 'trait', equipment: 'item'} as {[step: string]: LibraryPanelKind})[step];

  // a companion a class feature's pick gives, made by hand: the same as the AI's create_companion, its creation started
  makeCompanion(sub: CreationSubstep): void {
    if (sub.pick?.kind !== 'companion') return;
    const result = createGrantedCompanion(this.character, this.registry, {kind: sub.pick.companionKind, name: this.companionNames[sub.id] ?? ''});
    this.message.set(String(result.error ?? ''));
    if (!result.error) delete this.companionNames[sub.id];
  }

  async pick(sub: CreationSubstep, value: string | undefined): Promise<void> {
    const picked = String(value ?? '').trim();
    if (!sub.pick || sub.pick.kind === 'companion' || !picked) return;
    // a favored class past the first: added to those picked, as set_character_details favored_classes sets them
    if (sub.pick.kind === 'favoredClass') {
      const result = setCharacterDetails(this.character, {favored_classes: [...sub.pick.picked, picked]});
      this.message.set(String(result.error ?? ''));
      return;
    }
    const favored = sub.pick.kind === 'favored' ? sub.pick.options.find(o => o.label === picked) : undefined;
    const result = sub.pick.kind === 'feature'
      ? setFeatureChoice(this.character, {feature: sub.pick.feature, level: sub.pick.level, option: picked})
      : sub.pick.kind === 'favored'
      ? setFavoredClassBonus(this.character, {level: sub.pick.level, favored_class_bonus: favored?.bonus, favored_class_option: favored?.option})
      : await setLibraryPick(this.character, this.library, sub.pick.featureId, sub.pick.choice.id, picked);
    this.message.set(String(result.error ?? ''));
  }

  // a feat, trait or drawback the player took, taken off again (one undo step): its sub-steps go with it
  remove(choice: CreationChoice): void {
    if (!choice.remove) return;
    const list = this.character.raw()[choice.remove.list] || [];
    const feature = list.find(f => f.id === choice.remove!.id);
    if (feature) this.character.removeFeature(list, feature);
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
