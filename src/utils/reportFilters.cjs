function filterAndSortBooks(books, options) {
  const normalize = value => value.toLocaleLowerCase('es-MX').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const query = normalize(options.query || '');
  const sort = options.sort || 'title';
  const price = options.price || 'all';
  const candidates = books.filter(book => normalize(book.title).includes(query) &&
    (sort !== 'wishlist_active' || book.isActive) && (sort !== 'wishlist_inactive' || !book.isActive));
  const now = Date.now();
  const current = book => book.isActive && book.priceExpiresAt > now && Number.isFinite(book.price) && book.price > 0;
  const prices = candidates.filter(current).map(book => book.price);
  const minimum = prices.length ? Math.min(...prices) : null;
  return candidates.filter(book => {
    if (price === 'all') return true;
    if (!current(book)) return false;
    if (price === 'historical_low') return book.isHistoricalLow;
    if (price === 'current_min') return minimum !== null && book.price === minimum;
    return book.price !== null && book.price < Number(price);
  }).sort((a, b) => {
    if (sort === 'price_asc' || sort === 'discount_desc') {
      if (current(a) !== current(b)) return current(a) ? -1 : 1;
      if (!current(a)) return a.title.localeCompare(b.title, 'es');
    }
    if (sort === 'discount_desc' && a.discount !== b.discount) return (b.discount ?? -Infinity) - (a.discount ?? -Infinity);
    if (sort === 'price_asc' && a.price !== b.price) return (a.price ?? Infinity) - (b.price ?? Infinity);
    return a.title.localeCompare(b.title, 'es');
  });
}
module.exports = { filterAndSortBooks };
