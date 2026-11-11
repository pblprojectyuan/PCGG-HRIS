import { describe, expect, test } from 'vitest'
import { buildEmployeeSearchTree, employeeName, searchEmployeeTree, sortEmployeeRows } from './employee-search-tree'

const rows = [
  { emp_id: 'EMP-01', first_name: 'Juan', last_name: 'Dela Cruz', created_at: '2026-01-02' },
  { emp_id: 'EMP-02', employee_name: 'Ana Reyes', created_at: '2026-02-02' },
  { emp_id: 'EMP-03', full_name: 'José Santos', created_at: null },
  { emp_id: 'EMP-04', name: 'Juana Reyes', created_at: '2025-01-01' },
]

describe('balanced employee binary search tree', () => {
  test.each([
    ['JUAN', [0, 3]], ['cruz', [0]], ['juan cruz', [0]], ['emp-02', [1]],
    ['sant', [2]], ['jose', [2]], ['unknown', []], ['%', []],
  ])('finds case-insensitive substring tokens for %s', (query, expected) => {
    const tree = buildEmployeeSearchTree(rows)
    expect([...searchEmployeeTree(tree, query)].sort()).toEqual(expected)
  })

  test('empty queries keep all rows, and empty indexes match nothing', () => {
    expect(searchEmployeeTree(buildEmployeeSearchTree(rows), '  ')).toBeNull()
    expect(searchEmployeeTree(null, 'juan').size).toBe(0)
    expect(employeeName({ emp_id: 'EMP-1' })).toBe('EMP-1')
  })

  test('preserves duplicate requests and indexes optional existing search fields', () => {
    const tree = buildEmployeeSearchTree([
      rows[0], { ...rows[0], email: 'demo@example.invalid' },
    ], ['email'])
    expect([...searchEmployeeTree(tree, 'juan')].sort()).toEqual([0, 1])
    expect([...searchEmployeeTree(tree, 'example')]).toEqual([1])
  })

  test('tree is balanced even when input is already sorted', () => {
    const tree = buildEmployeeSearchTree(Array.from({ length: 1000 }, (_, i) => ({
      emp_id: `EMP-${String(i).padStart(4, '0')}`, employee_name: `Employee ${i}`,
    })))
    function check(node) {
      if (!node) return 0
      const left = check(node.left)
      const right = check(node.right)
      expect(Math.abs(left - right)).toBeLessThanOrEqual(1)
      return 1 + Math.max(left, right)
    }
    expect(check(tree)).toBeLessThan(20)
  })

  test('sorts in both date directions and alphabetically, keeping undated rows last without mutating input', () => {
    const original = [...rows]
    expect(sortEmployeeRows(rows, 'oldest', 'created_at').map(r => r.emp_id)).toEqual(['EMP-04', 'EMP-01', 'EMP-02', 'EMP-03'])
    expect(sortEmployeeRows(rows, 'newest', 'created_at').map(r => r.emp_id)).toEqual(['EMP-02', 'EMP-01', 'EMP-04', 'EMP-03'])
    expect(sortEmployeeRows(rows, 'name', 'created_at').map(employeeName)).toEqual(['Ana Reyes', 'José Santos', 'Juan Dela Cruz', 'Juana Reyes'])
    expect(sortEmployeeRows(rows, 'original', 'created_at')).toEqual(original)
    expect(rows).toEqual(original)
  })
})
