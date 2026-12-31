// A small Shopify store in memory, for tests only. No request leaves the computer. It answers the queries and changes this
// app sends, and it can be told to refuse a change, to accept one and not do it, or to answer with an error after doing it.

type Media = { id: string; alt: string | null; mediaContentType: string };
export type FakeProduct = {
  id: string;
  title: string;
  handle: string;
  status: string;
  productType: string;
  descriptionHtml: string;
  tags: string[];
  updatedAt: string;
  media: { nodes: Media[] };
  variants: { nodes: { id: string; title: string; barcode: string | null; price: string; compareAtPrice: string | null }[] };
  online: boolean;
  metafields: { namespace: string; key: string; value: string }[];
};

export type FakeFile = { id: string; alt: string; fileStatus: string; image: { url: string; width: number; height: number } | null };
export type FakePage = { id: string; title: string; handle: string; isPublished: boolean; body: string };

export const store = {
  products: new Map<string, FakeProduct>(),
  files: new Map<string, FakeFile>(),
  pages: [] as FakePage[],
  /** the categories: their products in order */
  collections: new Map<string, { title: string; sortOrder: string; order: string[] }>(),
  /** what the next uploaded picture turns out to be */
  nextFile: { status: "READY", width: 1000, height: 1500 },
  /** set by the fake file address: the name of the last file sent */
  sentFile: "",
  scopes: [] as string[],
  /** every change sent, in order */
  sent: [] as string[],
  /** change name -> what goes wrong */
  fail: new Map<string, "refuse" | "ignore" | "error-after" | "error">(),
  /** called before each change is applied: lets a test start a second press in the middle of the first */
  during: null as null | ((name: string) => Promise<void> | void),
  clock: 0,
  /** the size charts cannot be read */
  chartsDown: false,
};
const chartOf = (p: FakeProduct) => p.metafields.find((m) => m.key === "size_chart") ?? null;
export const ALL_SCOPES = ["read_products", "write_products", "read_publications", "write_publications", "read_files", "write_files", "read_content", "write_content"];

export function resetStore() {
  store.products.clear();
  store.files.clear();
  store.pages = [];
  store.collections.clear();
  store.nextFile = { status: "READY", width: 1000, height: 1500 };
  store.sentFile = "";
  store.scopes = [...ALL_SCOPES];
  store.sent = [];
  store.fail.clear();
  store.during = null;
  store.clock = 0;
  store.chartsDown = false;
}
const tick = (p: FakeProduct) => (p.updatedAt = `t${++store.clock}`);

export function addProduct(id: string, over: Partial<FakeProduct> = {}): FakeProduct {
  const gid = `gid://shopify/Product/${id}`;
  const p: FakeProduct = {
    id: gid,
    title: `Product ${id}`,
    handle: `product-${id}`,
    status: "DRAFT",
    productType: "Trunks",
    descriptionHtml: "",
    tags: [],
    updatedAt: "",
    media: { nodes: [{ id: `gid://shopify/MediaImage/${id}1`, alt: "", mediaContentType: "IMAGE" }] },
    variants: { nodes: [{ id: `v${id}`, title: "M", barcode: `10000${id}`.slice(-7), price: "1490.00", compareAtPrice: null }] },
    online: false,
    metafields: [],
    ...over,
  };
  tick(p);
  store.products.set(gid, p);
  return p;
}

type Vars = Record<string, unknown>;
const changes: Record<string, (v: Vars) => Record<string, unknown> | void> = {
  fileUpdate: (v) => {
    for (const f of v.f as { id: string; referencesToAdd?: string[]; referencesToRemove?: string[] }[]) {
      for (const id of f.referencesToAdd ?? []) {
        const p = store.products.get(id)!;
        p.media.nodes.push({ id: f.id, alt: store.files.get(f.id)?.alt ?? "", mediaContentType: "IMAGE" });
        tick(p);
      }
      for (const id of f.referencesToRemove ?? []) {
        const p = store.products.get(id)!;
        p.media.nodes = p.media.nodes.filter((m) => m.id !== f.id);
        tick(p);
      }
    }
    for (const f of v.f as { id: string; alt?: string }[]) for (const p of store.products.values()) for (const m of p.media.nodes) if (m.id === f.id && f.alt !== undefined) { m.alt = f.alt; tick(p); }
  },
  productUpdate: (v) => {
    const { id, status } = v.p as { id: string; status: string };
    const p = store.products.get(id)!;
    p.status = status;
    tick(p);
  },
  publishablePublish: (v) => void (store.products.get(v.id as string)!.online = true),
  publishableUnpublish: (v) => void (store.products.get(v.id as string)!.online = false),
  productDelete: (v) => void store.products.delete((v.i as { id: string }).id),
  productCreate: (v) => {
    const i = v.p as Vars & { title: string };
    const p = addProduct(`9${store.products.size}`, { title: i.title, status: i.status as string, productType: i.productType as string, tags: i.tags as string[], descriptionHtml: i.descriptionHtml as string, metafields: i.metafields as FakeProduct["metafields"], media: { nodes: [] } });
    p.handle = i.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    p.variants.nodes = [{ id: "first", title: "Default", barcode: null, price: "0.00", compareAtPrice: null }];
    return { product: { id: p.id, handle: p.handle, variants: { nodes: [{ id: "first" }] } } };
  },
  stagedUploadsCreate: (v) => {
    store.sentFile = (v.i as { filename: string }[])[0].filename;
    return { stagedTargets: [{ url: "https://upload.example/file", resourceUrl: `https://upload.example/${store.sentFile}`, parameters: [{ name: "key", value: "k" }] }] };
  },
  fileCreate: (v) => ({
    files: (v.f as { alt: string }[]).map((f) => {
      const id = `gid://shopify/MediaImage/f${store.files.size + 1}`;
      const { status, width, height } = store.nextFile;
      store.files.set(id, { id, alt: f.alt, fileStatus: status, image: status === "READY" ? { url: `https://cdn.shopify.com/s/files/1/0011/4992/7436/files/${store.sentFile}?v=${900 + store.files.size}`, width, height } : null });
      return { id };
    }),
  }),
  collectionReorderProducts: (v) => {
    const list = store.collections.get(v.id as string)!.order;
    for (const m of v.m as { id: string; newPosition: string }[]) {
      list.splice(list.indexOf(m.id), 1);
      list.splice(Number(m.newPosition), 0, m.id);
    }
    return { job: { id: "gid://shopify/Job/1", done: false } };
  },
  pageUpdate: (v) => void (store.pages.find((p) => p.id === v.id)!.body = (v.p as { body: string }).body),
  productVariantsBulkCreate: (v) => setSizes(v),
  productVariantsBulkUpdate: (v) => setSizes(v),
};
function setSizes(v: Vars) {
  const p = store.products.get(v.id as string)!;
  p.variants.nodes = (v.v as { barcode: string; price: string; compareAtPrice?: string }[]).map((x, i) => ({ id: `n${i}`, title: "", barcode: x.barcode, price: Number(x.price).toFixed(2), compareAtPrice: x.compareAtPrice ? Number(x.compareAtPrice).toFixed(2) : null }));
}

export const fakeShopify = {
  shopifyConfigured: () => true,
  shopifySend: async (query: string, vars: Vars = {}) => {
    const name = /\{(\w+)\(/.exec(query)![1];
    store.sent.push(name);
    await store.during?.(name);
    const how = store.fail.get(name);
    if (how === "refuse") return { [name]: { userErrors: [{ field: null, message: `${name} was refused` }] } };
    if (how === "error") throw new Error("Shopify did not answer");
    const out = how === "ignore" ? {} : structuredClone(changes[name](vars) ?? {});
    if (how === "error-after") throw new Error("Shopify did not answer");
    return { [name]: { ...out, userErrors: [] } };
  },
  shopifyGraph: async (query: string, vars: Vars = {}) => {
    if (/accessScopes/.test(query)) return { currentAppInstallation: { accessScopes: store.scopes.map((handle) => ({ handle })) } };
    if (/publications\(/.test(query)) return { publications: { nodes: [{ id: "gid://shopify/Publication/1", name: "Online Store" }] } };
    if (/collection\(id:/.test(query)) {
      const c = store.collections.get(vars.id as string);
      return structuredClone({ collection: c ? { title: c.title, sortOrder: c.sortOrder, products: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: c.order.map((id) => ({ id })) } } : null });
    }
    if (/job\(id:/.test(query)) return { job: { done: true } };
    if (/node\(id:/.test(query)) return structuredClone({ node: store.files.get(vars.id as string) ?? null });
    if (/pages\(/.test(query)) return structuredClone({ pages: { nodes: store.pages } });
    if (/product\(id:/.test(query)) {
      const p = store.products.get(vars.id as string);
      return structuredClone({ product: p ? { ...p, sizeChart: chartOf(p), publishedOnPublication: p.online } : null });
    }
    if (/nodes\(ids:/.test(query)) {
      return structuredClone({ nodes: (vars.ids as string[]).map((id) => store.products.get(id)).map((p) => (p ? { ...p, media: { nodes: p.media.nodes.map((m) => ({ id: m.id, image: { url: `https://cdn.shopify.com/${m.id}` } })) } } : null)) });
    }
    if (/shop\{/.test(query)) return { shop: { productTypes: { nodes: ["Trunks", "Socks"] }, productTags: { nodes: ["boxer"] } } };
    if (/products\(first:250/.test(query)) {
      if (store.chartsDown && /sizeChart/.test(query)) throw new Error("Shopify did not answer");
      return structuredClone({ products: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [...store.products.values()].map((p) => ({ tags: p.tags, productType: p.productType, sizeChart: chartOf(p) })) } });
    }
    if (/products\(first:50/.test(query)) return { products: { nodes: [...store.products.values()].map((p) => ({ title: p.title, status: p.status })) } };
    if (/productVariants\(/.test(query)) return { productVariants: { nodes: [] } };
    throw new Error(`fake-shopify: no answer for ${query.slice(0, 60)}`);
  },
};
