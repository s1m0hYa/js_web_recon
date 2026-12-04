function duplicateReferences() {
  fetch("twice.json");
  fetch("twice.json");
}

function concreteVariations() {
  fetch("/concrete?key=B&key=A&q=%2F");
  fetch("/concrete?key=A&key=B&q=%2F");
  fetch("/concrete?key=B&key=A&q=%2f");
  fetch("/unique-segment");
  fetch("/unique-segment/");
}

function unresolvedReference(sku) {
  return fetch("pending/" + sku);
}

function axiosDeclarations() {
  const client = axios.create({baseURL: "/catalog/"});
  return client.get("entries?lang=ko");
}
//# sourceMappingURL=patterns.js.map
