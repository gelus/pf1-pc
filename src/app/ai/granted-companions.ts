import {ApplyCharacterService} from '../apply-character.service';
import {CharacterRegistry} from '../character-registry.service';
import {CompanionKind} from '../rules/companions';
import {aKind, unlinkedCompanions} from '../rules/feature-choices';
import {linkedCompanionKinds} from './character-check';
import {startingProgress} from './creation-script';
import {ActionResult} from './play-actions';

// a companion a class feature's pick gives the character (a druid's nature bond picked as an animal companion, a
// wizard's arcane bond as a familiar): made and linked as the side bar makes one, its kind, the class whose levels it
// counts and its level offset taken from the pick, never from the AI. its own creation (its creature, skills, feats,
// tricks) is left started, and the app opens it once the master's creation is done
export const createGrantedCompanion = (
  service: ApplyCharacterService, registry: CharacterRegistry | undefined, args: {[name: string]: unknown},
): ActionResult => {
  if (!registry) return {error: 'nothing was changed: companions are made from the side bar here (its +)'};
  const raw = service.raw();
  const owed = unlinkedCompanions(raw, linkedCompanionKinds(raw));
  if (!owed.length) return {error: 'nothing was changed: no pick of the character\'s class features gives a companion it lacks (a druid\'s nature bond picked as an animal companion gives one)'};
  const kind = typeof args['kind'] === 'string' ? args['kind'].trim().toLowerCase() : '';
  const granted = kind ? owed.find(c => c.kind.toLowerCase() === kind) : owed[0];
  if (!granted) return {error: `nothing was changed: the character is owed ${owed.map(c => `${aKind(c.kind)} (${c.feature})`).join(', ')}, not ${aKind(kind)}`};
  const name = typeof args['name'] === 'string' ? args['name'].trim() : '';
  if (!name) return {error: 'nothing was changed: name is the companion\'s name, the player\'s'};
  const id = registry.createCompanion(raw.id, granted.kind as CompanionKind, name, [granted.className], granted.levelOffset);
  if (!id) return {error: 'nothing was changed: the character is not saved yet'};
  // its creation starts where its kind's script does (companion-scripts.ts), kept on it, no step of its undo history
  const companion = registry.serviceFor(id);
  companion?.sync({creation: startingProgress(companion.raw())});
  return {
    done: `${name}, ${raw.name}'s ${granted.kind} (${granted.className} ${granted.feature}, at its ${granted.className} level${granted.levelOffset ? ` ${granted.levelOffset}` : ''})`,
    next: `${name}'s own creation (its creature, skills, feats) opens once ${raw.name} is done: tell the player so`,
  };
};
