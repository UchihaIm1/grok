export type Chapter = { title: string; text: string };

export type ReaderBook = {
  id: string;
  title: string;
  author: string;
  year: string;
  isVerse: boolean;
  chapters: Chapter[];
};

const PAGE_MAX = 1150;

export function paginate(text: string, verse: boolean): string[] {
  const blocks = text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .flatMap((part) => splitLong(part, verse));
  const pages: string[] = [];
  let current = '';
  for (const block of blocks) {
    const next = current ? `${current}\n\n${block}` : block;
    if (current && next.length > PAGE_MAX) {
      pages.push(current);
      current = block;
    } else current = next;
  }
  if (current) pages.push(current);
  return pages.length ? pages : [''];
}

function splitLong(block: string, verse: boolean): string[] {
  if (block.length <= PAGE_MAX) return [block];
  const joiner = verse ? '\n' : ' ';
  const bits = verse ? block.split('\n') : block.split(/(?<=[.!?…»"])\s+/);
  const pieces: string[] = [];
  let current = '';
  for (const bit of bits) {
    const next = current ? current + joiner + bit : bit;
    if (current && next.length > PAGE_MAX) {
      pieces.push(current);
      current = bit;
    } else current = next;
  }
  if (current) pieces.push(current);
  return pieces.flatMap((piece) => (piece.length > PAGE_MAX + 80 ? wrapWords(piece) : [piece]));
}

function wrapWords(piece: string): string[] {
  const words = piece.split(/\s+/);
  const pages: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (current && next.length > PAGE_MAX) {
      pages.push(current);
      current = word;
    } else current = next;
  }
  if (current) pages.push(current);
  return pages.length ? pages : [piece];
}

export type ShelfChoice = {
  id: string;
  title: string;
  author: string;
  year: string;
  held: boolean;
};

export type LibraryUi = {
  root: HTMLElement;
  openShelf: (label: string, books: ShelfChoice[], onPick: (id: string) => void) => void;
  closeShelf: () => void;
  shelfOpen: () => boolean;
  openReader: (book: ReaderBook) => void;
  closeReader: () => void;
  readerOpen: () => boolean;
  turn: (dir: number) => void;
  readState: () => { open: boolean; title: string; page: number; pages: number; text: string };
  setHeld: (title: string | null, onOpen: () => void, onReturn: () => void) => void;
  dispose: () => void;
};

export function mountLibraryUi(parent: HTMLElement): LibraryUi {
  const shelf = document.createElement('div');
  shelf.className = 'shelf-ui';
  const shelfScrim = document.createElement('button');
  shelfScrim.type = 'button';
  shelfScrim.className = 'shelf-scrim';
  shelfScrim.setAttribute('aria-label', 'Закрыть шкаф');
  const shelfCard = document.createElement('div');
  shelfCard.className = 'shelf-card';
  shelfCard.setAttribute('role', 'dialog');
  const shelfHead = document.createElement('div');
  shelfHead.className = 'shelf-head';
  const shelfTitle = document.createElement('h2');
  const shelfClose = document.createElement('button');
  shelfClose.type = 'button';
  shelfClose.textContent = 'Закрыть';
  shelfHead.append(shelfTitle, shelfClose);
  const shelfList = document.createElement('div');
  shelfList.className = 'shelf-list';
  shelfCard.append(shelfHead, shelfList);
  shelf.append(shelfScrim, shelfCard);

  const reader = document.createElement('div');
  reader.className = 'reader';
  const readerScrim = document.createElement('button');
  readerScrim.type = 'button';
  readerScrim.className = 'reader-scrim';
  readerScrim.setAttribute('aria-label', 'Закрыть книгу');
  const book = document.createElement('article');
  book.className = 'reader-book';
  book.setAttribute('role', 'dialog');
  book.setAttribute('aria-label', 'Книга');
  const head = document.createElement('header');
  head.className = 'reader-head';
  const kicker = document.createElement('p');
  const title = document.createElement('h2');
  const author = document.createElement('p');
  author.className = 'reader-author';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Закрыть';
  head.append(kicker, title, author, close);
  const chapters = document.createElement('select');
  chapters.className = 'reader-chapters';
  chapters.setAttribute('aria-label', 'Глава');
  const page = document.createElement('div');
  page.className = 'reader-page';
  const foot = document.createElement('footer');
  foot.className = 'reader-foot';
  const prev = document.createElement('button');
  prev.type = 'button';
  prev.textContent = 'Назад';
  const counter = document.createElement('span');
  const next = document.createElement('button');
  next.type = 'button';
  next.textContent = 'Дальше';
  foot.append(prev, counter, next);
  book.append(head, chapters, page, foot);
  reader.append(readerScrim, book);

  const hold = document.createElement('div');
  hold.className = 'book-hold';
  const holdTitle = document.createElement('p');
  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.textContent = 'Открыть книгу';
  const returnBtn = document.createElement('button');
  returnBtn.type = 'button';
  returnBtn.textContent = 'Поставить обратно';
  const hint = document.createElement('small');
  hint.textContent = 'R — открыть';
  hold.append(holdTitle, openBtn, returnBtn, hint);

  parent.append(shelf, reader, hold);

  let current: ReaderBook | null = null;
  let chapterIndex = 0;
  let pageIndex = 0;
  let pages: string[] = [];

  function paint() {
    if (!current) return;
    const chapter = current.chapters[chapterIndex];
    kicker.textContent = String(current.year);
    title.textContent = current.title;
    author.textContent = current.author;
    page.classList.toggle('is-verse', current.isVerse);
    page.textContent = pages[pageIndex] ?? '';
    counter.textContent = `Стр. ${pageIndex + 1} из ${pages.length}`;
    prev.disabled = pageIndex <= 0;
    next.disabled = pageIndex >= pages.length - 1;
    chapters.hidden = current.chapters.length < 2;
    chapters.innerHTML = '';
    current.chapters.forEach((item, index) => {
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = item.title || `Глава ${index + 1}`;
      option.selected = index === chapterIndex;
      chapters.append(option);
    });
    void chapter;
  }

  function showChapter(index: number) {
    if (!current) return;
    chapterIndex = index;
    pages = paginate(current.chapters[index]?.text ?? '', current.isVerse);
    pageIndex = 0;
    paint();
  }

  const ui: LibraryUi = {
    root: shelf,
    openShelf(label, books, onPick) {
      shelfTitle.textContent = `Шкаф «${label}»`;
      shelfList.innerHTML = '';
      for (const item of books) {
        const button = document.createElement('button');
        button.type = 'button';
        const name = document.createElement('b');
        name.textContent = item.title;
        const meta = document.createElement('small');
        meta.textContent = item.held ? `${item.author} · ${item.year} · в руках` : `${item.author} · ${item.year}`;
        button.append(name, meta);
        button.addEventListener('click', () => onPick(item.id));
        shelfList.append(button);
      }
      shelf.classList.add('is-on');
      hold.classList.remove('is-on');
    },
    closeShelf() {
      shelf.classList.remove('is-on');
      if (holdTitle.textContent) hold.classList.add('is-on');
    },
    shelfOpen: () => shelf.classList.contains('is-on'),
    openReader(next) {
      current = next;
      chapterIndex = 0;
      showChapter(0);
      reader.classList.add('is-on');
      hold.classList.remove('is-on');
    },
    closeReader() {
      reader.classList.remove('is-on');
      current = null;
      if (holdTitle.textContent) hold.classList.add('is-on');
    },
    readerOpen: () => reader.classList.contains('is-on'),
    turn(dir) {
      if (!current) return;
      pageIndex = Math.max(0, Math.min(pages.length - 1, pageIndex + dir));
      paint();
    },
    readState: () => ({
      open: reader.classList.contains('is-on'),
      title: current?.title ?? '',
      page: pageIndex + 1,
      pages: pages.length,
      text: pages[pageIndex] ?? '',
    }),
    setHeld(name, onOpen, onReturn) {
      holdTitle.textContent = name ? `В руках: ${name}` : '';
      hold.classList.toggle('is-on', Boolean(name) && !reader.classList.contains('is-on'));
      openBtn.onclick = onOpen;
      returnBtn.onclick = onReturn;
    },
    dispose() {
      shelf.remove();
      reader.remove();
      hold.remove();
    },
  };

  shelfScrim.addEventListener('click', () => ui.closeShelf());
  shelfClose.addEventListener('click', () => ui.closeShelf());
  readerScrim.addEventListener('click', () => ui.closeReader());
  close.addEventListener('click', () => ui.closeReader());
  prev.addEventListener('click', () => ui.turn(-1));
  next.addEventListener('click', () => ui.turn(1));
  chapters.addEventListener('change', () => showChapter(Number(chapters.value)));
  return ui;
}
