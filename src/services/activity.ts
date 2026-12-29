import { and, eq, sql } from 'drizzle-orm';
import { books, priceSnapshots, wishlistBooks, wishlists } from '../db/schema';
import { latestRunSql } from './priceValidity.cjs';

export const fromLatestRun = sql<boolean>`${priceSnapshots.runId} = (${sql.raw(latestRunSql)})`.mapWith(Boolean);

export function inActiveWishlist() {
  return sql`EXISTS (SELECT 1 FROM ${wishlistBooks}
    INNER JOIN ${wishlists} ON ${wishlists.id} = ${wishlistBooks.wishlistId}
    WHERE ${wishlistBooks.bookId} = ${books.id} AND ${activeMembershipCondition()})`;
}

export function activeBookCondition() {
  return and(eq(books.isActive, true), sql`julianday(${books.lastSeenAt}) > julianday('now', '-7 days')`);
}

export function activeMembershipCondition() {
  return and(activeBookCondition(), eq(wishlistBooks.isActive, true), eq(wishlists.isActive, true),
    sql`julianday(${wishlistBooks.lastSeenAt}) > julianday('now', '-7 days')`);
}
