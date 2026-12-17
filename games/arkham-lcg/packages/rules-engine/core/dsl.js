// Safe declarative expression evaluator (no eval, integer-safe, budget-checked)
import { ERROR_CODES, DomainError, ALLOWED_EXPR_OPS } from '../../contracts/index.js';

export const DEFAULT_OP_BUDGET = 10000;
export const DEFAULT_MAX_DEPTH = 128;

export function createBudget(maxOps = DEFAULT_OP_BUDGET, maxDepth = DEFAULT_MAX_DEPTH) {
  return { ops: 0, maxOps, maxDepth };
}

export function consumeBudget(budget, amount = 1) {
  budget.ops += amount;
  if (budget.ops > budget.maxOps) {
    throw new DomainError(
      ERROR_CODES.ENGINE_BUDGET_EXCEEDED,
      `Execution budget exceeded (${budget.ops} > ${budget.maxOps})`,
      { ops: budget.ops, maxOps: budget.maxOps }
    );
  }
}

export function resolveVariable(varPath, context) {
  const parts = varPath.split('.');
  const root = parts[0];

  if (root === 'flags') {
    return context.state?.scenario_flags?.[parts[1]];
  }
  if (root === 'result') {
    let cur = context.result;
    for (let i = 1; i < parts.length; i++) cur = cur?.[parts[i]];
    return cur;
  }
  if (root === 'log') {
    return context.log?.[parts[1]];
  }
  if (root === 'outcome_fields') {
    return context.result?.outcome_fields?.[parts[1]];
  }
  if (root === 'starting_investigator_count') {
    return context.state?.starting_investigator_count ?? 1;
  }
  if (root === 'phase') {
    return context.state?.phase;
  }
  if (root === 'round') {
    return context.state?.round;
  }
  if (root === 'all_investigators_eliminated') {
    const invs = Object.values(context.state?.investigators || {});
    return invs.length > 0 && invs.every((inv) => inv.status !== 'active');
  }
  if (root === 'resigned_investigator_count') {
    const invs = Object.values(context.state?.investigators || {});
    return invs.filter((inv) => inv.status === 'resigned').length;
  }
  if (root === 'actor') {
    if (parts.length === 1) return context.actor;
    const inv = context.state?.investigators?.[context.actor];
    if (!inv) return undefined;
    return inv[parts[1]];
  }
  if (root === 'source') {
    return context.source_instance_id;
  }
  if (root === 'test') {
    let cur = context.test;
    for (let i = 1; i < parts.length; i++) cur = cur?.[parts[i]];
    return cur;
  }
  if (root in context) {
    let cur = context[root];
    for (let i = 1; i < parts.length; i++) cur = cur?.[parts[i]];
    return cur;
  }
  return undefined;
}

export function evalExpr(expr, context, budget = createBudget(), depth = 0) {
  if (depth > budget.maxDepth) {
    throw new DomainError(ERROR_CODES.ENGINE_BUDGET_EXCEEDED, `Expression depth exceeded (${depth})`);
  }
  consumeBudget(budget, 1);

  if (expr === null || expr === undefined) return expr;
  if (typeof expr === 'number' || typeof expr === 'boolean' || typeof expr === 'string') {
    return expr;
  }
  if (typeof expr !== 'object' || Array.isArray(expr)) {
    throw new DomainError(ERROR_CODES.VALIDATION_ERROR, 'Invalid expression node', { expr });
  }
  if ('var' in expr) {
    return resolveVariable(expr.var, context);
  }
  if ('all' in expr && Array.isArray(expr.all)) {
    return expr.all.every((sub) => Boolean(evalExpr(sub, context, budget, depth + 1)));
  }
  if ('any' in expr && Array.isArray(expr.any)) {
    return expr.any.some((sub) => Boolean(evalExpr(sub, context, budget, depth + 1)));
  }
  if (!ALLOWED_EXPR_OPS.has(expr.op)) {
    throw new DomainError(ERROR_CODES.UNSUPPORTED_FEATURE, `Unsupported expression op: ${expr.op}`);
  }

  const left = 'left' in expr ? evalExpr(expr.left, context, budget, depth + 1) : undefined;
  const right = 'right' in expr ? evalExpr(expr.right, context, budget, depth + 1) : undefined;
  const args = Array.isArray(expr.args)
    ? expr.args.map((a) => evalExpr(a, context, budget, depth + 1))
    : [];

  switch (expr.op) {
    case 'eq': return left === right;
    case 'ne': return left !== right;
    case 'lt': return Number(left) < Number(right);
    case 'lte': return Number(left) <= Number(right);
    case 'gt': return Number(left) > Number(right);
    case 'gte': return Number(left) >= Number(right);
    case 'all': return args.every(Boolean);
    case 'any': return args.some(Boolean);
    case 'not': return !evalExpr(expr.arg ?? expr.left, context, budget, depth + 1);
    case 'add': return args.reduce((acc, v) => acc + Number(v), 0);
    case 'sub': return args.length >= 2 ? Number(args[0]) - Number(args[1]) : Number(left) - Number(right);
    case 'mul': return args.reduce((acc, v) => acc * Number(v), 1);
    case 'min': return Math.min(...args.map(Number));
    case 'max': return Math.max(...args.map(Number));
    case 'contains':
      return Array.isArray(left) ? left.includes(right) : String(left || '').includes(String(right));
    case 'count':
      return Array.isArray(left) ? left.length : 0;
    default:
      throw new DomainError(ERROR_CODES.UNSUPPORTED_FEATURE, `Unhandled expr op: ${expr.op}`);
  }
}
