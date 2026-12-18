// Solving the node equations. The matrix is symmetric and positive definite, and most entries are
// zero: a point is only joined to the few points its links reach. Drawings are mostly chains and
// trees, so after numbering the points so that neighbours get nearby numbers (reverse
// Cuthill-McKee), every row's entries sit close to the diagonal. Only that band (the "profile")
// is stored and factorised, which keeps the work close to proportional to the number of points.

export interface Profile {
  n: number
  /** New number of each original row. */
  order: Int32Array
  /** For each row (new numbering): first stored column, and where its entries start in `values`. */
  first: Int32Array
  start: Int32Array
  values: Float64Array
}

/** Lay out the matrix for `n` unknowns joined in pairs by `pairs` (original numbering). */
export function profileFor(n: number, pairs: number[]): Profile {
  const degree = new Int32Array(n)
  for (let e = 0; e < pairs.length; e += 2) {
    degree[pairs[e]]++
    degree[pairs[e + 1]]++
  }
  const adjStart = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) adjStart[i + 1] = adjStart[i] + degree[i]
  const adj = new Int32Array(adjStart[n])
  const fill = adjStart.slice(0, n)
  for (let e = 0; e < pairs.length; e += 2) {
    const a = pairs[e]
    const b = pairs[e + 1]
    adj[fill[a]++] = b
    adj[fill[b]++] = a
  }

  // Cuthill-McKee: breadth first from a point of least degree, neighbours by rising degree.
  const visitOrder: number[] = []
  const seen = new Uint8Array(n)
  const byDegree = Array.from({ length: n }, (_, i) => i).sort((a, b) => degree[a] - degree[b] || a - b)
  for (const root of byDegree) {
    if (seen[root]) continue
    seen[root] = 1
    let head = visitOrder.length
    visitOrder.push(root)
    while (head < visitOrder.length) {
      const v = visitOrder[head++]
      const next: number[] = []
      for (let k = adjStart[v]; k < adjStart[v + 1]; k++) {
        const w = adj[k]
        if (!seen[w]) {
          seen[w] = 1
          next.push(w)
        }
      }
      next.sort((a, b) => degree[a] - degree[b] || a - b)
      visitOrder.push(...next)
    }
  }
  const order = new Int32Array(n)
  visitOrder.forEach((v, i) => (order[v] = n - 1 - i))

  const first = new Int32Array(n)
  for (let i = 0; i < n; i++) first[i] = i
  for (let e = 0; e < pairs.length; e += 2) {
    const a = order[pairs[e]]
    const b = order[pairs[e + 1]]
    const hi = Math.max(a, b)
    first[hi] = Math.min(first[hi], Math.min(a, b))
  }
  const start = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + (i - first[i] + 1)
  return { n, order, first, start, values: new Float64Array(start[n]) }
}

/** Entry (i, j) of row i, both in the new numbering, j <= i. */
const at = (p: Profile, i: number, j: number) => p.start[i] + (j - p.first[i])

/** Add v to the diagonal of original row i. */
export function addDiagonal(p: Profile, i: number, v: number): void {
  const r = p.order[i]
  p.values[at(p, r, r)] += v
}

/** Add v to the entry joining original rows i and j (once: the matrix is symmetric). */
export function addOff(p: Profile, i: number, j: number, v: number): void {
  const a = p.order[i]
  const b = p.order[j]
  p.values[a > b ? at(p, a, b) : at(p, b, a)] += v
}

/** Factorise in place and solve; `rhs` is in the original numbering and is overwritten by x. */
export function solveProfile(p: Profile, rhs: Float64Array): void {
  const { n, first, start, values: L, order } = p
  for (let i = 0; i < n; i++) {
    const fi = first[i]
    const si = start[i] - fi
    for (let j = fi; j <= i; j++) {
      const fj = first[j]
      const sj = start[j] - fj
      let s = L[si + j]
      for (let k = Math.max(fi, fj); k < j; k++) s -= L[si + k] * L[sj + k]
      if (j < i) L[si + j] = s / L[sj + j]
      // A tiny or negative pivot can only come from rounding on a point held by shut links alone.
      else L[si + i] = Math.sqrt(Math.max(s, 1e-300))
    }
  }
  const x = new Float64Array(n)
  for (let i = 0; i < n; i++) x[order[i]] = rhs[i]
  for (let i = 0; i < n; i++) {
    const si = start[i] - first[i]
    let s = x[i]
    for (let k = first[i]; k < i; k++) s -= L[si + k] * x[k]
    x[i] = s / L[si + i]
  }
  for (let i = n - 1; i >= 0; i--) {
    const si = start[i] - first[i]
    x[i] /= L[si + i]
    const xi = x[i]
    for (let k = first[i]; k < i; k++) x[k] -= L[si + k] * xi
  }
  for (let i = 0; i < n; i++) rhs[i] = x[order[i]]
}
