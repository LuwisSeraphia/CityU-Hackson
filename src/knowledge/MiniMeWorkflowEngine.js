import { accepts, moduleOf, portLabel, portsOf, requiredTools } from './MiniMeWorkflowNodes.js';

const LEGACY_PORTS = {
  问题: 'query',
  卡库: 'cards',
  关键词: 'keyword',
  匹配: 'matches',
  卡片: 'cards',
  结果: 'result',
};

export function normalizeEdge(graph, edge) {
  if (!edge || typeof edge !== 'object') return null;
  const from = edge.from;
  const to = edge.to;
  const sourceNode = graph.nodes.find(node => node.id === from);
  const targetNode = graph.nodes.find(node => node.id === to);
  if (!sourceNode || !targetNode) return null;
  const sourcePorts = portsOf(sourceNode).outputs;
  const targetPorts = portsOf(targetNode).inputs;
  const fromPort = edge.fromPort || sourcePorts[0]?.name;
  const rawToPort = edge.toPort || edge.port;
  const toPort = targetPorts.some(item => item.name === rawToPort)
    ? rawToPort
    : LEGACY_PORTS[rawToPort] ?? rawToPort;
  if (!fromPort || !toPort) return null;
  return { id: edge.id || `${from}:${fromPort}->${to}:${toPort}`, from, fromPort, to, toPort };
}

export function reaches(edges, start, target) {
  const visited = new Set();
  const stack = [start];
  while (stack.length) {
    const current = stack.pop();
    if (current === target) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const edge of edges) {
      if (edge.from === current && !visited.has(edge.to)) stack.push(edge.to);
    }
  }
  return false;
}

export function connectWorkflow(graph, fromOrEdge, toArg, toPortArg, fromPortArg) {
  const request = typeof fromOrEdge === 'object' && fromOrEdge !== null
    ? fromOrEdge
    : { from: fromOrEdge, fromPort: fromPortArg, to: toArg, toPort: toPortArg };
  const sourceNode = graph.nodes.find(node => node.id === request.from);
  const targetNode = graph.nodes.find(node => node.id === request.to);
  if (!sourceNode || !targetNode) throw new Error('连线引用的节点不存在。');
  if (sourceNode.id === targetNode.id) throw new Error('节点不能连接到自身。');

  const sourcePorts = portsOf(sourceNode).outputs;
  const targetPorts = portsOf(targetNode).inputs;
  const sourcePort = request.fromPort
    ? sourcePorts.find(item => item.name === request.fromPort)
    : sourcePorts[0];
  const resolvedToPort = targetPorts.some(item => item.name === request.toPort)
    ? request.toPort
    : LEGACY_PORTS[request.toPort] ?? request.toPort;
  const targetPort = targetPorts.find(item => item.name === resolvedToPort);

  if (!sourcePort || !targetPort) throw new Error('端口不存在。');
  if (!accepts(targetPort, sourcePort.type)) {
    throw new Error(`端口类型不匹配：无法将「${portLabel(sourcePort.type)}」连接到「${targetPort.label}」。`);
  }
  if (reaches(graph.edges, targetNode.id, sourceNode.id)) {
    throw new Error('这条连线会形成循环依赖。');
  }

  const normalized = {
    id: `${sourceNode.id}:${sourcePort.name}->${targetNode.id}:${targetPort.name}`,
    from: sourceNode.id,
    fromPort: sourcePort.name,
    to: targetNode.id,
    toPort: targetPort.name,
  };

  if (targetPort.multiple) {
    const duplicate = graph.edges.some(edge =>
      edge.from === normalized.from && (edge.fromPort || sourcePorts[0]?.name) === normalized.fromPort &&
      edge.to === normalized.to && (edge.toPort || edge.port) === normalized.toPort);
    if (!duplicate) graph.edges.push(normalized);
  } else {
    graph.edges = graph.edges.filter(edge => !(edge.to === normalized.to && (edge.toPort || edge.port) === normalized.toPort));
    graph.edges.push(normalized);
  }
  return normalized;
}

export function disconnectWorkflow(graph, to, toPort, from) {
  graph.edges = graph.edges.filter(edge => {
    const port = edge.toPort || edge.port;
    if (edge.to !== to || port !== toPort) return true;
    if (from && edge.from !== from) return true;
    return false;
  });
}

export function pruneInvalidEdges(graph) {
  const valid = [];
  for (const raw of graph.edges ?? []) {
    const edge = normalizeEdge(graph, raw);
    if (!edge) continue;
    const sourceNode = graph.nodes.find(node => node.id === edge.from);
    const targetNode = graph.nodes.find(node => node.id === edge.to);
    const sourcePort = portsOf(sourceNode).outputs.find(item => item.name === edge.fromPort);
    const targetPort = portsOf(targetNode).inputs.find(item => item.name === edge.toPort);
    if (!sourcePort || !targetPort || !accepts(targetPort, sourcePort.type)) continue;
    if (reaches(valid, edge.to, edge.from)) continue;
    valid.push(edge);
  }
  graph.edges = valid;
  return graph;
}

export function topologicalSort(graph) {
  const nodes = graph.nodes ?? [];
  const nodeMap = new Map(nodes.map(node => [node.id, node]));
  const inDegree = new Map(nodes.map(node => [node.id, 0]));
  const outgoing = new Map(nodes.map(node => [node.id, new Set()]));

  for (const raw of graph.edges ?? []) {
    const edge = normalizeEdge(graph, raw);
    if (!edge || !nodeMap.has(edge.from) || !nodeMap.has(edge.to)) continue;
    if (!outgoing.get(edge.from).has(edge.to)) {
      outgoing.get(edge.from).add(edge.to);
      inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
    }
  }

  let queue = nodes.filter(node => inDegree.get(node.id) === 0).map(node => node.id);
  const order = [];
  const levels = [];
  while (queue.length) {
    levels.push([...queue]);
    const next = [];
    for (const id of queue) {
      order.push(id);
      for (const target of outgoing.get(id)) {
        const remaining = inDegree.get(target) - 1;
        inDegree.set(target, remaining);
        if (remaining === 0) next.push(target);
      }
    }
    queue = next;
  }
  const cycleNodes = nodes.filter(node => !order.includes(node.id)).map(node => node.id);
  return { order, levels, hasCycle: cycleNodes.length > 0, cycleNodes };
}

export function validateWorkflow(graph, { avatar } = {}) {
  const errors = [];
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  if (!nodes.length) {
    errors.push({ code: 'EMPTY_WORKFLOW', message: '白板上还没有节点，请先添加节点。' });
    return { valid: false, errors, order: [] };
  }

  const nodeMap = new Map();
  const allowedTools = Array.isArray(avatar?.tools) ? new Set(avatar.tools) : null;

  for (const node of nodes) {
    if (!node?.id || !moduleOf(node.type)) {
      errors.push({ code: 'UNKNOWN_NODE', nodeId: node?.id, message: `未知节点类型：${node?.type ?? '空'}` });
      continue;
    }
    nodeMap.set(node.id, node);
    if (allowedTools) {
      const missingTools = requiredTools(node).filter(tool => !allowedTools.has(tool));
      if (missingTools.length) {
        errors.push({
          code: 'TOOL_FORBIDDEN',
          nodeId: node.id,
          message: `「${moduleOf(node.type).label}」需要未授权的工具权限：${missingTools.join('、')}。`,
        });
      }
    }
  }

  const normalizedEdges = [];
  for (const raw of edges) {
    const edge = normalizeEdge(graph, raw);
    if (!edge) {
      errors.push({ code: 'INVALID_EDGE', message: '存在指向无效节点或端口的连线。' });
      continue;
    }
    const sourceNode = nodeMap.get(edge.from);
    const targetNode = nodeMap.get(edge.to);
    const sourcePort = sourceNode && portsOf(sourceNode).outputs.find(item => item.name === edge.fromPort);
    const targetPort = targetNode && portsOf(targetNode).inputs.find(item => item.name === edge.toPort);
    if (!sourcePort || !targetPort) {
      errors.push({ code: 'INVALID_PORT', nodeId: edge.to, message: '连线端口不存在。' });
      continue;
    }
    if (!accepts(targetPort, sourcePort.type)) {
      errors.push({
        code: 'TYPE_MISMATCH',
        nodeId: edge.to,
        message: `连线类型不匹配：「${moduleOf(sourceNode.type).label}」(${portLabel(sourcePort.type)}) → 「${moduleOf(targetNode.type).label}.${targetPort.label}」。`,
      });
      continue;
    }
    normalizedEdges.push(edge);
  }

  const sorted = topologicalSort({ nodes: [...nodeMap.values()], edges: normalizedEdges });
  if (sorted.hasCycle) {
    errors.push({
      code: 'CYCLE_DETECTED',
      nodeId: sorted.cycleNodes[0],
      message: '工作流存在循环依赖，无法执行。',
    });
  }

  for (const node of nodeMap.values()) {
    const { inputs } = portsOf(node);
    for (const input of inputs) {
      if (input.optional) continue;
      const connected = normalizedEdges.some(edge => edge.to === node.id && edge.toPort === input.name);
      if (!connected) {
        errors.push({
          code: 'MISSING_INPUT',
          nodeId: node.id,
          message: `「${node.title || moduleOf(node.type).label}」的输入端口「${input.label}」未连接。`,
        });
      }
    }
  }

  return { valid: errors.length === 0, errors, order: sorted.order, levels: sorted.levels };
}

function summarizeInput(inputs) {
  const result = {};
  for (const [portName, value] of Object.entries(inputs)) {
    if (Array.isArray(value)) {
      result[portName] = value.map(item => ({ from: item.label, type: item.type, value: item.value }));
    } else if (value) {
      result[portName] = { from: value.label, type: value.type, value: value.value };
    }
  }
  return result;
}

function primaryOutput(node, outputObj) {
  const outputs = portsOf(node).outputs;
  if (!outputs.length) return { type: null, value: null };
  const first = outputs[0];
  return { type: first.type, value: outputObj?.[first.name] ?? null };
}

function addUsage(total, usage) {
  if (!usage || typeof usage !== 'object') return total;
  const prompt = Number(usage.prompt_tokens || 0);
  const completion = Number(usage.completion_tokens || 0);
  const sum = Number(usage.total_tokens || prompt + completion);
  return {
    prompt_tokens: (total?.prompt_tokens ?? 0) + prompt,
    completion_tokens: (total?.completion_tokens ?? 0) + completion,
    total_tokens: (total?.total_tokens ?? 0) + sum,
  };
}

/**
 * Execute a workflow DAG asynchronously.
 * - Independent nodes execute in parallel via dependency scheduling.
 * - Supports AbortSignal cancellation.
 * - Supports retrying only failed/cancelled/unrun nodes while reusing prior succeeded outputs.
 */
export async function executeWorkflow(graph, {
  avatar,
  context,
  services,
  signal,
  previousRun,
  retryFailedOnly = false,
  onUpdate,
} = {}) {
  const validation = validateWorkflow(graph, { avatar });
  if (!validation.valid) {
    const error = new Error(validation.errors.map(item => item.message).join(' '));
    error.validationErrors = validation.errors;
    throw error;
  }

  const runId = crypto.randomUUID();
  const startedAt = Date.now();
  const nodes = graph.nodes;
  const nodeMap = new Map(nodes.map(node => [node.id, node]));
  const edges = graph.edges.map(edge => normalizeEdge(graph, edge)).filter(Boolean);

  // Build dependency adjacency lists.
  const parents = new Map(nodes.map(node => [node.id, new Set()]));
  const children = new Map(nodes.map(node => [node.id, new Set()]));
  for (const edge of edges) {
    parents.get(edge.to).add(edge.from);
    children.get(edge.from).add(edge.to);
  }

  // Determine which nodes can be reused from previousRun when retryFailedOnly is true.
  const reused = new Set();
  if (retryFailedOnly && previousRun?.nodes) {
    for (const id of validation.order) {
      const prior = previousRun.nodes[id];
      const allParentsReused = [...parents.get(id)].every(parentId => reused.has(parentId));
      if (prior?.status === 'succeeded' && allParentsReused) reused.add(id);
    }
  }

  const sources = Array.isArray(previousRun?.sources) && retryFailedOnly ? [...previousRun.sources] : [];
  const addSource = source => {
    if (!source) return;
    const key = `${source.kind}:${source.documentId ?? ''}:${source.url ?? ''}:${source.title ?? ''}`;
    if (!sources.some(item => `${item.kind}:${item.documentId ?? ''}:${item.url ?? ''}:${item.title ?? ''}` === key)) {
      sources.push(source);
    }
  };

  const records = {};
  const outputsCache = new Map();

  for (const node of nodes) {
    const module = moduleOf(node.type);
    const label = node.title || module.label;
    if (reused.has(node.id)) {
      const prior = previousRun.nodes[node.id];
      records[node.id] = { ...prior, reused: true };
      if (prior.rawOutput) outputsCache.set(node.id, prior.rawOutput);
    } else {
      records[node.id] = {
        nodeId: node.id,
        type: node.type,
        label,
        status: 'pending',
        input: null,
        output: null,
        outputType: null,
        rawOutput: null,
        startedAt: null,
        finishedAt: null,
        elapsedMs: null,
        error: null,
        usage: null,
        model: null,
      };
    }
  }

  let totalUsage = null;
  for (const id of reused) totalUsage = addUsage(totalUsage, records[id].usage);

  const snapshot = (status = 'running', errorMessage = null) => {
    const finishedAt = status === 'running' ? null : Date.now();
    const collectedOutputs = nodes
      .filter(node => moduleOf(node.type).category === 'output' && records[node.id]?.status === 'succeeded')
      .map(node => {
        const record = records[node.id];
        const firstInput = record.input ? Object.values(record.input)[0] : null;
        return {
          nodeId: node.id,
          type: node.type,
          label: record.label,
          inputType: firstInput?.type ?? null,
          inputValue: firstInput?.value ?? null,
          outputType: record.outputType,
          outputValue: record.output,
        };
      });
    return {
      id: runId,
      avatarId: avatar?.id ?? null,
      avatarName: avatar?.name ?? '分身',
      status,
      startedAt,
      finishedAt,
      elapsedMs: (finishedAt ?? Date.now()) - startedAt,
      sources: [...sources],
      usage: totalUsage,
      nodes: Object.fromEntries(Object.entries(records).map(([key, value]) => [key, { ...value }])),
      outputs: collectedOutputs,
      error: errorMessage,
    };
  };

  const emit = (status = 'running', errorMessage = null) => {
    onUpdate?.(snapshot(status, errorMessage));
  };

  emit('running');

  const completed = new Set(reused);
  const failedOrSkipped = new Set();
  const running = new Map();

  function markDescendantsSkipped(failedId) {
    const stack = [...children.get(failedId)];
    while (stack.length) {
      const id = stack.pop();
      if (completed.has(id) || failedOrSkipped.has(id) || running.has(id)) continue;
      failedOrSkipped.add(id);
      records[id].status = 'skipped';
      records[id].error = '上游节点执行失败，已跳过。';
      for (const next of children.get(id)) stack.push(next);
    }
  }

  function gatherInputs(node) {
    const { inputs } = portsOf(node);
    const result = {};
    for (const input of inputs) {
      const incoming = edges.filter(edge => edge.to === node.id && edge.toPort === input.name);
      const resolved = incoming.map(edge => {
        const sourceNode = nodeMap.get(edge.from);
        const sourcePort = portsOf(sourceNode).outputs.find(item => item.name === edge.fromPort);
        const raw = outputsCache.get(edge.from) ?? {};
        return {
          from: edge.from,
          label: sourceNode.title || moduleOf(sourceNode.type).label,
          type: sourcePort?.type ?? 'text',
          value: raw[edge.fromPort],
        };
      });
      if (input.multiple) result[input.name] = resolved;
      else if (resolved[0]) result[input.name] = resolved[0];
    }
    return result;
  }

  async function runNode(node) {
    const module = moduleOf(node.type);
    const record = records[node.id];
    const ports = portsOf(node);
    const config = { ...module.defaults, ...node.config };
    const inputs = gatherInputs(node);

    record.status = 'running';
    record.startedAt = Date.now();
    record.input = summarizeInput(inputs);
    record.error = null;
    emit('running');

    const ctx = {
      node,
      avatar,
      context,
      services,
      signal,
      runId,
      addSource,
      setUsage(usage, model) {
        if (usage) {
          record.usage = usage;
          totalUsage = addUsage(totalUsage, usage);
        }
        if (model) record.model = model;
      },
      provenance() {
        return {
          runId,
          avatarId: avatar?.id ?? null,
          avatarName: avatar?.name ?? '分身',
          generatedAt: Date.now(),
          sources: [...sources],
        };
      },
    };

    try {
      if (signal?.aborted) throw new DOMException('已取消运行', 'AbortError');
      const rawOutput = await module.execute({ inputs, config, ctx, ports }) ?? {};
      if (signal?.aborted) throw new DOMException('已取消运行', 'AbortError');
      const primary = primaryOutput(node, rawOutput);
      outputsCache.set(node.id, rawOutput);
      record.rawOutput = rawOutput;
      record.output = primary.value;
      record.outputType = primary.type;
      record.status = 'succeeded';
      record.finishedAt = Date.now();
      record.elapsedMs = record.finishedAt - record.startedAt;
      completed.add(node.id);
    } catch (error) {
      record.finishedAt = Date.now();
      record.elapsedMs = record.finishedAt - record.startedAt;
      if (signal?.aborted || error?.name === 'AbortError') {
        record.status = 'cancelled';
        record.error = '已取消运行';
      } else {
        record.status = 'failed';
        record.error = error?.message || '节点执行失败。';
        failedOrSkipped.add(node.id);
        markDescendantsSkipped(node.id);
      }
    }
    emit('running');
  }

  function readyNodes() {
    if (signal?.aborted) return [];
    return nodes.filter(node => {
      if (completed.has(node.id) || failedOrSkipped.has(node.id) || running.has(node.id)) return false;
      return [...parents.get(node.id)].every(parentId => completed.has(parentId));
    });
  }

  while (true) {
    if (signal?.aborted) {
      for (const node of nodes) {
        if (records[node.id].status === 'pending') {
          records[node.id].status = 'cancelled';
          records[node.id].error = '已取消运行';
        }
      }
      if (!running.size) break;
      await Promise.allSettled(running.values());
      break;
    }

    for (const node of readyNodes()) {
      const task = runNode(node).finally(() => running.delete(node.id));
      running.set(node.id, task);
    }

    if (!running.size) break;
    await Promise.race(running.values());
  }

  const anyCancelled = Object.values(records).some(item => item.status === 'cancelled');
  const failed = Object.values(records).filter(item => item.status === 'failed');
  const finalStatus = anyCancelled ? 'cancelled' : failed.length ? 'failed' : 'succeeded';
  const errorSummary = anyCancelled
    ? '工作流已取消。'
    : failed.length
      ? `${failed[0].label}：${failed[0].error}`
      : null;

  const finalRun = snapshot(finalStatus, errorSummary);
  onUpdate?.(finalRun);
  return finalRun;
}
