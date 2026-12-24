for (const value of ['/account', '/group']) {
  const prefix = Path.from(value);
  if (prefix === undefined) continue;

  const store = stores.root.get(prefix);
  if (store === undefined) continue;

  stores.root.unmount(prefix);
  if (typeof store.dispose === 'function') store.dispose();
}

return 'unmounted';
