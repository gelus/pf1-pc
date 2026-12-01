# the books a category's parsed items belong to (as gen_item.py takes them: the Core Rulebook when among an item's
# sources, else its first book with a notice), each with its count; with a range, only the books whose code sorts in
# it (from inclusive, to exclusive), for sharing the authoring out
#   python3 -I list_item_books.py <category> [from] [to] [--except book,book]
import collections, glob, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from book_code import BOOKS
args = [a for a in sys.argv[1:] if not a.startswith('--')]
skip = set(sys.argv[sys.argv.index('--except') + 1].split(',')) if '--except' in sys.argv else set()
args = [a for a in args if a not in skip and ',' not in a]
category, low, high = args[0], (args[1] if len(args) > 1 else ''), (args[2] if len(args) > 2 else '￿')
def book_of(item):
    noticed = [s for s in item['sources'] if s['book'] in BOOKS]
    return next((s for s in noticed if s['book'] == 'core-rulebook'), noticed[0] if noticed else None)['book']
count = collections.Counter(book_of(json.load(open(p))) for p in glob.glob(os.path.join(HERE, 'parsed', 'item', category, '*.json')))
books = sorted(b for b in count if low <= b < high and b not in skip)
for b in books: print(b, count[b])
print(f'{len(books)} books, {sum(count[b] for b in books)} items', file=sys.stderr)
