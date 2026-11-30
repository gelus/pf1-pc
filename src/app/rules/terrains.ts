// the terrains of the ranger's favored terrain table (Core Rulebook), which every rule that picks a terrain picks from
// (a ranger's favored terrain, a racial trait's terrain: Fey Magic). a plane is picked as "planes (<the plane>)"
export const FAVORED_TERRAINS = [
  'cold', 'desert', 'forest', 'jungle', 'mountain', 'plains', 'planes', 'swamp', 'underground', 'urban', 'water',
] as const;

export const isTerrain = (pick: string): boolean => {
  const said = pick.trim().toLowerCase();
  return (FAVORED_TERRAINS as readonly string[]).includes(said) || /^planes? \([^)]+\)$/.test(said);
};
