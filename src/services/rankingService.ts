import { calculateDealMetrics } from './dealMetrics';
import { restorePublishedHistory } from './historyArchiveService';
import { activeMembershipCondition, fromLatestRun, inActiveWishlist } from './activity';
import { priceExpiresAt } from './priceValidity.cjs';
import { and, asc, desc, eq, getTableColumns, inArray } from 'drizzle-orm';
import { db } from '../db/client';
import { books, priceSnapshots, wishlistBooks, wishlists } from '../db/schema';

export type RankedBookDeal = {
  bookId: number;
  title: string;
  author: string | null;
  productUrl: string | null;
  imageUrl: string | null;
  currency: string;
  currentListPrice: number | null;
  currentDiscountedPrice: number | null;
  currentDiscountPercent: number | null;
  previousDiscountedPrice: number | null;
  historicalMinDiscountedPrice: number | null;
  dropVsPrevious: number | null;
  savingsVsPreviousPercent: number | null;
  isHistoricalLow: boolean;
  isNewHistoricalLow: boolean;
  hasHighDiscount: boolean;
  looksLikeInflatedBasePrice: boolean;
  dealScore: number;
  priceExpiresAt: number;
};

type SnapshotRow = {
  id: number;
  bookId: number;
  listPrice: number | null;
  discountedPrice: number | null;
  discountPercent: number | null;
  currency: string;
  scrapedAt: string;
  fromLatestRun: boolean;
};

type RankedBookSource = {
  id: number;
  title: string;
  author: string | null;
  productUrl: string | null;
  imageUrl: string | null;
};

export async function getDealRanking(): Promise<RankedBookDeal[]> {
  await restorePublishedHistory();
  const allBooks = await db
    .select({
      id: books.id,
      title: books.title,
      author: books.author,
      productUrl: books.productUrl,
      imageUrl: books.imageUrl,
    })
    .from(books)
    .where(inActiveWishlist())
    .orderBy(asc(books.title));

  return buildRanking(allBooks);
}

export async function getDealRankingByWishlist(wishlistId: number, mode: 'offers' | 'history' = 'offers'): Promise<RankedBookDeal[]> {
  await restorePublishedHistory();
  const wishlistLinkedBooks = await db
    .select({
      id: books.id,
      title: books.title,
      author: books.author,
      productUrl: books.productUrl,
      imageUrl: books.imageUrl,
    })
    .from(wishlistBooks)
    .innerJoin(books, eq(books.id, wishlistBooks.bookId))
    .innerJoin(wishlists, eq(wishlists.id, wishlistBooks.wishlistId))
    .where(and(eq(wishlistBooks.wishlistId, wishlistId), activeMembershipCondition()))
    .orderBy(asc(books.title));

  return buildRanking(wishlistLinkedBooks, mode);
}

async function buildRanking(bookList: RankedBookSource[], mode: 'offers' | 'history' = 'offers'): Promise<RankedBookDeal[]> {
  const ranking: RankedBookDeal[] = [];

  const historyByBook = new Map<number, SnapshotRow[]>();
  for (let offset = 0; offset < bookList.length; offset += 500) {
    const ids = bookList.slice(offset, offset + 500).map(book => book.id);
    const rows = await db.select({ ...getTableColumns(priceSnapshots), fromLatestRun }).from(priceSnapshots).where(inArray(priceSnapshots.bookId, ids))
      .orderBy(desc(priceSnapshots.scrapedAt), desc(priceSnapshots.id));
    for (const row of rows) {
      const history = historyByBook.get(row.bookId) ?? [];
      history.push(row);
      historyByBook.set(row.bookId, history);
    }
  }
  for (const book of bookList) {
    const snapshots = historyByBook.get(book.id) ?? [];
    if (snapshots.length === 0) continue;

    const current = snapshots[0];
    const expiresAt = priceExpiresAt(current);
    if (!expiresAt && mode === 'offers') continue;
    const previous = snapshots[1] ?? null;

    const metrics = calculateDealMetrics(current, previous, snapshots.slice(1).map(row => row.discountedPrice));

    ranking.push({
      bookId: book.id,
      title: book.title,
      author: book.author,
      productUrl: book.productUrl,
      imageUrl: book.imageUrl,
      currency: current.currency,
      currentListPrice: current.listPrice,
      currentDiscountedPrice: current.discountedPrice,
      currentDiscountPercent: current.discountPercent,
      ...metrics,
      priceExpiresAt: expiresAt,
    });
  }

  return ranking.sort((a, b) => b.dealScore - a.dealScore);
}
