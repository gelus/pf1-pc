import {ApplyCharacterService} from '../apply-character.service';
import {checkCreatedCharacter} from '../ai/character-check';
import {RemainingStartingWealthPipe} from '../characterPipes/remaining-starting-wealth.pipe';
import {xpForLevel} from '../rules/experience';
import {startingLevelOf} from '../rules/starting-wealth';
import {characterLevel} from '../utils/classlevel.class';
import {Purse} from '../utils/item.class';
import {copperToPurse, purseToCopper} from '../utils/wealth.util';
import {creationState} from './creation-steps';

// the end of a character's creation, which only the player makes (the creation bar's Done): once every step is done
// (creation-steps.ts) and the app's check of the whole character passes. the AI never ends a creation, which is how one
// once ended with its name, looks and backstory never asked. one undo step
export const finishCreation = (service: ApplyCharacterService): {done?: string, error?: string, problems?: string[], warnings?: string[]} => {
  const raw = service.raw();
  if (!raw.creation) return {error: 'the character is not being created'};
  const state = creationState(service);
  const check = checkCreatedCharacter(service);
  if (!state.ready || check.errors.length) {
    return {
      error: 'the creation is not done',
      problems: [...state.steps.filter(s => !s.done).map(s => `${s.title} is not done`), ...check.errors],
    };
  }
  return service.labelled('creation done', () => {
    // the starting gold not spent goes in the purse, as the new character page does on save
    const left = purseToCopper(new RemainingStartingWealthPipe().transform(raw));
    const purse = left > 0 ? copperToPurse(purseToCopper({...new Purse(), ...(raw.wealth || {})}) + left, 'gp') : undefined;
    // a character made above 1st level has the experience of its level
    const xp = startingLevelOf(raw) > 1 ? xpForLevel(characterLevel(raw), raw.advancementTrack) : undefined;
    service.update({creation: undefined, ...(purse ? {wealth: purse} : {}),
      ...(xp !== undefined && xp > (Number(raw.experience) || 0) ? {experience: xp} : {})});
    return {
      done: `the character is created${purse ? `, the ${left / 100} gp of starting gold left put in the purse` : ''}`,
      ...(check.warnings.length ? {warnings: check.warnings} : {}),
    };
  });
};
