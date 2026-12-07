import {Character} from '../utils/character.class';

// the tricks an animal knows (Core Rulebook, Handle Animal): kept on its link to its master (CompanionLink.tricks), by
// name. an animal learns up to 3 tricks a point of Int by Handle Animal, and its bonus tricks (an animal companion's,
// by its level: the bonusTricks stat its rules and features give) on top of those, taught at no check. tricks of other
// books (Animal Archive, Ultimate Wilderness) are taken by their names as their pages give them: the core ones below
// are the sheet's suggestions, not a limit

export const CORE_TRICKS: {name: string, description: string}[] = [
  {name: 'Attack', description: 'Attacks apparent enemies on command. Learned twice, it attacks any creature (counts as two tricks).'},
  {name: 'Come', description: 'Comes to its handler, even if it normally would not.'},
  {name: 'Defend', description: 'Defends its handler (or another it is told to), or stays to defend it, without being told.'},
  {name: 'Down', description: 'Breaks off from combat or otherwise backs down.'},
  {name: 'Fetch', description: 'Goes and gets something; told to, it fetches a specific item.'},
  {name: 'Guard', description: 'Stays in place and keeps others from approaching.'},
  {name: 'Heel', description: 'Follows its handler closely, even to places it would not go.'},
  {name: 'Perform', description: 'Performs a variety of simple tricks: sitting up, rolling over, roaring or barking.'},
  {name: 'Seek', description: 'Moves into an area and looks around for anything alive or animate.'},
  {name: 'Stay', description: 'Stays in place, waiting for its handler to return, without challenging others.'},
  {name: 'Track', description: 'Tracks the scent presented to it (it needs the scent ability).'},
  {name: 'Work', description: 'Pulls or pushes a medium or heavy load.'},
];

export const tricksOf = (raw: Character): string[] => raw.master?.tricks || [];

// what it may learn: 3 a point of Int (an Int of 1 or 2 for an animal), and its bonus tricks
export const trickCapacity = (applied: Character): number =>
  3 * Math.max(0, Number(applied.abilityScores?.int) || 0) + (Number(applied.bonusTricks) || 0);

// told, never refused: its bonus tricks not yet picked, and more tricks than its Int and bonus tricks allow
export const trickWarnings = (raw: Character, applied: Character): string[] => {
  const known = tricksOf(raw).length;
  const bonus = Number(applied.bonusTricks) || 0;
  const capacity = trickCapacity(applied);
  if (known < bonus) return [`${raw.name} has ${bonus - known} of its ${bonus} bonus tricks to pick`];
  if (known > capacity) return [`${raw.name} knows ${known} tricks, past the ${capacity} its Int and bonus tricks allow`];
  return [];
};
