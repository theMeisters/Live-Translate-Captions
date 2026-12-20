/** Single source of truth for HACHI Archive origins and hostnames (service worker). */
export const ARCHIVE_ORIGINS = ["https://hachi-archive-library.dusky-vale-6586.chatgpt.site", "https://hachi-archive-lab.dusky-vale-6586.chatgpt.site", "https://hachi-archive.pages.dev", "https://hachi-archive-lab.hachitayaa.workers.dev"];
export const ARCHIVE_HOSTS = ["hachi-archive-library.dusky-vale-6586.chatgpt.site", "hachi-archive-lab.dusky-vale-6586.chatgpt.site", "hachi-archive.pages.dev", "hachi-archive-lab.hachitayaa.workers.dev", "127.0.0.1", "localhost"];
export const isArchiveOrigin = (url) => {
  try { return ARCHIVE_ORIGINS.includes(new URL(url).origin); } catch { return false; }
};
export const isArchiveHost = (hostname) => ARCHIVE_HOSTS.includes(hostname);
