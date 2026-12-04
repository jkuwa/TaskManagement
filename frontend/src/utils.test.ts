import { describe, expect, test } from 'vitest'
import { makeTask } from './test/makeTask'
import type { Task } from './types'
import { formatDueDate, getDropIndex, groupByStatus, hasDescription, reorderTasks, toStatus } from './utils'

describe('formatDueDate', () => {
  test('月/日 の形にする', () => {
    expect(formatDueDate('2026-11-20')).toBe('11/20')
  })

  test('月・日の頭に 0 を付けない', () => {
    expect(formatDueDate('2027-01-05')).toBe('1/5')
  })
})

describe('hasDescription', () => {
  test('文字が入っていれば true', () => {
    expect(hasDescription('説明')).toBe(true)
  })

  test('null・空文字・空白だけなら false', () => {
    expect(hasDescription(null)).toBe(false)
    expect(hasDescription('')).toBe(false)
    expect(hasDescription(' 　\n')).toBe(false)
  })
})

describe('groupByStatus', () => {
  test('status ごとに分け、元の順番を保つ', () => {
    const tasks = [
      makeTask(1, 'todo'),
      makeTask(2, 'done'),
      makeTask(3, 'todo'),
      makeTask(4, 'in_progress'),
    ]
    const groups = groupByStatus(tasks)
    expect(groups.todo.map((t) => t.id)).toEqual([1, 3])
    expect(groups.in_progress.map((t) => t.id)).toEqual([4])
    expect(groups.done.map((t) => t.id)).toEqual([2])
  })

  test('カードがなくても3つの列の空配列を返す', () => {
    expect(groupByStatus([])).toEqual({ todo: [], in_progress: [], done: [] })
  })
})

describe('reorderTasks', () => {
  // 未着手 = [1, 2, 3]、進行中 = [4, 5]、完了 = []
  const tasks = [
    makeTask(1, 'todo', { position: 0 }),
    makeTask(2, 'todo', { position: 1 }),
    makeTask(3, 'todo', { position: 2 }),
    makeTask(4, 'in_progress', { position: 0 }),
    makeTask(5, 'in_progress', { position: 1 }),
  ]

  /** 列ごとの「id:position」の並びにする（確かめやすくするため） */
  function summary(result: Task[]) {
    const groups = groupByStatus(result)
    return {
      todo: groups.todo.map((t) => `${t.id}:${t.position}`),
      in_progress: groups.in_progress.map((t) => `${t.id}:${t.position}`),
      done: groups.done.map((t) => `${t.id}:${t.position}`),
    }
  }

  test('同じ列の一番下を一番上へ動かす（F-20）', () => {
    expect(summary(reorderTasks(tasks, 3, 'todo', 0)).todo).toEqual(['3:0', '1:1', '2:2'])
  })

  test('別の列の2枚の間へ動かすと、移動元は詰められる（F-19）', () => {
    const result = reorderTasks(tasks, 1, 'in_progress', 1)
    expect(summary(result)).toEqual({
      todo: ['2:0', '3:1'],
      in_progress: ['4:0', '1:1', '5:2'],
      done: [],
    })
    expect(result.find((t) => t.id === 1)?.status).toBe('in_progress')
  })

  test('空の列へ動かす', () => {
    expect(summary(reorderTasks(tasks, 4, 'done', 0))).toEqual({
      todo: ['1:0', '2:1', '3:2'],
      in_progress: ['5:0'],
      done: ['4:0'],
    })
  })

  test('元の配列は書き換えない', () => {
    reorderTasks(tasks, 3, 'todo', 0)
    expect(tasks.map((t) => t.id)).toEqual([1, 2, 3, 4, 5])
    expect(tasks[2].position).toBe(2)
  })
})

describe('toStatus', () => {
  test('列の id なら、その TaskStatus を返す', () => {
    expect(toStatus('todo')).toBe('todo')
    expect(toStatus('in_progress')).toBe('in_progress')
    expect(toStatus('done')).toBe('done')
  })

  test('列の id でなければ null（カードの id など）', () => {
    expect(toStatus(1)).toBeNull()
    expect(toStatus('other')).toBeNull()
  })
})

describe('getDropIndex', () => {
  // 列のカードが [A, B, C]（位置 0, 1, 2）のとき

  test('別の列から、B の真ん中より上に来たら B の前（1）', () => {
    expect(getDropIndex(1, false, null)).toBe(1)
  })

  test('別の列から、C の真ん中より下に来たら一番下（3）', () => {
    expect(getDropIndex(2, true, null)).toBe(3)
  })

  test('同じ列の A を、C の真ん中より下に動かすと、A を除いた [B, C] の一番下（2）', () => {
    expect(getDropIndex(2, true, 0)).toBe(2)
  })

  test('同じ列の C を、A の真ん中より上に動かすと一番上（0）', () => {
    expect(getDropIndex(0, false, 2)).toBe(0)
  })

  test('同じ列の B を、A の真ん中より下に動かすと元の位置（1）のまま', () => {
    expect(getDropIndex(0, true, 1)).toBe(1)
  })
})
