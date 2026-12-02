// allto: Present is the consultation editor without the consultation (?mode=present): this page sends you there,
// keeping any address hash. See public/consultation/index.html (PRESENTING).
const to = new URL('../consultation/index.html', location.href);
to.search = '?mode=present';
to.hash = location.hash;
location.replace(to.href);
