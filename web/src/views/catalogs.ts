import { catalogs, catalogIds, type CatalogId, type CatalogVersion } from '../catalogs';
import { client } from '../client';
import { href } from '../router';
import { state } from '../state';
import { clear, h } from '../ui/h';
import { fmt, footer, page, topBar } from '../ui/shell';

function external(url: string, label: string) {
  return h('a', { href: url, target: '_blank', rel: 'noopener' }, label);
}

/** The publisher's attribution, followed by a link to its page for the catalog. */
function credit(info: (typeof catalogs)[CatalogId]) {
  return [info.attribution, ' ', external(info.source, info.source)];
}

export async function catalogsView() {
  const installed = await client.catalogVersions();
  const main = h('main', { id: 'main', class: 'catalog-main' },
    h('h1', { tabindex: '-1' }, 'Reference catalogs'),
    h('p', { class: 'hint' }, 'Download a catalog to include it in search. Icdex stores the data and searches it on this device.'),
    h('div', { class: 'catalog-grid' }, catalogIds.map((id) => catalogCard(id, installed.find((item) => item.id === id)))),
  );
  return { el: page('catalog-page', topBar(), main, footer(state.manifest)), title: 'Reference catalogs - Icdex' };
}

function catalogCard(id: CatalogId, initial?: CatalogVersion) {
  const info = catalogs[id];
  const actions = h('div', { class: 'catalog-actions' });
  const status = h('p', { class: 'hint', role: 'status' });
  const section = h('section', { class: 'card catalog-card', 'aria-label': info.name },
    h('h2', null, info.name),
    h('p', { class: 'catalog-title' }, info.title),
    h('p', null, info.description),
    status,
    actions,
    id === 'icdo' ? h('p', { class: 'hint catalog-credit' }, credit(info)) : null,
    h('p', { class: 'catalog-source' }, external(info.source, id === 'icdo' ? 'Download from IARC' : 'Source'), ' · ', external(info.terms, info.license)),
  );
  let current = initial;
  let running = false;
  // ICD-O-4 can be downloaded only where the site has a copy.
  let downloadable = id !== 'icdo';

  async function run(message: string, action: () => Promise<void>) {
    if (running) return;
    running = true;
    for (const control of actions.querySelectorAll('button, input')) (control as HTMLInputElement).disabled = true;
    status.textContent = message;
    status.setAttribute('role', 'status');
    let error: string | undefined;
    try {
      await action();
      current = (await client.catalogVersions()).find((item) => item.id === id);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      running = false;
      draw();
      if (error) {
        status.textContent = error;
        status.setAttribute('role', 'alert');
      }
    }
  }

  function draw() {
    clear(actions);
    status.setAttribute('role', 'status');
    status.textContent = current
      ? `Available offline · ${fmt(current.entries)} entries · ${current.release}`
      : 'Available to ' + (downloadable ? 'download' : 'import');
    if (id === 'icdo') {
      if (downloadable && !current) {
        actions.append(h('button', {
          type: 'button', class: 'btn small',
          onClick: () => {
            state.oncology = client.installOncology(true);
            awaitOncology();
          },
        }, 'Download'));
      }
      const file = h('input', { type: 'file', accept: '.zip,.xlsx', 'aria-label': 'Import ICD-O-4 file' });
      file.addEventListener('change', () => {
        const selected = file.files?.[0];
        if (selected) void run('Reading the IARC file…', () => client.importCatalog(selected));
      });
      actions.append(file);
    } else {
      actions.append(h('button', {
        type: 'button', class: 'btn small',
        onClick: () => void run('Downloading and verifying data…', () => client.installCatalog(id)),
      }, current ? 'Check for update' : 'Download'));
    }
    if (current) {
      actions.append(
        h('a', { href: href.search('', 1, id) }, 'Search this catalog'),
        h('button', { type: 'button', class: 'btn small', onClick: () => void remove() }, 'Remove'),
      );
    }
  }

  async function remove() {
    await run('Removing data…', () => client.removeCatalog(id));
    if (id !== 'icdo' || current) return;
    state.oncology = client.installOncology(); // does not install after a removal: finds out if the site has a copy
    awaitOncology();
  }

  function awaitOncology() {
    void run('Downloading and verifying data…', async () => {
      downloadable = true;
      downloadable = (await state.oncology) !== 'unavailable';
    });
  }

  draw();
  if (id === 'icdo' && !current) awaitOncology();
  return section;
}

export async function catalogEntryView(id: CatalogId, key: string) {
  const info = catalogs[id];
  const result = await client.catalogDetail(id, key);
  if (!result) {
    const main = h('main', { id: 'main', class: 'code-main' },
      h('h1', { tabindex: '-1' }, 'Catalog entry unavailable'),
      h('p', null, 'Open ', h('a', { href: href.catalogs() }, 'Reference catalogs'), ` to check the ${info.name} dataset on this device.`),
    );
    return { el: page('catalog-page', topBar(), main, footer(state.manifest)), title: 'Catalog entry unavailable - Icdex' };
  }
  const { entry, fields, related, uri } = result;
  const link = (item: { key: string; code: string; title: string }) =>
    h('a', { href: href.catalog(id, item.key) }, item.code ? `${item.code} ${item.title}` : item.title);

  const main = h('main', { id: 'main', class: 'code-main catalog-entry' },
    h('nav', { class: 'crumbs', 'aria-label': 'Classification path' },
      h('ol', null, h('li', null, h('a', { href: href.search('', 1, id) }, info.name)), entry.path.map((item) => h('li', null, link(item)))),
    ),
    h('div', { class: 'code-head' },
      entry.code ? h('span', { class: 'chip big' }, entry.code) : null,
      h('h1', { tabindex: '-1' }, entry.title),
      h('p', { class: 'links' }, external(info.source, `Open ${info.name} source`)),
    ),
    entry.definition ? h('section', { class: 'def' }, h('h2', null, 'Definition'), h('p', null, entry.definition)) : null,
    related.length ? h('section', { class: 'related', 'aria-label': 'ICD-11 cross-references' },
      h('h2', null, 'ICD-11 cross-references'),
      h('p', { class: 'hint' }, id === 'medicines' ? 'Indication codes published by WHO eEML.' : 'Entries with the same WHO Foundation identifier.'),
      h('ul', { class: 'rels' }, related.map((item) => h('li', { class: 'rel' }, h('a', { href: href.code(item.key) }, `${item.code} ${item.title}`)))),
    ) : null,
    fields.length ? h('section', { class: 'related' }, h('h2', null, id === 'medicines' ? 'WHO-listed indications and formulations' : 'Source notes'),
      h('dl', { class: 'catalog-fields' }, fields.map((item) => [h('dt', null, item.label), h('dd', { class: 'pre' }, item.text)])),
    ) : null,
    id !== 'medicines' && entry.indexTerms.length ? h('section', null, h('h2', null, 'Index terms'),
      h('ul', { class: 'terms' }, entry.indexTerms.map((term) => h('li', null, term))),
    ) : null,
    entry.children.items.length ? h('details', { class: 'catalog-children' }, h('summary', null, `Children (${fmt(entry.children.total)})`),
      h('ul', { class: 'rels' }, entry.children.items.map((item) => h('li', { class: 'rel' }, link(item)))),
      entry.children.total > entry.children.items.length ? h('p', { class: 'hint' }, `Showing the first ${fmt(entry.children.items.length)} entries. Use search to find others.`) : null,
    ) : null,
    uri ? h('p', { class: 'catalog-uri' }, 'WHO URI ', h('code', { class: 'uri' }, uri)) : null,
    h('p', { class: 'hint catalog-attribution' }, credit(info), ' ', external(info.terms, info.license)),
  );
  return { el: page('catalog-page', topBar(), main, footer(state.manifest)), title: `${entry.title} - ${info.name} - Icdex` };
}
