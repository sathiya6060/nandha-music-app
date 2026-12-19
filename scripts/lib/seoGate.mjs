// Cloudflare Pages adds `X-Robots-Tag: noindex` to every preview deployment
// (<hash-or-branch>.nandhamusic.pages.dev) so previews never get indexed.
// That platform header must not fail the public-pages-indexable check, but
// only on our own preview hosts: production (nandhamusic.pages.dev and the
// custom domain) stays strict, and a meta noindex in the HTML fails anywhere.
export function isCloudflarePreviewHost(hostname = '') {
  const host = String(hostname).toLowerCase().replace(/\.$/, '');
  return host.endsWith('.nandhamusic.pages.dev');
}

export function isPublicPagesIndexable({ hostname = '', xRobotsTag = '', html = '' } = {}) {
  if (String(html).includes('content="noindex"')) return false;
  if (/noindex/i.test(xRobotsTag || '') && !isCloudflarePreviewHost(hostname)) return false;
  return true;
}
