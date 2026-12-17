/** Public file under Vite's base: `./` locally, `/grok/` on GitHub Pages. */
export function assetUrl(path: string): string {
  const relative = path.replace(/^\/+/, '');
  return `${import.meta.env.BASE_URL}${relative}`;
}
