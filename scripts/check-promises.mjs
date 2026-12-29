/**
 * Names every promise that nobody waits for: a write that could fail with nobody told ("Copied",
 * said of nothing), a desktop test's check that never ran. Part of `npm run typecheck`.
 *
 *   node scripts/check-promises.mjs                 every project the main tsconfig.json names
 *   node scripts/check-promises.mjs <tsconfig> ...  these ones
 *
 * A statement is fine when its promise is awaited, given to someone (returned, assigned, passed on),
 * has a `.catch(...)` or a second function in `.then(...)`, or says `void` on purpose.
 */
import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'

/** TypeScript's own reader of a program. 7.0 calls it unstable, and its two first steps otherwise (below). */
const typescript = (part) => import(`typescript/${part}`).catch(() => import(`typescript/unstable/${part}`))
const { SyntaxKind } = await typescript('ast')
const { isBinaryExpression, isCallExpression, isConditionalExpression, isExpressionStatement, isParenthesizedExpression, isPropertyAccessExpression, isVoidExpression } = await typescript('ast/is')
const { API, SignatureKind } = await typescript('sync')

const here = process.cwd()
const named = process.argv.slice(2)
const configs = (named.length > 0 ? named : JSON.parse(readFileSync('tsconfig.json', 'utf8')).references.map((one) => one.path)).map((path) => resolve(here, path).replaceAll('\\', '/'))

/** Either side of these can be the one that is left alone. */
const EITHER = new Set([SyntaxKind.AmpersandAmpersandToken, SyntaxKind.BarBarToken, SyntaxKind.QuestionQuestionToken, SyntaxKind.CommaToken])

/** The expressions of a statement whose promise, if they are one, nobody has. */
function* leftAlone(node) {
  if (isVoidExpression(node)) return
  if (isParenthesizedExpression(node)) yield* leftAlone(node.expression)
  else if (isConditionalExpression(node)) {
    yield* leftAlone(node.whenTrue)
    yield* leftAlone(node.whenFalse)
  } else if (isBinaryExpression(node) && EITHER.has(node.operatorToken.kind)) {
    if (node.operatorToken.kind === SyntaxKind.CommaToken) yield* leftAlone(node.left)
    yield* leftAlone(node.right)
  } else if (isBinaryExpression(node)) {
    // Assigned: whoever holds it has it.
  } else if (isCallExpression(node) && isPropertyAccessExpression(node.expression)) {
    const name = node.expression.name.text
    if ((name === 'catch' && node.arguments.length > 0) || (name === 'then' && node.arguments.length > 1)) return
    if (name === 'finally') yield* leftAlone(node.expression.expression)
    else yield node
  } else yield node
}

const api = new API({ cwd: here })
const snapshot = api.createSnapshot ? api.createSnapshot({ openProjects: configs }) : api.updateSnapshot({ openProjects: configs })
const seen = new Set()
const found = []

for (const config of configs) {
  const project = snapshot.getConfiguredProject ? snapshot.getConfiguredProject(config) : snapshot.getProject(config)
  if (!project) throw new Error(`No such project: ${config}`)
  const { checker, program } = project
  const known = new Map()
  /** Something with a `then` to call, or one of several that has. */
  const isPromise = (type) => {
    if (!type) return false
    if (!known.has(type.id)) {
      known.set(type.id, false)
      if (type.isUnionType()) known.set(type.id, type.getTypes().some(isPromise))
      else if (type.isObjectType() || type.isIntersectionType()) {
        const then = checker.getPropertyOfType(type, 'then')
        const its = then && checker.getTypeOfSymbol(then)
        known.set(type.id, !!its && checker.getSignaturesOfType(its, SignatureKind.Call).length > 0)
      }
    }
    return known.get(type.id)
  }
  for (const name of program.getSourceFileNames()) {
    if (name.includes('/node_modules/') || name.endsWith('.d.ts') || seen.has(name)) continue
    const file = program.getSourceFile(name)
    if (!file) continue
    seen.add(name)
    const alone = []
    const look = (node) => {
      if (isExpressionStatement(node)) alone.push(...leftAlone(node.expression))
      node.forEachChild(look)
    }
    file.forEachChild(look)
    if (alone.length === 0) continue
    checker.getTypeAtLocation(alone).forEach((type, at) => {
      if (!isPromise(type)) return
      const { line } = file.getLineAndCharacterOfPosition(alone[at].getStart(file))
      found.push(`${relative(here, name)}:${line + 1}  ${alone[at].getText(file).split('\n')[0].slice(0, 100)}`)
    })
  }
}

// The helper that reads the types ends with this process. Closed before, it now and then says a word about it.
if (found.length > 0) {
  const text = `${found.length === 1 ? 'A promise' : `${found.length} promises`} nobody waits for. Await it, catch what can go wrong, or say void where it cannot matter:\n  ${found.join('\n  ')}\n`
  process.stderr.write(text, () => process.exit(1))
} else {
  process.stdout.write(`Every promise has somebody waiting for it (${seen.size} files).\n`, () => process.exit(0))
}
