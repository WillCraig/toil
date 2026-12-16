/**
 * The tab's icon follows the theme: each built-in theme's badge is its favicon
 * (#281), the same in either scheme, and a theme the build doesn't know shows
 * the standard badge, the site's. The page loads with the standard one
 * (index.html links src/favicon.svg), so a browser without script still shows
 * the mark. Changing the icon is a change to the letterhead, which here needs
 * no committee, only a different href.
 */

const STANDARD = new URL('./mark.svg', import.meta.url).href;

/** Each built-in theme's mark, as a URL the build resolves. */
const MARKS: Record<string, string> = {
  crate: new URL('../themes/crate/assets/mark.svg', import.meta.url).href,
  harvest: new URL('../themes/harvest/assets/mark.svg', import.meta.url).href,
  starship: new URL('../themes/starship/assets/mark.svg', import.meta.url).href,
  realm: new URL('../themes/realm/assets/mark.svg', import.meta.url).href,
  sprawl: new URL('../themes/sprawl/assets/mark.svg', import.meta.url).href,
};

/** The favicon URL for a theme: its own mark, or the standard badge. */
export function faviconFor(theme: string): string {
  return MARKS[theme] ?? STANDARD;
}

/** Points the page's icon link at the theme's mark, adding the link if the page has none. */
export function showFavicon(theme: string, doc: Document = document): void {
  let link = doc.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = doc.createElement('link');
    link.rel = 'icon';
    doc.head.append(link);
  }
  link.type = 'image/svg+xml';
  link.href = faviconFor(theme);
}
