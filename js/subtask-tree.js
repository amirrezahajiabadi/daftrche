/* ═══ Hierarchical Subtask / Goal Tree — Pure Logic ═══
   Zero DOM dependencies — 100% deterministic & Node-testable.
   Powers Goal/Course tasks inside #page-tasks with up to 2 levels:
     Goal (task) -> Lesson / Step (level 1) -> Sub-lesson / Sub-step (level 2)

   Backward-compatible: every legacy `{ id, text, done }` subtask passes through
   with safe defaults and zero data loss. */

import { parseDurationMin, parseTimeRange } from './utils.js';

export const MAX_GOAL_LESSONS = 50;
export const MAX_CHILD_SUBTASKS = 20;
export const MAX_SUBTASK_TEXT = 120;
export const MAX_SUBTASK_NOTES = 400;
export const SUBTASK_PRIORITIES = Object.freeze(['low', 'mid', 'high']);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LIST_PREFIX_RE = /^(?:[-*•↳+]|\d+[.)\-]|[۰-۹]+[.)\-])\s+/;
const INDENT_OR_BULLET_RE = /^(?:[\t ]{2,}|↳\s*|[-*•]\s+)/;

function makeNodeId(index = 0) {
  return `sub-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 6)}`;
}

function normPriority(p) {
  return SUBTASK_PRIORITIES.includes(p) ? p : null;
}

function normDueDate(d) {
  return typeof d === 'string' && DATE_RE.test(d.trim()) ? d.trim() : null;
}

function normNotes(n) {
  return typeof n === 'string' ? n.trim().slice(0, MAX_SUBTASK_NOTES) : '';
}

function normDoneAt(done, val) {
  if (!done) return null;
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : null;
}

/**
 * Normalizes a single subtask node (level 1 or level 2).
 * @param {unknown} raw
 * @param {number} index
 * @param {boolean} allowChildren
 * @param {Set<string>} seen
 */
export function normalizeSubtaskNode(raw, index = 0, allowChildren = true, seen = new Set()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, MAX_SUBTASK_TEXT) : '';
  if (!text) return null;

  let id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 64) : makeNodeId(index);
  while (seen.has(id)) id = makeNodeId(index);
  seen.add(id);

  const done = Boolean(raw.done);
  const span = parseTimeRange(raw.timeFrom, raw.timeTo);

  const node = {
    id,
    text,
    done,
    doneAt: normDoneAt(done, raw.doneAt),
    p: normPriority(raw.p),
    dueDate: normDueDate(raw.dueDate),
    durationMin: parseDurationMin(raw.durationMin),
    timeFrom: span ? span.from : null,
    timeTo: span ? span.to : null,
    notes: normNotes(raw.notes),
  };

  if (allowChildren) {
    const rawChildren = Array.isArray(raw.children) ? raw.children : [];
    const children = [];
    for (let i = 0; i < rawChildren.length && children.length < MAX_CHILD_SUBTASKS; i++) {
      const child = normalizeSubtaskNode(rawChildren[i], i, false, seen);
      if (child) children.push(child);
    }
    node.children = children;
  }

  return node;
}

/**
 * Normalizes a full 2-level subtask tree safely.
 * @param {unknown} list
 * @param {{ maxTop?: number }} [opts]
 * @returns {Array<Object>}
 */
export function normalizeSubtaskTree(list, { maxTop = MAX_GOAL_LESSONS } = {}) {
  if (!Array.isArray(list)) return [];
  const cap = Number.isInteger(maxTop) && maxTop > 0 ? maxTop : MAX_GOAL_LESSONS;
  const seen = new Set();
  const out = [];
  for (let i = 0; i < list.length && out.length < cap; i++) {
    const node = normalizeSubtaskNode(list[i], i, true, seen);
    if (node) out.push(node);
  }
  return out;
}

/**
 * Returns true if the node carries any rich metadata or nested children.
 */
export function hasRichFields(node) {
  if (!node || typeof node !== 'object') return false;
  return Boolean(
    node.p
    || node.dueDate
    || node.durationMin
    || node.timeFrom != null
    || node.timeTo != null
    || (typeof node.notes === 'string' && node.notes.trim())
    || (Array.isArray(node.children) && node.children.length > 0)
  );
}

/**
 * Returns true when a task should be presented as a Goal / Course card.
 */
export function isGoalTask(task) {
  if (!task || typeof task !== 'object') return false;
  if (task.kind === 'goal') return true;
  if (!Array.isArray(task.subtasks) || !task.subtasks.length) return false;
  return task.subtasks.some(s => Array.isArray(s?.children) && s.children.length > 0);
}

/**
 * Computes effective duration (minutes) for a level-1 lesson.
 * If it has children with at least one duration set, sums children; otherwise uses lesson duration.
 */
export function lessonDurationSummary(lesson) {
  const children = Array.isArray(lesson?.children) ? lesson.children : [];
  if (children.length > 0) {
    const anyChildDur = children.some(c => Number(c.durationMin) > 0);
    if (anyChildDur) {
      let total = 0;
      let remaining = 0;
      for (const c of children) {
        const d = Number(c.durationMin) || 0;
        total += d;
        if (!c.done) remaining += d;
      }
      return { total, remaining };
    }
  }
  const own = Number(lesson?.durationMin) || 0;
  return { total: own, remaining: lesson?.done ? 0 : own };
}

/**
 * Computes leaf-weighted progress, remaining time, and next actionable step.
 * @param {Array<Object>} subtasks
 */
export function calcTreeProgress(subtasks) {
  const tree = normalizeSubtaskTree(subtasks);
  let total = 0;
  let done = 0;
  let lessonTotal = tree.length;
  let lessonDone = 0;
  let totalMin = 0;
  let remainingMin = 0;
  let nextStep = null;

  for (const lesson of tree) {
    const children = Array.isArray(lesson.children) ? lesson.children : [];
    const dur = lessonDurationSummary(lesson);
    totalMin += dur.total;
    remainingMin += dur.remaining;
    if (lesson.done) lessonDone++;

    if (children.length > 0) {
      for (const ch of children) {
        total++;
        if (ch.done) {
          done++;
        } else if (!nextStep) {
          nextStep = {
            id: ch.id,
            parentId: lesson.id,
            text: ch.text,
            parentText: lesson.text,
            p: ch.p || lesson.p || null,
            dueDate: ch.dueDate || lesson.dueDate || null,
            durationMin: ch.durationMin ?? null,
            notes: ch.notes || '',
          };
        }
      }
    } else {
      total++;
      if (lesson.done) {
        done++;
      } else if (!nextStep) {
        nextStep = {
          id: lesson.id,
          parentId: null,
          text: lesson.text,
          parentText: null,
          p: lesson.p || null,
          dueDate: lesson.dueDate || null,
          durationMin: lesson.durationMin ?? null,
          notes: lesson.notes || '',
        };
      }
    }
  }

  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return {
    done,
    total,
    pct,
    lessonDone,
    lessonTotal,
    remainingMin,
    totalMin,
    nextStep,
  };
}

/**
 * Computes progress for a single lesson's children.
 */
export function calcLessonChildProgress(lesson) {
  const children = Array.isArray(lesson?.children) ? lesson.children : [];
  const total = children.length;
  const done = children.filter(c => c && c.done).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : (lesson?.done ? 100 : 0);
  return { done, total, pct };
}

/**
 * Finds a node by ID in a 2-level tree.
 * Returns { node, parent, level, index } or null.
 */
export function findTreeNode(subtasks, nodeId) {
  if (!Array.isArray(subtasks) || !nodeId) return null;
  for (let i = 0; i < subtasks.length; i++) {
    const lesson = subtasks[i];
    if (!lesson) continue;
    if (lesson.id === nodeId) {
      return { node: lesson, parent: null, level: 1, index: i };
    }
    const children = Array.isArray(lesson.children) ? lesson.children : [];
    for (let j = 0; j < children.length; j++) {
      if (children[j]?.id === nodeId) {
        return { node: children[j], parent: lesson, level: 2, index: j };
      }
    }
  }
  return null;
}

/**
 * Adds a lesson (level 1) or sub-lesson (level 2 when parentId is given).
 * Adding an unchecked sub-lesson to a completed lesson reopens the lesson.
 */
export function addTreeNode(subtasks, payload, { parentId = null, maxTop = MAX_GOAL_LESSONS } = {}) {
  const tree = normalizeSubtaskTree(subtasks, { maxTop });
  const raw = typeof payload === 'string' ? { text: payload } : (payload || {});
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, MAX_SUBTASK_TEXT) : '';
  if (!text) return tree;

  const existingIds = new Set();
  for (const l of tree) {
    existingIds.add(l.id);
    for (const c of (l.children || [])) existingIds.add(c.id);
  }

  if (parentId) {
    return tree.map(lesson => {
      if (lesson.id !== parentId) return lesson;
      const children = Array.isArray(lesson.children) ? lesson.children : [];
      if (children.length >= MAX_CHILD_SUBTASKS) return lesson;
      const child = normalizeSubtaskNode(
        { ...raw, text, done: Boolean(raw.done), doneAt: raw.done ? Date.now() : null },
        children.length,
        false,
        existingIds,
      );
      if (!child) return lesson;
      const nextChildren = [...children, child];
      const allDone = nextChildren.every(c => c.done);
      return {
        ...lesson,
        children: nextChildren,
        done: allDone,
        doneAt: allDone ? (lesson.doneAt || Date.now()) : null,
      };
    });
  }

  if (tree.length >= maxTop) return tree;
  const lesson = normalizeSubtaskNode(
    { ...raw, text, done: Boolean(raw.done), doneAt: raw.done ? Date.now() : null },
    tree.length,
    true,
    existingIds,
  );
  return lesson ? [...tree, lesson] : tree;
}

/**
 * Toggles completion for a lesson or sub-lesson with top-down and bottom-up cascade.
 * @param {Array<Object>} subtasks
 * @param {string} nodeId
 * @param {{ forcedDone?: boolean|null, cascade?: boolean, now?: number }} [opts]
 */
export function toggleTreeNode(subtasks, nodeId, { forcedDone = null, cascade = true, now = Date.now() } = {}) {
  const tree = normalizeSubtaskTree(subtasks);
  if (!nodeId) return tree;

  return tree.map(lesson => {
    if (lesson.id === nodeId) {
      const nextDone = typeof forcedDone === 'boolean' ? forcedDone : !lesson.done;
      const children = Array.isArray(lesson.children) ? lesson.children : [];
      const nextChildren = cascade && children.length > 0
        ? children.map(ch => ({
            ...ch,
            done: nextDone,
            doneAt: nextDone ? (ch.doneAt || now) : null,
          }))
        : children;
      return {
        ...lesson,
        done: nextDone,
        doneAt: nextDone ? now : null,
        children: nextChildren,
      };
    }

    const children = Array.isArray(lesson.children) ? lesson.children : [];
    if (!children.some(c => c.id === nodeId)) return lesson;

    const nextChildren = children.map(ch => {
      if (ch.id !== nodeId) return ch;
      const nextDone = typeof forcedDone === 'boolean' ? forcedDone : !ch.done;
      return { ...ch, done: nextDone, doneAt: nextDone ? now : null };
    });

    if (!cascade) {
      return { ...lesson, children: nextChildren };
    }

    const allDone = nextChildren.length > 0 && nextChildren.every(c => c.done);
    return {
      ...lesson,
      children: nextChildren,
      done: allDone,
      doneAt: allDone ? (lesson.doneAt || now) : null,
    };
  });
}

/**
 * Patches editable fields of a lesson or sub-lesson immutably.
 */
export function updateTreeNode(subtasks, nodeId, patch = {}, { now = Date.now() } = {}) {
  const tree = normalizeSubtaskTree(subtasks);
  if (!nodeId || !patch || typeof patch !== 'object') return tree;

  const applyPatch = node => {
    const next = { ...node };
    if ('text' in patch && typeof patch.text === 'string') {
      const clean = patch.text.trim().slice(0, MAX_SUBTASK_TEXT);
      if (clean) next.text = clean;
    }
    if ('p' in patch) next.p = normPriority(patch.p);
    if ('dueDate' in patch) next.dueDate = normDueDate(patch.dueDate);
    if ('durationMin' in patch) next.durationMin = parseDurationMin(patch.durationMin);
    if ('timeFrom' in patch || 'timeTo' in patch) {
      const from = 'timeFrom' in patch ? patch.timeFrom : next.timeFrom;
      const to = 'timeTo' in patch ? patch.timeTo : next.timeTo;
      const span = parseTimeRange(from, to);
      next.timeFrom = span ? span.from : null;
      next.timeTo = span ? span.to : null;
    }
    if ('notes' in patch) next.notes = normNotes(patch.notes);
    if ('done' in patch) {
      next.done = Boolean(patch.done);
      next.doneAt = next.done ? (node.doneAt || now) : null;
    }
    return next;
  };

  return tree.map(lesson => {
    if (lesson.id === nodeId) {
      const updated = applyPatch(lesson);
      if ('done' in patch && updated.done !== lesson.done && Array.isArray(updated.children) && updated.children.length > 0) {
        updated.children = updated.children.map(ch => ({
          ...ch,
          done: updated.done,
          doneAt: updated.done ? (ch.doneAt || now) : null,
        }));
      }
      return updated;
    }
    const children = Array.isArray(lesson.children) ? lesson.children : [];
    if (!children.some(c => c.id === nodeId)) return lesson;
    const nextChildren = children.map(ch => (ch.id === nodeId ? applyPatch(ch) : ch));
    const allDone = nextChildren.length > 0 && nextChildren.every(c => c.done);
    return {
      ...lesson,
      children: nextChildren,
      done: 'done' in patch ? allDone : lesson.done,
      doneAt: 'done' in patch ? (allDone ? (lesson.doneAt || now) : null) : lesson.doneAt,
    };
  });
}

/**
 * Removes a lesson or sub-lesson immutably.
 */
export function removeTreeNode(subtasks, nodeId, { now = Date.now() } = {}) {
  const tree = normalizeSubtaskTree(subtasks);
  if (!nodeId) return tree;
  const out = [];
  for (const lesson of tree) {
    if (lesson.id === nodeId) continue;
    const children = Array.isArray(lesson.children) ? lesson.children : [];
    if (children.some(c => c.id === nodeId)) {
      const nextChildren = children.filter(c => c.id !== nodeId);
      const allDone = nextChildren.length > 0 ? nextChildren.every(c => c.done) : lesson.done;
      out.push({
        ...lesson,
        children: nextChildren,
        done: allDone,
        doneAt: allDone ? (lesson.doneAt || now) : null,
      });
    } else {
      out.push(lesson);
    }
  }
  return out;
}

/**
 * Moves a lesson or sub-lesson one slot 'up' or 'down' within its own sibling list.
 */
export function moveTreeNode(subtasks, nodeId, direction) {
  const tree = normalizeSubtaskTree(subtasks);
  const delta = direction === 'up' ? -1 : direction === 'down' ? 1 : 0;
  if (!delta || !nodeId) return tree;

  const topIdx = tree.findIndex(l => l.id === nodeId);
  if (topIdx !== -1) {
    const target = topIdx + delta;
    if (target < 0 || target >= tree.length) return tree;
    const copy = tree.slice();
    [copy[topIdx], copy[target]] = [copy[target], copy[topIdx]];
    return copy;
  }

  return tree.map(lesson => {
    const children = Array.isArray(lesson.children) ? lesson.children : [];
    const idx = children.findIndex(c => c.id === nodeId);
    if (idx === -1) return lesson;
    const target = idx + delta;
    if (target < 0 || target >= children.length) return lesson;
    const nextChildren = children.slice();
    [nextChildren[idx], nextChildren[target]] = [nextChildren[target], nextChildren[idx]];
    return { ...lesson, children: nextChildren };
  });
}

/**
 * Parses a multi-line pasted syllabus into a 2-level list of draft nodes.
 * Indented lines or lines starting with `- `, `* `, `• `, `↳ ` become children
 * of the preceding lesson (when one exists).
 * @param {string} rawText
 * @param {((text: string) => { text?: string, dueDate?: string|null, durationMin?: number|null, timeFrom?: number|null, timeTo?: number|null })|null} [lineParser]
 */
export function parseBulkSyllabus(rawText, lineParser = null) {
  if (typeof rawText !== 'string' || !rawText.trim()) return [];
  const lines = rawText.replace(/\r\n?/g, '\n').split('\n');
  const lessons = [];

  for (const rawLine of lines) {
    if (!rawLine || !rawLine.trim()) continue;
    const isChildCandidate = lessons.length > 0 && INDENT_OR_BULLET_RE.test(rawLine);
    const stripped = rawLine.trim().replace(LIST_PREFIX_RE, '').trim();
    if (!stripped) continue;

    const parsed = typeof lineParser === 'function' ? (lineParser(stripped) || {}) : {};
    const text = (typeof parsed.text === 'string' && parsed.text.trim() ? parsed.text.trim() : stripped)
      .slice(0, MAX_SUBTASK_TEXT);
    if (!text) continue;

    const draft = {
      text,
      done: false,
      p: normPriority(parsed.p),
      dueDate: normDueDate(parsed.dueDate),
      durationMin: parseDurationMin(parsed.durationMin),
      timeFrom: parsed.timeFrom ?? null,
      timeTo: parsed.timeTo ?? null,
      notes: '',
    };

    if (isChildCandidate) {
      const parent = lessons[lessons.length - 1];
      if (!parent.children) parent.children = [];
      if (parent.children.length < MAX_CHILD_SUBTASKS) {
        parent.children.push(draft);
      }
    } else if (lessons.length < MAX_GOAL_LESSONS) {
      lessons.push({ ...draft, children: [] });
    }
  }

  return lessons;
}

/**
 * Recursively resets completion flags for recurring goal spawns.
 */
export function resetTreeDone(subtasks) {
  return normalizeSubtaskTree(subtasks).map(lesson => ({
    ...lesson,
    done: false,
    doneAt: null,
    children: (lesson.children || []).map(ch => ({ ...ch, done: false, doneAt: null })),
  }));
}

/**
 * Returns true if the task just transitioned from incomplete leaves to all leaves done
 * and should auto-complete.
 */
export function shouldAutoCompleteParent(task, prevSubtasks, nextSubtasks) {
  if (!task || task.done) return false;
  const enabled = task.autoComplete !== false && (task.kind === 'goal' || task.autoComplete === true);
  if (!enabled) return false;
  const next = calcTreeProgress(nextSubtasks);
  if (next.total === 0 || next.done !== next.total) return false;
  const prev = calcTreeProgress(prevSubtasks);
  return prev.total === 0 || prev.done < prev.total;
}

/**
 * Returns actionable leaf entries from a task's subtask tree (used by Today & Search).
 */
export function flattenTreeLeaves(task) {
  if (!task || !Array.isArray(task.subtasks) || !task.subtasks.length) return [];
  const tree = normalizeSubtaskTree(task.subtasks);
  const out = [];
  for (const lesson of tree) {
    const children = Array.isArray(lesson.children) ? lesson.children : [];
    if (children.length > 0) {
      for (const ch of children) {
        out.push({
          taskId: task.id,
          taskTitle: task.text || '',
          nodeId: ch.id,
          parentId: lesson.id,
          parentText: lesson.text,
          text: ch.text,
          done: Boolean(ch.done),
          p: ch.p || lesson.p || task.p || 'mid',
          dueDate: ch.dueDate || lesson.dueDate || null,
          durationMin: ch.durationMin ?? null,
          timeFrom: ch.timeFrom ?? lesson.timeFrom ?? null,
          timeTo: ch.timeTo ?? lesson.timeTo ?? null,
          notes: ch.notes || '',
        });
      }
    } else {
      out.push({
        taskId: task.id,
        taskTitle: task.text || '',
        nodeId: lesson.id,
        parentId: null,
        parentText: null,
        text: lesson.text,
        done: Boolean(lesson.done),
        p: lesson.p || task.p || 'mid',
        dueDate: lesson.dueDate || null,
        durationMin: lesson.durationMin ?? null,
        timeFrom: lesson.timeFrom ?? null,
        timeTo: lesson.timeTo ?? null,
        notes: lesson.notes || '',
      });
    }
  }
  return out;
}

/**
 * Extracts all searchable text across both levels of a subtask tree.
 */
export function collectTreeSearchText(subtasks) {
  if (!Array.isArray(subtasks) || !subtasks.length) return '';
  const parts = [];
  for (const l of subtasks) {
    if (!l) continue;
    if (l.text) parts.push(l.text);
    if (l.notes) parts.push(l.notes);
    if (Array.isArray(l.children)) {
      for (const c of l.children) {
        if (!c) continue;
        if (c.text) parts.push(c.text);
        if (c.notes) parts.push(c.notes);
      }
    }
  }
  return parts.join(' ');
}

/**
 * Compact deterministic signature for DOM diffing.
 */
export function subtaskTreeSignature(subtasks) {
  if (!Array.isArray(subtasks) || !subtasks.length) return '';
  return subtasks.map(l => {
    if (!l) return '';
    const ch = Array.isArray(l.children)
      ? l.children.map(c => `${c.id}:${c.done ? 1 : 0}:${c.p || ''}:${c.dueDate || ''}:${c.durationMin || ''}:${c.text || ''}`).join('~')
      : '';
    return `${l.id}:${l.done ? 1 : 0}:${l.p || ''}:${l.dueDate || ''}:${l.durationMin || ''}:${l.text || ''}[${ch}]`;
  }).join(';');
}
