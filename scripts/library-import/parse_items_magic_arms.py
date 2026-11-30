# reads the Archives of Nethys pages of magic weapon and armor qualities and of specific magic weapons, armor and
# shields into parsed/item/<category>/: weapon-ability, armor-ability, specific-weapon, specific-armor (a specific shield
# is specific-armor). verbatim, no judgment: what the page's statistics say, and the lists that name a quality
#
#   python3 -I parse_items_magic_arms.py
#
# a quality's stats: appliesTo (the lists naming it: melee, ranged, armor, shield), bonus (a "+1 bonus" price), price
# (a "+2,000 gp" one), aura, casterLevel. a specific item's: price, weight, aura, casterLevel, slot, and named (what its
# statistics or its description's first sentence name it, "+1 longsword", as written). a page pricing several items
# gives variants
import html, json, os, re, sys
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from item_pages import fetch, links, item_text, sources, field, number, gp, write, url_of, PARSED, noticed

FOLDER = 'magic-arms'
WEAPON_LISTS = {'MeleeWeaponQuality': 'melee', 'RangedWeaponQuality': 'ranged', 'SpecificWeapon': 'specific-weapon'}
ARMOR_LISTS = {'ArmorQuality': 'armor', 'ShieldQuality': 'shield', 'SpecificArmor': 'specific-armor', 'SpecificShield': 'specific-shield'}
CATEGORIES = ['weapon-ability', 'armor-ability', 'specific-weapon', 'specific-armor']


def listed():
    """every display page and the lists that name it, in the lists' order"""
    out = {}
    for lists, list_page, display in ((WEAPON_LISTS, 'MagicWeapons.aspx', 'MagicWeaponsDisplay.aspx'),
                                      (ARMOR_LISTS, 'MagicArmor.aspx', 'MagicArmorDisplay.aspx')):
        for category, kind in lists.items():
            raw, _ = fetch(f'{list_page}?Category={category}', FOLDER)
            for page in links(raw, display):
                out.setdefault(page, [])
                if kind not in out[page]: out[page].append(kind)
    return out


def section(text, start, end=None):
    """the part of an item's text from its "**start**" heading to the "**end**" one"""
    i = text.find(f'**{start}**') if start else 0
    if i < 0: return ''
    j = text.find(f'**{end}**', i + 1) if end else -1
    return text[i:j if j >= 0 else len(text)]


def facts_of(text):
    """the page's statistics as written: aura, cl, slot, price, weight above the description; requirements and cost
    (a quality's construction "Price") under construction"""
    head = text.split('**Description**')[0]
    build = section(text, 'Construction')
    facts = {}
    for key, name in (('aura', 'Aura'), ('cl', 'CL'), ('slot', 'Slot'), ('price', 'Price'), ('weight', 'Weight')):
        value = field(head, name)
        if value is not None: facts[key] = value
    requirements = field(build, 'Requirements')
    if requirements is not None: facts['requirements'] = requirements
    cost = field(build, 'Cost')
    if cost is None: cost = field(build, 'Price')
    if cost is not None: facts['cost'] = cost
    return facts


def caster_level(cl):
    m = re.match(r'\s*(\d+)', cl or '')
    return int(m.group(1)) if m else None


def bonus_of(price):
    """"+1 bonus" 1; None for a price in gp or several"""
    m = re.fullmatch(r'\+\s*(\d+)\s+bonus', (price or '').strip())
    return int(m.group(1)) if m else None


def gp_of(price):
    """"+2,000 gp" 2000, "5,000 gp" 5000; None for anything else (a bonus, several prices, a rule)"""
    t = (price or '').strip()
    if not re.fullmatch(r'\+?\s*[\d,]+(?:\.\d+)?\s*(pp|gp|sp|cp)\.?', t): return None
    return gp(t.lstrip('+').strip())


def weight_of(weight):
    """lbs.; None for "—" or none given"""
    if weight is None or re.fullmatch(r'\s*[—–-]*\s*', weight): return None
    m = re.fullmatch(r'\s*(\d+)-(\d+)/(\d+)\s*(lbs?\.?|pounds?)?\s*', weight)
    if m: return int(m.group(1)) + int(m.group(2)) / int(m.group(3))
    if not re.match(r'\s*[\d/.,]+\s*(lbs?\.?|pounds?)?\s*$', weight): return None
    return number(weight)


PRICED = r'\+?\s*[\d,]+(?:\.\d+)?\s*(?:pp|gp|sp|cp|bonus)'


def priced_parts(price):
    """the parts of a statistic pricing several items, each (name, price) as the page writes them, in either order:
    "light (+1 bonus), moderate (+3 bonus)", "11,185 gp (0 wishes), 43,835 gp (1 wish)"; None for one price"""
    parts = re.findall(r'\s*,?\s*([^()]*?)\s*\(\s*([^()]*?)\s*\)', price or '')
    if len(parts) < 2 or re.sub(r'\s*,?\s*[^()]*?\s*\([^()]*?\)', '', price).strip(' ,;'): return None
    out = []
    for a, b in parts:
        if re.fullmatch(PRICED, b.strip()): out.append((a.strip(), b.strip()))
        elif re.fullmatch(PRICED, a.strip()): out.append((b.strip(), a.strip()))
        else: return None
    return out


def variants_of(name, price, cost):
    """a price giving several items: one {"name", "bonus"|"price", "cost"?} for each, named by the page's own words (a
    grade by its number alone, "13"); the plain grade the page leaves unnamed ("(+3,750 gp), Improved (...)") is named
    for the item"""
    parts = priced_parts(price)
    if not parts: return None
    costs = dict((k.lower(), v) for k, v in (priced_parts(cost) or []))
    out = []
    for label, value in parts:
        v = {'name': re.sub(r'^\+(\d+)$', r'\1', label) or name.lower()}
        if bonus_of(value) is not None: v['bonus'] = bonus_of(value)
        else: v['price'] = gp_of(value)
        c = costs.get(label.lower()) or costs.get(f'{label} {name}'.lower().strip())
        if c is not None: v['cost'] = gp_of(c)
        out.append(v)
    return out


# the words that end what a first sentence names: its verb ("This +1 longsword grants ..."), or what comes after the name
STOPS = set("""is are has have was were that which with whose who of grants grant gives give functions function appears
appear bears bear looks look can could deals deal allows allow made crafted forged carved bestows bestow provides
provide features acts act resembles resemble fires fire lets let protects protect seems seem consists consist comes
come counts count contains contain becomes become sheds shed makes make screams scream glows glow burns burn feels feel
usually constantly automatically continues continue ends end transforms transform shrouds shroud sacrifices sacrifice
causes cause often emits emit when while in on at to for from and but or as if once also always never may might will
would should must does do did enables enable lets helps help hums hum radiates radiate bears holds hold keeps keep
takes take turns turn changes change confers confer imbues imbue serves serve was were bore stores store includes
include requires require carries carry has had be been being by into upon whenever all its their the each this these
it they you stacks strikes pulsates hits tipped weighs weigh creates create form forms swirls swirl shines shine rends rend whispers whisper reflects reflect shifts shift enters enter damages damage produces produce decorated enhancement bonus bonuses prominently displays rattles typically commonly normally""".split())
BOOK_MARK = re.compile(r'(?<=[a-z])(UE|UM|UC|UI|UW|APG|ACG|ARG|ISWG|ISG|ISM|OA|ACO|MA|PU|HA|AG|VC|MC|B\d)\b')


def named_of(text):
    """the base the page names plainly: "This +1 longsword ..." gives "+1 longsword", as written (the site's book
    marks, "stanchingUE", cut, a citation in parentheses kept); None when its first sentence names none"""
    desc = section(text, 'Description', 'Construction').replace('**Description**', '').strip()
    first = re.split(r'(?<=[.!?])\s+(?=[A-Z])', desc, maxsplit=1)[0] if desc else ''
    first = re.sub(r'\s+', ' ', first)
    m = re.search(r'(?<![(\w])(\+\d+(?:/\+\d+)?)\s+(.*)', first) or \
        re.search(r'\b(?:[Tt]his|[Tt]hese|[Aa]n?|as)\s+(?:nonmagical\s+)?([Mm]asterwork)\s+(.*)', first)
    if not m: return None
    words = []
    for token in re.findall(r'\([^()]*\)|[^\s()]+', m.group(2)):
        word = token.rstrip(',.;:')
        possessive = re.search(r'[’\']s$', word)
        if possessive: word = word[:possessive.start()]
        if not token.startswith('(') and (word.lower() in STOPS or not word): break
        words.append(BOOK_MARK.sub('', word))
        if word != token or possessive: break
    if not words or len(words) > 8: return None
    return f'{m.group(1)} ' + ' '.join(words)


def parse(page, kinds):
    raw, txt = fetch(page, FOLDER)
    if '**Source**' not in txt and 'Source' not in txt: return None, 'no Source on the page'
    try:
        text = item_text(txt)
    except ValueError:
        return None, 'no item heading'
    name = re.match(r'\*\*(.*?)\*\*', text).group(1).strip()
    facts = facts_of(text)
    quality = any(k in ('melee', 'ranged', 'armor', 'shield') for k in kinds)
    if quality:
        category = 'weapon-ability' if any(k in ('melee', 'ranged') for k in kinds) else 'armor-ability'
        stats = {
            'appliesTo': [k for k in ('melee', 'ranged', 'armor', 'shield') if k in kinds],
            'bonus': bonus_of(facts.get('price')),
            'price': gp_of(facts.get('price')),
            'aura': facts.get('aura'),
            'casterLevel': caster_level(facts.get('cl')),
        }
    else:
        category = 'specific-weapon' if 'specific-weapon' in kinds else 'specific-armor'
        stats = {
            'price': gp_of(facts.get('price')),
            'weight': weight_of(facts.get('weight')),
            'aura': facts.get('aura'),
            'casterLevel': caster_level(facts.get('cl')),
            'slot': facts.get('slot'),
        }
        named = named_of(text)
        if named: stats['named'] = named
    item = {'name': name, 'category': category, 'url': url_of(page), 'sources': sources(text), 'text': text,
            'facts': facts, 'stats': stats}
    variants = variants_of(name, facts.get('price'), facts.get('cost'))
    if variants: item['variants'] = variants
    return item, None


def main():
    pages = listed()
    with ThreadPoolExecutor(4) as ex: list(ex.map(lambda p: fetch(p, FOLDER), pages))
    for category in CATEGORIES:
        where = os.path.join(PARSED, category)
        if os.path.isdir(where):
            for f in os.listdir(where):
                if f.endswith('.json'): os.remove(os.path.join(where, f))
    # a page pricing several items is listed once for each (Fortification (light), (moderate), (heavy)): one item,
    # named by every list that names any of them
    from item_pages import slug
    items, unread = {}, []
    for page, kinds in pages.items():
        item, why = parse(page, kinds)
        if not item: unread.append((page, why)); continue
        key = (item['category'], slug(item['name']))
        if key in items:
            first = items[key]
            if first['text'] != item['text']:
                unread.append((page, f'another item named {item["name"]} ({first["url"]})')); continue
            merged = list(dict.fromkeys(first['kinds'] + kinds))
            first['kinds'] = merged
            continue
        items[key] = {'page': page, 'kinds': list(kinds), 'url': item['url'], 'text': item['text']}
    written, left_out = {}, {}
    for key, found in items.items():
        item, _ = parse(found['page'], found['kinds'])
        if write(item): written[item['category']] = written.get(item['category'], 0) + 1
        else:
            for s in item['sources']: left_out[s['name']] = left_out.get(s['name'], 0) + 1
    print('written', json.dumps(written))
    print('left out (no notice), by source', json.dumps(dict(sorted(left_out.items(), key=lambda kv: -kv[1])), indent=1))
    for page, why in unread: print('not read', page, why)


if __name__ == '__main__':
    main()
