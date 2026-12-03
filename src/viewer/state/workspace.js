import { NODE_TYPES, RELATIONS } from "../model/kinds.js";

export function filters() {
  return { nodeTypes: new Set(Object.keys(NODE_TYPES).filter(key => key !== "group")),
    categories: new Set(Object.keys(RELATIONS).filter(key => key !== "collector")),
    run: "", origin: "", relation: "", actor: "", method: "", status: "", observation: "", query: "" };
}

export function workspace() {
  return { model: null, inputFile: null, fileName: "", loadState: "empty", message: "", view: "graph",
    filters: filters(), selected: null, collapsed: new Set(), neighborhood: null,
    tableKind: "node", tablePage: 0, nodeBudget: 36, edgeBudget: 80, listLimit: 10, suggestionIndex: 0 };
}

export function matchesSelection(state, kind, id) {
  return state.selected?.kind === kind && state.selected.id === id;
}
