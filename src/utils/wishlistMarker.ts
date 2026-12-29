export const wishlistMarker = '<span class="wishlist-marker">Fuera de lista</span>';

export const wishlistMarkerStyles = `.book-card--inactive, .book-card.inactive {
      position: relative;
      background: radial-gradient(ellipse 240px 210px at 0 0, #ffdbcc, transparent),
                  linear-gradient(#fff5ee, var(--card) 240px);
      border-color: #f3d1c2;
    }
    .wishlist-marker {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      margin: 0 36px 9px 0;
      color: #ab3924;
      font: 700 13px/1.4 'Trebuchet MS', sans-serif;
    }
    .wishlist-marker::before {
      content: '';
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #ed5a42;
      box-shadow: 0 0 0 4px #ffe1d5;
    }
    .wishlist-marker::after {
      content: '';
      position: absolute;
      top: 0;
      right: 20px;
      width: 31px;
      height: 42px;
      clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%);
      background: linear-gradient(white, white) center 16px / 13px 3px no-repeat,
                  linear-gradient(155deg, #ff7856, #e64238);
    }
    .book-card--inactive .cover, .book-card.inactive .cover {
      box-shadow: 0 8px 16px -5px #70342250;
      transform: rotate(-3deg);
    }
    .book-card--inactive .status-badge--stale, .book-card.inactive .badge.inactive {
      color: var(--muted);
      font: 12px/1.4 'Trebuchet MS', sans-serif;
      padding: 0;
      background: none;
      border: none;
    }`;
