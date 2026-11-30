# items phase 1, group A: weapons, armor, shields and special materials, read from Archives of Nethys verbatim
# (item_pages.py). writes parsed/item/{weapon,armor,shield,material}/<slug>.json and prints what it left out and why.
#
#   python3 -I parse_items_arms.py
#
# weapons: the lists EquipmentWeapons.aspx?Proficiency=Simple|Martial|Exotic|Ammo|Firearm|Special and each weapon's
# display page. what the display page lacks is taken from its list row (its use, by the list's heading; a halfling
# stone's damage). siege engines, siege ammunition and weapon mods are left out, and so is the gear the firearm list
# sells beside its ammunition (a gunsmith's kit is no weapon).
# armor and shields: EquipmentArmor.aspx?Category=Light|Medium|Heavy|Shield; armor's category is its list, a shield's
# its name, else its text ("a light leather shield"), else its bonus (+1 light, +2 heavy).
# materials: SpecialMaterials.aspx, every material a "## Name" section of the one page.
import collections, html, json, os, re, shutil, sys, time
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from item_pages import PARSED, fetch, links, item_text, sources, field, number, gp, write, noticed, url_of

WEAPON_LISTS = ['Simple', 'Martial', 'Exotic', 'Ammo', 'Firearm', 'Special']
ARMOR_LISTS = ['Light', 'Medium', 'Heavy', 'Shield']
# what the firearm list's "Firearm Ammunition / Gear" table sells that is not fired: gear, not a weapon
FIREARM_GEAR = {"gunsmith's kit", 'powder horn', 'air reservoir', 'lawrence 1917 flamethrower fuel tank'}
USES = {'light': 'light', 'one-handed': 'one-handed', 'two-handed': 'two-handed', 'ranged': 'ranged', 'ammunition': 'ammunition', 'unarmed': 'unarmed'}

left_out = collections.defaultdict(list)   # why -> names
no_notice = collections.Counter()           # book name -> items left out for want of a notice
notes = collections.defaultdict(list)       # oddities -> names


def norm(s):
    return (s or '').replace('×', 'x').replace('–', '-').replace('—', '—').strip()


def item_name(page):
    return html.unescape(page.split('ItemName=', 1)[1])


def list_rows(txt):
    """a list page's rows by name (lower case): its section heading and its cells by column"""
    rows, heading, cols = {}, None, None
    for line in txt.split('\n'):
        s = line.strip()
        if s.startswith('# ') and '|' not in s:
            heading, cols = s[2:].strip(), None
        elif s.startswith('|'):
            cells = [c.strip() for c in s.strip('|').split('|')]
            if cells and cells[0] == 'Name': cols = cells
            elif cols and cells and cells[0]:
                rows.setdefault(cells[0].lower(), {'heading': heading, **dict(zip(cols, cells))})
    return rows


def keep(item, book_names):
    if write(item): return True
    for s in item['sources']: no_notice[s['name']] += 1
    left_out['no notice'].append(item['name'])
    return False


def speed_pair(text):
    m = re.match(r'(\d+) ft\.\s*/\s*(\d+) ft\.', text or '')
    return [int(m.group(1)), int(m.group(2))] if m else None


def dice(text):
    """a damage as the page writes it: "1d8" is dice, "—" or "see text" none"""
    t = norm(text)
    return t if re.fullmatch(r'\d+(d\d+)?(\s*[+x]\s*\d+)?', t) else ''


def groups_of(text):
    """"Blades, Heavy; Monk" gives ["heavy blades", "monk"]"""
    out = []
    for g in (text or '').split(';'):
        g = g.strip()
        if not g or g == '—': continue
        parts = [p.strip() for p in g.split(',')]
        out.append(' '.join(reversed(parts)).lower() if len(parts) == 2 else g.lower())
    return out


def special_of(text):
    t = norm(text)
    return [] if not t or t == '—' else [s.strip().lower() for s in t.split(',') if s.strip()]


def weapon(page, row, list_name):
    _, txt = fetch(page, 'weapon')
    if 'Source' not in txt or not re.search(r'^# ', txt, re.M):
        left_out['page not read'].append(item_name(page)); return None
    text = item_text(txt)
    name = re.match(r'\*\*(.*?)\*\*', text).group(1).strip()
    heading = (row or {}).get('heading') or ''
    category, proficiency = field(text, 'Category'), field(text, 'Proficiency')
    facts = {'price': field(text, 'Cost'), 'weight': field(text, 'Weight')}
    dmg = field(text, 'Damage')
    if dmg is None and row and row.get('Dmg (M)') not in (None, '—'):
        # a halfling stone's damage is on its list row alone
        dmg = f"{row.get('Dmg (S)')} (small), {row['Dmg (M)']} (medium)"
        notes['damage from the list row (its page has none)'].append(name)
    by_size = dict((m.group(2), norm(m.group(1))) for m in re.finditer(r'([^,]+?) \((small|medium)\)', dmg or ''))
    small, medium = by_size.get('small'), by_size.get('medium')
    if dmg is not None and medium is None: medium = norm(dmg)
    crit = norm(field(text, 'Critical') or (row or {}).get('Critical'))
    rng = norm(field(text, 'Range') or (row or {}).get('Range'))
    dtype = norm(field(text, 'Type') or (row or {}).get('Type'))
    special = field(text, 'Special') or (row or {}).get('Special')
    # field() stops at ";", which separates a weapon's groups ("Double; Monk")
    g = re.search(r"\*\*Weapon Groups\*\*\s*([^\n]*)", text)
    groups = g.group(1).strip() if g else None
    if medium is not None: facts['damage'] = medium
    if crit: facts['critical'] = crit
    if rng: facts['range'] = rng
    if dtype: facts['type'] = dtype
    if special is not None: facts['special'] = norm(special)
    facts['category'] = category
    facts['proficiency'] = proficiency
    if groups: facts['groups'] = groups
    for k in ('Misfire', 'Capacity'):
        if field(text, k): facts[k.lower()] = field(text, k)

    firearm = 'Firearm' in heading
    use = USES.get((category or '').lower())
    if firearm and use != 'ammunition': use = 'ranged'
    if use is None: notes[f'use not a WeaponUse (category "{category}")'].append(name)
    # a double weapon's ends: "1d8/1d6" is this end then the other, "x3/x2" too; one critical serves both
    double = None
    first_s, first_m, crit_one = small, medium, crit
    if medium and '/' in medium and 'double' in special_of(special):
        first_m, other_m = medium.split('/', 1)
        first_s = small.split('/', 1)[0] if small else None
        c = crit.split('/')
        if len(c) == 2 and all(re.fullmatch(r'x\d', p) for p in c): crit_one, crit_other = c
        else: crit_other = crit
        double = {'damage': other_m, 'critical': crit_other, 'damageType': dtype}
    range_ft = number(rng) if re.match(r'\d', rng or '') else None
    if rng and rng != '—' and range_ft is None: notes[f'range not in feet ("{rng}")'].append(name)
    bundle = re.search(r'\((\d+)\)\s*$', name) or re.search(r'\((\d+)\)', facts['price'] or '')
    stats = {
        'proficiency': (proficiency or '').lower(),
        'use': use,
        'damage': {'small': dice(first_s) if first_s else None, 'medium': dice(first_m) if first_m is not None else None},
        'critical': crit_one if crit_one and crit_one != '—' else None,
        'range': range_ft,
        'damageType': dtype if dtype and dtype != '—' else None,
        'special': special_of(special),
        'groups': groups_of(groups),
        'price': gp(facts['price']),
        'weight': number(facts['weight']),
    }
    if double: stats['double'] = double
    if use in ('light', 'one-handed', 'two-handed', 'unarmed') and range_ft: stats['thrown'] = True
    if bundle: stats['bundle'] = int(bundle.group(1))
    if firearm:
        stats['firearm'] = {'hands': (category or '').lower(), 'misfire': facts.get('misfire'), 'capacity': number(facts.get('capacity'))}
    if re.search(r'gp\s*/', facts['price'] or ''):
        # a shield bash's price is its shield's, wooden/steel ("7 gp/20 gp"): no one price
        stats['price'] = None
    if stats['price'] is None: notes[f'price not one gp amount ("{facts["price"]}")'].append(name)
    if stats['weight'] is None: notes[f'weight not a number ("{facts["weight"]}")'].append(name)
    if first_m and not dice(first_m): notes[f'damage not dice ("{first_m}")'].append(name)
    if stats['proficiency'] not in ('simple', 'martial', 'exotic'):
        notes[f'proficiency "{proficiency}"'].append(name)
    return {'name': name, 'category': 'weapon', 'url': url_of(page), 'sources': sources(text), 'text': text,
            'facts': facts, 'stats': stats, '_list': list_name}


SHIELD_WORDS = ('buckler', 'tower', 'light', 'heavy')


def shield_category(name, text, bonus):
    low = name.lower()
    for w in SHIELD_WORDS:
        if re.search(r'\b' + w + r'\b', low): return w, 'name'
    m = re.search(r'\b(light|heavy|tower)\b[^.]{0,25}\bshield', text.split('**Description**', 1)[-1], re.I)
    if m: return m.group(1).lower(), 'text'
    return ({1: 'light', 2: 'heavy'}.get(bonus), 'bonus')


def armor(page, list_name):
    _, txt = fetch(page, 'armor')
    if 'Source' not in txt:
        left_out['page not read'].append(item_name(page)); return None
    text = item_text(txt)
    name = re.match(r'\*\*(.*?)\*\*', text).group(1)
    facts = {'price': field(text, 'Cost'), 'weight': field(text, 'Weight'),
             'armor bonus': field(text, 'Armor Bonus'), 'max dex bonus': field(text, 'Max Dex Bonus'),
             'armor check penalty': field(text, 'Armor Check Penalty'),
             'arcane spell failure chance': field(text, 'Arcane Spell Failure Chance'), 'speed': field(text, 'Speed')}
    bonus = number(facts['armor bonus'])
    md = facts['max dex bonus']
    speed = speed_pair(facts['speed'])
    stats = {
        'bonus': bonus,
        'maxDex': None if norm(md) in ('—', '') else number(md),
        'acp': number(facts['armor check penalty']),
        'asf': number(facts['arcane spell failure chance']),
        'speed': None if speed in (None, [30, 20]) else speed,
        'price': gp(facts['price']),
        'weight': number(facts['weight']),
    }
    if list_name == 'Shield':
        cat, how = shield_category(name, text, bonus)
        if how != 'name': notes[f'shield category from its {how}'].append(f'{name} ({cat})')
        category = 'shield'
        stats = {'category': cat, **stats}
        stats.pop('speed')
        if facts['speed'] not in ('—/—', None): notes['shield that slows'].append(name)
    else:
        category = 'armor'
        stats = {'category': list_name.lower(), **stats}
    if stats['price'] is None: notes[f'price not one gp amount ("{facts["price"]}")'].append(name)
    if facts['speed'] and stats.get('speed') is None and facts['speed'] not in ('—/—', '30 ft./20 ft.'):
        notes[f'speed unread ("{facts["speed"]}")'].append(name)
    return {'name': name, 'category': category, 'url': url_of(page), 'sources': sources(text), 'text': text,
            'facts': facts, 'stats': stats}


def materials():
    _, txt = fetch('SpecialMaterials.aspx', 'lists')
    out = []
    primitive = False
    for line in txt.split('\n'):
        s = line.strip()
        if s == '# Primitive Materials': primitive = True
        if not s.startswith('## ') or '|' in s: continue
        text = item_text(txt, s)
        name = s[3:].strip()
        rows = []
        for r in re.findall(r'^\|(.*)$', text, re.M):
            cells = [c.strip() for c in r.split('|') if c.strip()]
            if len(cells) == 2 and not cells[0].startswith('**'): rows.append(cells)
        body = re.sub(r'^\|.*$', '', text, flags=re.M)
        hard = re.search(r'hardness (?:of )?(\d+)', body, re.I)
        hp = re.search(r'(\d+) hit points per inch', body)
        if rows: price = '; '.join(f'{a} {b}' for a, b in rows)
        else:
            sent = [x.strip() for x in re.split(r'(?<=[.!?])\s+|\n\s*\n', body)
                    if re.search(r'\d[\d,]* gp|\bprice|\bcosts?\b|\bexpensive\b', x, re.I)]
            price = ' '.join(sent) if sent else None
        stats = {'priceTable': rows}
        if hard: stats['hardness'] = int(hard.group(1))
        if hp: stats['hp'] = int(hp.group(1))
        if primitive: stats['primitive'] = True
        item = {'name': name, 'category': 'material', 'url': url_of('SpecialMaterials.aspx'),
                'sources': sources(text), 'text': text, 'facts': {'price': price}, 'stats': stats}
        if price is None: notes['material with no price on the page'].append(name)
        out.append(item)
    return out


def main():
    start = time.time()
    for c in ('weapon', 'armor', 'shield', 'material'):
        shutil.rmtree(os.path.join(PARSED, c), ignore_errors=True)
    counts = collections.Counter()

    # weapons: every display page of the lists, once, with its first list row
    pages, rows = [], {}
    for q in WEAPON_LISTS:
        h, t = fetch('EquipmentWeapons.aspx?Proficiency=' + q, 'lists')
        r = list_rows(t)
        for p in links(h, 'EquipmentWeaponsDisplay.aspx'):
            n = item_name(p).lower().strip()
            if p not in rows: pages.append((p, q)); rows[p] = r.get(n)
            elif rows[p] is None: rows[p] = r.get(n)
            else: notes['on two weapon lists'].append(f'{item_name(p)} ({q})')
    todo = []
    for p, q in pages:
        heading = (rows[p] or {}).get('heading') or ''
        n = item_name(p)
        if heading.startswith('Siege'): left_out[f'siege ({heading})'].append(n); continue
        if heading == 'Weapon Modifications': left_out['weapon mod'].append(n); continue
        if n.lower() in FIREARM_GEAR: left_out['firearm gear, not a weapon'].append(n); continue
        if rows[p] is None: notes['not found among its list rows'].append(n)
        todo.append((p, q))
    with ThreadPoolExecutor(4) as ex: list(ex.map(lambda pq: fetch(pq[0], 'weapon'), todo))
    seen = {}
    for p, q in todo:
        item = weapon(p, rows[p], q)
        if not item: continue
        if item['facts']['category'] == 'Siege': left_out['siege (its page)'].append(item['name']); continue
        item.pop('_list')
        if item['name'].lower() in seen: notes['two pages, one name'].append(item['name'])
        seen[item['name'].lower()] = p
        if keep(item, None): counts['weapon'] += 1

    # armor and shields
    apages = []
    for q in ARMOR_LISTS:
        h, _ = fetch('EquipmentArmor.aspx?Category=' + q, 'lists')
        apages += [(p, q) for p in links(h, 'EquipmentArmorDisplay.aspx')]
    with ThreadPoolExecutor(4) as ex: list(ex.map(lambda pq: fetch(pq[0], 'armor'), apages))
    for p, q in apages:
        item = armor(p, q)
        if item and keep(item, None): counts[item['category']] += 1
    for q in ('Extra', 'Mod'):
        h, _ = fetch('EquipmentArmor.aspx?Category=' + q, 'lists')
        left_out[f'armor {q.lower()}s (not read)'] += [item_name(p) for p in links(h, 'EquipmentArmorDisplay.aspx')]

    for item in materials():
        if keep(item, None): counts['material'] += 1

    print('written:', dict(counts))
    print(f"left out for want of a notice: {len(left_out['no notice'])} items; by book (an item counts under each book it cites):")
    for b, n in no_notice.most_common(): print(f'  {n:4} {b}')
    for why, names in left_out.items():
        if why != 'no notice': print(f'left out, {why} ({len(names)}): ' + ', '.join(names))
    for why, names in notes.items(): print(f'note, {why} ({len(names)}): ' + ', '.join(names))
    print(f'{time.time() - start:.1f}s')


if __name__ == '__main__':
    main()
