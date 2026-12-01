/* The public dataset's repository. On GitHub Pages it is read from the address, so a fork points at itself with no configuration. */
function fromPages(): string | null {
  const m = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname);
  const name = location.pathname.split('/').filter(Boolean)[0];
  return m && name && name !== 'app' ? `${m[1]}/${name}` : null;
}
export const REPO: string | null = (import.meta.env.VITE_REPO as string | undefined) || (typeof location === 'undefined' ? null : fromPages());
export const REPO_URL = REPO ? `https://github.com/${REPO}` : null;
export const validRepo = (s: string) => /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(s);
