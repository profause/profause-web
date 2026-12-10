/**
 * Primary navigation (P2-02). One list, used by the header, the mobile menu and the
 * route check in `scripts/verify/routes.mjs` (which reads the links out of the built
 * HTML, so it tests what shipped rather than what this file says).
 */
export interface NavItem {
  readonly href: string;
  readonly label: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { href: '/about', label: 'About' },
  { href: '/projects', label: 'Projects' },
  { href: '/blog', label: 'Blog' },
  { href: '/news', label: 'News' },
  { href: '/search', label: 'Search' },
];

/** True when `pathname` is the item or a route beneath it (`/blog/astro` marks Blog). */
export function isCurrentRoute(pathname: string, href: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  const target = href.replace(/\/+$/, '') || '/';
  if (target === '/') {
    return path === '/';
  }
  return path === target || path.startsWith(`${target}/`);
}
