// Ultrahand starts once the saved project has loaded from the browser's storage (public/shared/allto-store.js).
const store = (window as any).alltoStore;
(store ? store.ready : Promise.resolve()).then(() => import('./main'));
