import React, { useEffect, useRef, useState } from 'react';
import { Book, deleteBook, getAllBooks, getProgress, saveBook, saveProgress } from '@/lib/storage';
import { useLocation } from 'wouter';
import { BookCard } from '@/components/BookCard';
import { parseEpub } from '@/lib/epub-parser';
import { parseFb2 } from '@/lib/fb2-parser';
import { paginateBook } from '@/lib/paginator';
import { analyzeBookLevel, BookLevelAnalysis } from '@/lib/book-level';
import { loadSubtlex } from '@/lib/subtlex';
import { Book as BookIcon, BookOpen, Plus, RefreshCw } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import backgroundUrl from '@/assets/english-books-background.png';

type PastedBook = Book & { source?: 'pasted-text' };

type LibraryItem = {
  book: Book;
  progress: number;
  analysis: BookLevelAnalysis;
};


function difficultyLabel(value: 1 | 2 | 3 | 4 | 5): string {
  if (value === 1) return 'Очень простая';
  if (value === 2) return 'Простая';
  if (value === 3) return 'Средняя';
  if (value === 4) return 'Сложная';
  return 'Очень сложная';
}

function ReadingDifficulty({
  value,
}: {
  value: 1 | 2 | 3 | 4 | 5;
}) {
  return (
    <div
      className="mt-2.5 flex items-center justify-center gap-2 rounded-full border border-white/55 bg-white/28 px-3 py-1.5 text-[10px] text-black shadow-[0_5px_18px_rgba(57,35,26,.10),inset_0_1px_0_rgba(255,255,255,.62)] backdrop-blur-[18px] backdrop-saturate-[135%]"
      title={`Сложность чтения: ${value}/5 — ${difficultyLabel(value)}`}
      aria-label={`Сложность чтения ${value} из 5, ${difficultyLabel(value)}`}
    >
      <span className="font-medium whitespace-nowrap">Чтение</span>

      <span className="flex items-end gap-[3px]" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((bar) => (
          <span
            key={bar}
            className={`block w-[4px] rounded-full transition-all ${
              bar <= value ? 'bg-primary/80' : 'bg-stone-300/65'
            }`}
            style={{ height: `${6 + bar * 1.4}px` }}
          />
        ))}
      </span>

      <span className="font-semibold text-black whitespace-nowrap">
        {difficultyLabel(value)}
      </span>
    </div>
  );
}

export function LibraryPage() {
  const [books, setBooks] = useState<LibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<'books' | 'texts'>('books');
  const [showTextForm, setShowTextForm] = useState(false);
  const [targetId, setTargetId] = useState('');
  const [textTitle, setTextTitle] = useState('');
  const [chapterTitle, setChapterTitle] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [savingText, setSavingText] = useState(false);
  const isText = (book: Book) => (book as PastedBook).source === 'pasted-text';
  const visibleBooks = books.filter(item => isText(item.book) === (tab === 'texts'));
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadBooks = async () => {
    try {
      setError('');

      const [allBooks, subtlex] = await Promise.all([
        getAllBooks(),
        loadSubtlex(),
      ]);
      const booksWithProgress = await Promise.all(
        allBooks.map(async (book) => {
          const prog = await getProgress(book.id!);
          const actualPageCount = paginateBook(book.content, 6).totalPages;
          const levelAnalysis = analyzeBookLevel(book.content, subtlex);

          const updatedBook: Book = {
            ...book,
            totalPages: actualPageCount,
            level: levelAnalysis.level,
          };

          return {
            book: updatedBook,
            progress: prog?.percentComplete || 0,
            analysis: levelAnalysis,
          };
        })
      );

      setBooks(
        booksWithProgress.sort((a, b) => b.book.addedAt - a.book.addedAt)
      );
    } catch (err) {
      console.error(err);
      setError('Не удалось загрузить книги. Попробуйте ещё раз.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBooks();

    const checkSample = async () => {
      const existing = await getAllBooks();

      if (existing.length === 0) {
        const sampleContent = [
          {
            title: 'Chapter 1',
            paragraphs: [
              'Once when I was six years old I saw a magnificent picture in a book, called True Stories from Nature, about the primeval forest.',
              'In the book it said that boa constrictors swallow their prey whole without chewing it.',
              'I pondered deeply over the adventures of the jungle and made my first drawing.',
            ],
          },
          {
            title: 'Chapter 2',
            paragraphs: [
              'So I lived my life alone until I had an accident with my plane in the Desert of Sahara.',
              'It was a question of life or death for me.',
              'The first night I went to sleep on the sand a thousand miles from any human habitation.',
            ],
          },
        ];

        await saveBook({
          title: 'The Little Prince (Sample)',
          author: 'Antoine de Saint-Exupéry',
          level: analyzeBookLevel(sampleContent).level,
          fileSizeKb: 10,
          addedAt: Date.now(),
          totalPages: 2,
          content: sampleContent,
        });

        await loadBooks();
      }
    };

    checkSample();
  }, []);

  const handleFileUpload = async (file: File) => {
    if (!file) return;

    setUploading(true);
    setError('');

    try {
      let parsed;

      if (file.name.toLowerCase().endsWith('.epub')) {
        parsed = await parseEpub(file);
      } else if (file.name.toLowerCase().endsWith('.fb2')) {
        parsed = await parseFb2(file);
      } else {
        setError('Поддерживаются только файлы EPUB и FB2.');
        return;
      }

      const { totalPages } = paginateBook(parsed.chapters, 6);
      const levelAnalysis = analyzeBookLevel(parsed.chapters);

      await saveBook({
        title: parsed.title,
        author: parsed.author,
        coverUrl: parsed.coverUrl,
        level: levelAnalysis.level,
        content: parsed.chapters,
        fileSizeKb: Math.round(file.size / 1024),
        addedAt: Date.now(),
        totalPages,
      });

      await loadBooks();
    } catch (err) {
      console.error(err);
      setError('Не удалось открыть книгу. Файл может быть повреждён или не поддерживается.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveText = async (openReader: boolean) => {
    if (savingText || !pastedText.trim() || (!targetId && !textTitle.trim())) return;
    setSavingText(true);
    setError('');
    try {
      const existing = targetId ? (await getAllBooks()).find(b => b.id === Number(targetId) && isText(b)) : undefined;
      if (targetId && !existing) throw new Error('Text not found');
      const paragraphs = pastedText.replace(/\r\n?/g, '\n').split(/\n+/).map(p => p.trim()).filter(Boolean);
      const content = [...(existing?.content ?? []), { title: chapterTitle.trim() || `Chapter ${(existing?.content.length ?? 0) + 1}`, paragraphs }];
      const totalPages = paginateBook(content, 6).totalPages;
      const book: PastedBook = {
        ...existing,
        title: existing?.title ?? textTitle.trim(),
        author: existing?.author ?? 'Мои тексты',
        source: 'pasted-text',
        content,
        level: analyzeBookLevel(content).level,
        addedAt: existing?.addedAt ?? Date.now(),
        totalPages,
        fileSizeKb: Math.max(1, Math.round(new Blob([content.flatMap(c => c.paragraphs).join('\n')]).size / 1024)),
      };
      const previousProgress = existing?.id !== undefined ? await getProgress(existing.id) : undefined;
      const id = await saveBook(book);
      if (previousProgress) await saveProgress({ ...previousProgress, percentComplete: Math.min(100, previousProgress.percentComplete * (existing?.totalPages ?? totalPages) / totalPages) });
      setShowTextForm(false);
      setPastedText(''); setTextTitle(''); setChapterTitle(''); setTargetId('');
      setTab('texts');
      if (openReader) navigate(`/reader/${id}`);
      else await loadBooks();
    } catch (err) {
      console.error(err);
      setError('Не удалось сохранить текст. Вставленный текст не удалён.');
    } finally { setSavingText(false); }
  };

  const handleDelete = async (id: number) => {
    await deleteBook(id);
    await loadBooks();
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="library-page relative min-h-[100dvh] p-5 sm:p-8 lg:p-12 max-w-[1500px] mx-auto"
      style={{ '--library-photo': `url(${backgroundUrl})` } as React.CSSProperties}
    >
      <div className="absolute -top-24 -right-28 w-80 h-80 rounded-full bg-accent/25 blur-3xl pointer-events-none" />

      <div className="relative mb-10 flex flex-col xl:flex-row xl:items-end justify-between gap-7">
        <div className="max-w-2xl">
          <h1
            data-testid="text-library-title"
            className="font-editorial text-4xl sm:text-5xl font-semibold tracking-[-.04em] library-copy leading-[.98]"
          >
            Книги, к которым<br />
            <em className="library-copy not-italic">хочется вернуться</em>
          </h1>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {uploading && (
            <span
              data-testid="status-uploading"
              className="text-sm text-primary animate-pulse font-medium flex items-center gap-2"
            >
              <BookOpen size={16} />
              Добавляем книгу…
            </span>
          )}

          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            data-testid="button-add-book"
            className="flex items-center gap-2 bg-primary text-white px-5 py-3 rounded-xl font-semibold hover:bg-primary/90 transition-colors shadow-[0_8px_18px_hsl(var(--primary)/.22)] disabled:opacity-60"
          >
            <Plus size={18} />
            Добавить книгу
          </button>

          <input
            data-testid="input-book-upload"
            ref={fileInputRef}
            type="file"
            accept=".epub,.fb2"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && handleFileUpload(e.target.files[0])}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mb-5">
        <button type="button" onClick={() => setTab('books')} className={`px-5 py-3 rounded-xl font-semibold ${tab === 'books' ? 'bg-primary text-white' : 'bg-card text-foreground'}`}>Книги</button>
        <button type="button" onClick={() => setTab('texts')} className={`px-5 py-3 rounded-xl font-semibold ${tab === 'texts' ? 'bg-primary text-white' : 'bg-card text-foreground'}`}>Мои тексты</button>
        <button type="button" onClick={() => { setTab('texts'); setShowTextForm(true); }} className="flex items-center gap-2 px-5 py-3 rounded-xl bg-card text-foreground font-semibold"><Plus size={18} /> Вставить текст</button>
      </div>
      {tab === 'texts' && showTextForm && (
        <div className="mb-6 bg-card text-foreground rounded-2xl p-4 sm:p-6 space-y-4 shadow-lg">
          <div className="flex justify-between items-center"><h2 className="text-xl font-semibold">Добавить текст</h2><button type="button" disabled={savingText} onClick={() => setShowTextForm(false)} className="p-3 text-xl" aria-label="Закрыть">×</button></div>
          <label className="block text-sm font-medium">Книга<select value={targetId} onChange={e => setTargetId(e.target.value)} className="block mt-1 w-full rounded-xl border bg-background p-3 text-base"><option value="">Новая книга</option>{books.filter(i => isText(i.book)).map(i => <option key={i.book.id} value={i.book.id}>{i.book.title}</option>)}</select></label>
          {!targetId && <label className="block text-sm font-medium">Название книги<input value={textTitle} onChange={e => setTextTitle(e.target.value)} placeholder="Название" className="block mt-1 w-full rounded-xl border bg-background p-3 text-base" /></label>}
          <label className="block text-sm font-medium">Название главы (необязательно)<input value={chapterTitle} onChange={e => setChapterTitle(e.target.value)} placeholder="Chapter 1" className="block mt-1 w-full rounded-xl border bg-background p-3 text-base" /></label>
          <label className="block text-sm font-medium">Текст<textarea value={pastedText} onChange={e => setPastedText(e.target.value)} placeholder="Вставь сюда готовый английский текст" className="block mt-1 w-full min-h-[240px] rounded-xl border bg-background p-3 text-base resize-y" /></label>
          <div className="flex flex-wrap gap-2"><button type="button" disabled={savingText || !pastedText.trim() || (!targetId && !textTitle.trim())} onClick={() => handleSaveText(true)} className="bg-primary text-white rounded-xl px-5 py-3 font-semibold disabled:opacity-50">Сохранить и читать</button><button type="button" disabled={savingText || !pastedText.trim() || (!targetId && !textTitle.trim())} onClick={() => handleSaveText(false)} className="bg-secondary text-secondary-foreground rounded-xl px-5 py-3 font-semibold disabled:opacity-50">Сохранить</button></div>
        </div>
      )}
      <div className="flex flex-wrap gap-3 mb-6">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/55 border border-black/10 px-3.5 py-2 text-xs library-copy shadow-sm">
          <BookOpen size={14} />
          <span data-testid="text-library-count">
            {visibleBooks.length} {tab === 'texts' ? '— мои тексты' : '— книги'}
          </span>
        </div>
      </div>

      {error && (
        <div
          data-testid="status-library-error"
          className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-destructive/25 bg-destructive/8 px-4 py-3 text-sm text-destructive"
        >
          <span>{error}</span>
          <button
            data-testid="button-retry-library"
            onClick={loadBooks}
            className="flex items-center gap-1 font-semibold"
          >
            <RefreshCw size={14} />
            Повторить
          </button>
        </div>
      )}

      {loading ? (
        <div className="book-grid">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="book-grid-skeleton">
              <div className="w-full rounded-[14px] bg-muted/70 animate-pulse aspect-[2/3.05]" />
            </div>
          ))}
        </div>
      ) : visibleBooks.length > 0 ? (
        <AnimatePresence>
          <div className="book-grid">
            {visibleBooks.map((item, idx) => (
              <motion.div
                key={item.book.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ delay: idx * 0.04 }}
                className="min-w-0"
              >
                <BookCard
                  book={item.book}
                  progress={item.progress}
                  onDelete={handleDelete}
                />

                <ReadingDifficulty value={item.analysis.readingDifficulty} />

              </motion.div>
            ))}
          </div>
        </AnimatePresence>
      ) : tab === 'texts' ? (
        <div className="rounded-2xl bg-card/90 p-8 text-center text-foreground">Здесь будут твои тексты. Нажми «Вставить текст», чтобы добавить первую главу.</div>
      ) : (
        <div className="flex flex-col items-center justify-center py-20 px-6 text-center rounded-2xl border border-dashed border-primary/30 bg-card/55">
          <div className="w-24 h-24 bg-secondary/60 rounded-[28px] rotate-[-4deg] flex items-center justify-center text-primary mb-5 shadow-sm">
            <BookIcon size={40} />
          </div>

          <h2
            data-testid="text-library-empty-title"
            className="font-editorial text-3xl font-semibold text-foreground mb-2"
          >
            Начните свою полку
          </h2>

          <p className="text-muted-foreground max-w-sm mb-6">
            Загрузите книгу в формате EPUB или FB2, чтобы начать читать и собирать новые слова.
          </p>

          <button
            data-testid="button-add-first-book"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-2 bg-primary text-primary-foreground px-6 py-3 rounded-full font-medium hover:bg-primary/90 transition-colors shadow"
          >
            <Plus size={18} />
            Добавить первую книгу
          </button>
        </div>
      )}
    </motion.div>
  );
}