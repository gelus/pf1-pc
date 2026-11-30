# adds to public/library/books.json the section 15 notice of every book the item pages cite that it lacks, from the
# Archives of Nethys licenses page (https://www.aonprd.com/Licenses.aspx, cached as .pages/licenses.html): under each
# book's heading, the notice naming that book (the others there are of works it quotes). Paizo's books only; a book
# already there keeps its notice
import glob, html, json, os, re, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from book_code import BOOKS, code_of, plain
from item_pages import sources
PATH = os.path.join(HERE, '..', '..', 'public', 'library', 'books.json')
page = os.path.join(HERE, '.pages', 'licenses.html')
if not os.path.exists(page):
    subprocess.run(['/usr/bin/curl', '-sL', '-A', 'Mozilla/5.0', '-o', page, 'https://www.aonprd.com/Licenses.aspx'])
text = subprocess.run([sys.executable, '-I', os.path.join(HERE, 'html2text.py'), page], capture_output=True, text=True).stdout
words = lambda t: set(re.sub(r'[^a-z0-9 ]+', ' ', t.lower().replace('’', '').replace("'", '')).split()) - {'the', 'pathfinder', 'and', 'of'}
notices = {}
for section in re.split(r'^### ', text, flags=re.M)[1:]:
    heading, _, body = section.partition('\n')
    want = words(heading)
    for line in (l.strip() for l in body.split('\n')):
        m = re.match(r'\*\*(.+?)\s*\*\*', line)
        if m and 'Paizo' in line and want <= words(m.group(1)):
            notices[code_of(heading.strip())] = {'title': re.sub(r'\.$', '', m.group(1).strip()), 'copyright': re.sub(r'\*\*', '', line).strip()}
            break
cited = set()
for txt in glob.glob(os.path.join(HERE, '.pages', 'items', '**', '*.txt'), recursive=True):
    cited.update(s['book'] for s in sources(open(txt, errors='replace').read()))
books = json.load(open(PATH))
added = sorted(c for c in cited if c not in books and c in notices)
for code in added: books[code] = notices[code]
json.dump(books, open(PATH, 'w'), indent=1, ensure_ascii=False); open(PATH, 'a').write('\n')
print(len(added), 'notices added:', ', '.join(added))
print('cited with no notice on the page:', ', '.join(sorted(c for c in cited if c not in books)))
