const account = new stores.AccountStore(kernel);
stores.root.mount(Path.from('/account'), account);

const group = new stores.GroupStore(kernel);
stores.root.mount(Path.from('/group'), group);

return 'mounted';
