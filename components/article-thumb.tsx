// The article's picture, small, next to its name. Shopify image links take a width, so the phone loads a thumbnail,
// not the full picture. A design with no picture gets an empty box of the same size, so the names stay lined up.
export function ArticleThumb({ src, size = 40 }: { src?: string | null; size?: number }) {
  const px = { width: size, height: size };
  if (!src) return <span aria-hidden className="shrink-0 rounded-md bg-muted" style={px} />;
  const url = `${src}${src.includes("?") ? "&" : "?"}width=${size * 3}`;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" loading="lazy" width={size} height={size} className="shrink-0 rounded-md bg-muted object-cover" style={px} />;
}
