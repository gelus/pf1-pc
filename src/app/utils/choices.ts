// data with the player's picks filled in (a library entry's, a favored class option's): every {choice:<id>} becomes
// the pick, in a path (lower case, as the paths are: "abilityScores.{choice:ability}" with con is "abilityScores.con") and in any text or formula (Skill
// Focus's name and its "+6 at 10 ranks" formula name the skill). a skill of a family picked as the rules write it,
// "Knowledge (nature)", is its path in a path ("skills.{choice:skill}.classSkill" is
// "skills.knowledge.subSkills.nature.classSkill"). a copy, the data is never changed
export const inPath = (pick: string): string => {
  const lower = pick.trim().toLowerCase();
  const family = /^([a-z ]+?)\s*\(([^)]+)\)$/.exec(lower);
  return family ? `${family[1]}.subSkills.${family[2].trim()}` : lower;
};
export const withChoices = <T>(data: T, picks: {[choice: string]: string} = {}): T => {
  // (in a path a pick is a part of it, a skill of a family its subSkills, but inside a variant's [situation] it is the
  // pick as written: a bane's "[humanoids (human)]" was "[humanoids.subSkills.human]")
  const fill = (text: string, lower: boolean): string => text.replace(/\{choice:([^}]+)\}/g, (whole, id, at: number) => {
    if (picks[id] === undefined) return whole;
    const inSituation = text.slice(0, at).lastIndexOf('[') > text.slice(0, at).lastIndexOf(']');
    return lower ? (inSituation ? String(picks[id]).trim().toLowerCase() : inPath(String(picks[id]))) : String(picks[id]).trim();
  });
  const copy = (value: unknown, path = false): unknown => {
    // a value that is a pick alone, picked as a number, is that number (a cloak of resistance's grade: +2 on saves)
    const alone = typeof value === 'string' ? /^\{choice:([^}]+)\}$/.exec(value) : null;
    if (alone && picks[alone[1]] !== undefined && /^[+-]?\d+(\.\d+)?$/.test(String(picks[alone[1]]).trim())) return Number(String(picks[alone[1]]).trim());
    if (typeof value === 'string') return fill(value, path);
    // a list's item named by a choice alone ({"name": "{choice:cantrips}", "uses": ...}) is one item for each of the
    // choice's picks, comma separated: the spell-like abilities of spells picked (Fey Magic's three 0-level spells)
    if (Array.isArray(value)) return value.flatMap(item => {
      const named = item && typeof item === 'object' && !Array.isArray(item) ? /^\{choice:([^}]+)\}$/.exec(String((item as {name?: unknown}).name ?? '')) : null;
      if (!named || picks[named[1]] === undefined) return [copy(item)];
      return String(picks[named[1]]).split(',').map(one => one.trim()).filter(Boolean).map(one => ({...(copy(item) as object), name: one}));
    });
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, inner]) =>
      (key === 'adjustments' || key === 'grows') && inner && typeof inner === 'object' && !Array.isArray(inner)
        ? [key, Object.fromEntries(Object.entries(inner).flatMap(([adjusted, given]) => {
          // an adjustment that is a whole choice gives the adjustments of the option picked ("either a +1 on
          // Fortitude saves or a +2 against mind-affecting effects": {"{choice:benefit}": {"fort": {...}, "mind": {...}}});
          // unpicked it stays, and is no path
          const whole = /^\{choice:([^}]+)\}$/.exec(adjusted);
          if (whole && given && typeof given === 'object' && !Array.isArray(given) && picks[whole[1]] !== undefined) {
            // (an option's key matched however it is capitalised: "Agility" is the pick "agility")
            const wanted = String(picks[whole[1]]).trim().toLowerCase();
            const set = Object.entries(given as {[option: string]: unknown}).find(([option]) => option.trim().toLowerCase() === wanted)?.[1];
            return set && typeof set === 'object' ? Object.entries(set as object).map(([p, v]) => [fill(p, true), copy(v, /\{[a-z]+\./.test(String(v)))]) : [];
          }
          return [[fill(adjusted, true), copy(given, /\{[a-z]+\./.test(String(given)))]];
        }))]
        : [key, copy(inner)]));
  };
  return copy(data) as T;
};

// the choices of a rule a set of picks leaves unpicked, or picked out of its options
export const missingPicks = (choices: {id: string; label: string; options?: string[]}[] = [], picks: {[choice: string]: string} = {}): string[] =>
  choices.flatMap(choice => {
    const pick = String(picks[choice.id] ?? '').trim();
    if (!pick) return [`${choice.id}: ${choice.label}${choice.options?.length ? ` (${choice.options.join(', ')})` : ''}`];
    return choice.options?.length && !choice.options.some(option => option.toLowerCase() === pick.toLowerCase())
      ? [`${choice.id}: ${pick} is not one of ${choice.options.join(', ')}`] : [];
  });
