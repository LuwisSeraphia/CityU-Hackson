import { MiniMeAvatarStore } from './MiniMeAvatarStore.js';
import {
  connectWorkflow,
  disconnectWorkflow,
  executeWorkflow,
  pruneInvalidEdges,
  topologicalSort,
  validateWorkflow,
} from './MiniMeWorkflowEngine.js';
import { portLabel, workflowModules } from './MiniMeWorkflowNodes.js';

export {
  connectWorkflow,
  disconnectWorkflow,
  executeWorkflow,
  portLabel,
  pruneInvalidEdges,
  topologicalSort,
  validateWorkflow,
  workflowModules,
};

export function saveWorkflow(task, graph) {
  const store = new MiniMeAvatarStore();
  store.saveWorkflow(task, graph);
}

export function loadWorkflow(task) {
  const store = new MiniMeAvatarStore();
  return structuredClone(store.get(task)?.workflow ?? { nodes: [], edges: [] });
}

export async function runWorkflow(graph, cards, context, options = {}) {
  return executeWorkflow(graph, {
    context,
    services: {
      cards: {
        list: demo => cards.list(demo),
        forAvatar: (_avatar, demo) => cards.list(demo),
        locateParagraphs: (docId, kw, limit) => cards.locateParagraphs(docId, kw, limit),
        saveCard: payload => cards.saveCard?.(payload) ?? payload,
      },
      ...options.services,
    },
    ...options,
  });
}
